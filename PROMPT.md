# SQLShift — 프로젝트 구축 지시문 (for Claude Code)

> 이 문서는 Claude Code에게 그대로 전달되는 마스터 지시문입니다.
> 아래 명시된 **Step 순서대로**, 각 Step 완료 후 동작 확인 → 다음 Step 진행하세요.

---

## 0. 프로젝트 개요

**제품명**: SQLShift
**팀**: Team SQLShift (모비젠 AI 망운용 플랫폼 개발팀)
**대회**: Mobigen Project NOVA 본선 (2025년 6월)
**한 줄 설명**: Oracle 전용 SQL·MyBatis 매퍼를 Aurora MySQL 호환 문법으로 일괄 변환하고, 변경된 부분을 구문 단위 하이라이트로 직관적으로 보여주며, 난이도 자동 분류와 EXPLAIN 해석까지 제공하는 로컬 웹앱.

**핵심 사용 시나리오**:
1. 사용자가 브라우저에서 `http://localhost:3000` 접속
2. 좌측 패널에 Oracle SQL/MyBatis 매퍼 붙여넣기 (또는 파일 첨부, 또는 폴더 경로 지정)
3. "변환" 클릭 → 우측 패널에 Aurora MySQL 변환 결과 표시
4. 변경된 구문이 **양쪽 패널에서 동일한 색상으로 하이라이트** (예: `NVL(...)` 파란색 ↔ `IFNULL(...)` 파란색)
5. 호버 시 변환 근거 툴팁 표시
6. 결과 다운로드 또는 폴더 일괄 변환 시 zip으로 저장

---

## 1. 기술 스택 (이미 확정 — 변경 금지)

| 구분 | 선택 |
|------|------|
| 백엔드 | Node.js (LTS, 20+) + Express |
| 프론트엔드 | 단일 페이지 (HTML + Vanilla JS 또는 가벼운 프레임워크). **에디터는 Monaco Editor 강력 추천** (구문 하이라이트·decoration API 지원) |
| Claude 호출 | **하이브리드 Provider 패턴** (아래 §3 참조) |
| diff 표시 | **구문 단위 하이라이트** (라인 단위 X). Claude가 반환하는 mappings 메타데이터를 기반으로 양쪽 패널을 동시 색칠 |
| 패키지 매니저 | npm |

크로스 플랫폼 (Windows 11 + macOS) 모두에서 동작해야 합니다.

---

## 2. 폴더 구조 (이대로 생성)

```
sqlshift/
├── server/
│   ├── index.js                    # Express 진입점
│   ├── providers/
│   │   ├── ClaudeProvider.js       # 추상 인터페이스 (베이스 클래스)
│   │   ├── ClaudeCodeProvider.js   # claude -p 자식 프로세스 호출
│   │   └── ClaudeAPIProvider.js    # @anthropic-ai/sdk 직접 호출
│   ├── routes/
│   │   ├── convert.js              # POST /api/convert (단건)
│   │   ├── convertBatch.js         # POST /api/convert-batch (폴더)
│   │   └── explain.js              # POST /api/explain (EXPLAIN 해석)
│   └── prompts/
│       ├── conversion.js           # Oracle→MySQL 변환 프롬프트
│       └── explainPlan.js          # EXPLAIN 해석 프롬프트
├── public/
│   ├── index.html                  # 메인 UI (좌우 패널)
│   ├── app.js
│   └── style.css
├── samples/                        # 테스트용 SQL 샘플
│   ├── 01_simple_nvl.sql
│   ├── 02_outer_join.sql
│   ├── 03_connect_by.sql
│   ├── 04_pivot.sql
│   └── 05_mybatis_mapper.xml
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

---

## 3. ClaudeProvider 하이브리드 설계

### 3-1. 인터페이스 (`server/providers/ClaudeProvider.js`)

```js
class ClaudeProvider {
  // prompt: string. 응답은 plain text (JSON 문자열 포함 가능)
  async send(prompt, options = {}) {
    throw new Error('subclass must implement');
  }
}
module.exports = ClaudeProvider;
```

### 3-2. `ClaudeCodeProvider` — Claude Code subprocess

`claude -p "<프롬프트>" --output-format json` 을 자식 프로세스로 spawn.
**중요**: spawn 시 `ANTHROPIC_API_KEY` 환경변수를 명시적으로 제거해야 Max 구독 OAuth 토큰으로 동작합니다 (있으면 API 키 쪽으로 청구됨).

```js
const { spawn } = require('child_process');
class ClaudeCodeProvider extends ClaudeProvider {
  async send(prompt, options = {}) {
    return new Promise((resolve, reject) => {
      const env = { ...process.env };
      delete env.ANTHROPIC_API_KEY;          // 반드시 제거
      delete env.ANTHROPIC_AUTH_TOKEN;
      const args = ['-p', prompt, '--output-format', 'json'];
      if (options.model) args.push('--model', options.model);
      const child = spawn('claude', args, { env, shell: process.platform === 'win32' });
      let out = '', err = '';
      child.stdout.on('data', d => out += d.toString());
      child.stderr.on('data', d => err += d.toString());
      child.on('close', code => {
        if (code !== 0) return reject(new Error(`claude exited ${code}: ${err}`));
        try {
          // Claude Code --output-format json 결과에서 result 필드 추출
          const parsed = JSON.parse(out);
          resolve(parsed.result || parsed.response || out);
        } catch { resolve(out); }
      });
    });
  }
}
```

### 3-3. `ClaudeAPIProvider` — Anthropic SDK 직접 호출

```js
const Anthropic = require('@anthropic-ai/sdk');
class ClaudeAPIProvider extends ClaudeProvider {
  constructor() {
    super();
    this.client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    this.model = process.env.CLAUDE_MODEL || 'claude-opus-4-7';
  }
  async send(prompt, options = {}) {
    const msg = await this.client.messages.create({
      model: options.model || this.model,
      max_tokens: options.maxTokens || 4096,
      messages: [{ role: 'user', content: prompt }],
    });
    return msg.content.map(c => c.text || '').join('');
  }
}
```

### 3-4. 팩토리 (`server/providers/index.js`)

```js
function getProvider() {
  const mode = (process.env.PROVIDER || 'code').toLowerCase();
  if (mode === 'api') return new ClaudeAPIProvider();
  return new ClaudeCodeProvider();  // 기본값: code
}
```

---

## 4. 환경 변수 (`.env.example`)

```
# code = Claude Code subprocess (Max 구독)
# api  = Anthropic API (회사 지원 API 키)
PROVIDER=code

# api 모드일 때만 사용
ANTHROPIC_API_KEY=

# 모델 (옵션)
CLAUDE_MODEL=claude-opus-4-7

# 서버 포트
PORT=3000
```

---

## 5. API 엔드포인트 명세

### 5-1. `POST /api/convert` (단건 변환)

요청:
```json
{ "source": "SELECT NVL(name, 'X') FROM emp WHERE rownum <= 10", "type": "sql" }
```
- `type`: `"sql"` 또는 `"mybatis"`

응답:
```json
{
  "converted": "SELECT IFNULL(name, 'X') FROM emp LIMIT 10",
  "mappings": [
    { "id": 1, "srcStart": 7,  "srcEnd": 22, "dstStart": 7,  "dstEnd": 25, "color": "#FFE082", "note": "NVL → IFNULL (의미 동일)" },
    { "id": 2, "srcStart": 34, "srcEnd": 49, "dstStart": 37, "dstEnd": 45, "color": "#A5D6A7", "note": "ROWNUM → LIMIT (Oracle 의사컬럼 → MySQL 절)" }
  ],
  "difficulty": "Easy",
  "warnings": []
}
```
- `srcStart/srcEnd/dstStart/dstEnd`: 문자 오프셋 (0-based, half-open)
- `color`: 양쪽 패널 동일 색상으로 칠하기 위한 hex 코드. mapping별로 다른 색
- `difficulty`: `"Easy" | "Medium" | "Hard"`
- `warnings`: 자동 변환 불가/주의사항 배열

### 5-2. `POST /api/convert-batch` (폴더 일괄)

요청:
```json
{ "folderPath": "/Users/me/project/mapper", "outputPath": "/Users/me/project/mapper-converted" }
```

응답:
```json
{
  "summary": { "total": 30, "easy": 18, "medium": 8, "hard": 3, "failed": 1 },
  "files": [
    { "file": "UserMapper.xml", "status": "ok",     "difficulty": "Medium", "warnings": ["…"] },
    { "file": "OrderMapper.xml","status": "review", "difficulty": "Hard",   "warnings": ["CONNECT BY 감지: 결과 검증 필요"] },
    { "file": "broken.xml",     "status": "failed", "error": "…" }
  ],
  "reportPath": "/Users/me/project/mapper-converted/_review_report.md"
}
```
- 변환된 파일은 `outputPath`에 동일 구조로 저장
- 검토 리포트(`_review_report.md`)도 함께 생성
- `.xml` 파일은 MyBatis로, `.sql` 파일은 SQL로 자동 분기

### 5-3. `POST /api/explain` (EXPLAIN 해석 — Phase 2)

요청:
```json
{ "plan": "MySQL EXPLAIN 결과 문자열" }
```

응답:
```json
{
  "interpretation": "이 쿼리는 emp 테이블 풀스캔 후 dept와 nested loop join…",
  "issues": [{ "type": "full_scan", "table": "emp", "severity": "high" }],
  "suggestions": ["emp(dept_id)에 인덱스 추가 검토", "join 순서 변경 가능"]
}
```

---

## 6. 변환 프롬프트 v0 (`server/prompts/conversion.js`)

Claude에게 던질 프롬프트 템플릿입니다. **반드시 JSON 형식으로 응답하도록 강제**하세요.

```js
function buildConversionPrompt({ source, type }) {
  return `당신은 Oracle → Aurora MySQL 변환 전문가입니다.
아래 ${type === 'mybatis' ? 'MyBatis 매퍼 XML' : 'Oracle SQL'}을 Aurora MySQL 호환 문법으로 변환하세요.

[변환 규칙 — 반드시 적용]
- NVL(a,b) → IFNULL(a,b)
- DECODE(...) → CASE WHEN ... END
- SYSDATE → NOW(),  SYSTIMESTAMP → NOW(6)
- TO_CHAR/TO_DATE/TO_NUMBER → DATE_FORMAT/STR_TO_DATE/CAST
- ROWNUM <= N → LIMIT N (서브쿼리/페이징 구조 보존)
- (+) 외부조인 → 표준 LEFT/RIGHT JOIN ... ON ...
- CONNECT BY ... PRIOR → WITH RECURSIVE CTE
- PIVOT → CASE WHEN ... THEN ... END + GROUP BY (조건부 집계)
- MERGE INTO → INSERT ... ON DUPLICATE KEY UPDATE 또는 분기 처리
- 시퀀스 seq.NEXTVAL → AUTO_INCREMENT 컬럼 활용 또는 함수 대체 (선택지 명시)
- 데이터 타입: NUMBER → DECIMAL(p,s) 또는 INT/BIGINT, VARCHAR2 → VARCHAR, CLOB → LONGTEXT, DATE → DATETIME
- NULL/빈문자열 차이 주의: Oracle은 ''=NULL, MySQL은 ''≠NULL. 의미 보존 변환 필요 시 명시
- Oracle 힌트(/*+ ... */) → MySQL 동등 힌트 또는 제거 + warning

[난이도 분류 기준]
- Easy   : 단순 함수/타입 치환만 (NVL, SYSDATE, VARCHAR2 등)
- Medium : 구조 변경 동반 (ROWNUM 페이징, (+) 외부조인, MERGE)
- Hard   : 결과 자체가 달라질 수 있음 (CONNECT BY, PIVOT, NULL 처리 차이, 복잡한 동적 쿼리)

[MyBatis 매퍼인 경우]
- <if>, <foreach>, <choose>, <where>, <set>, <trim> 등의 동적 태그는 보존
- 태그 내부의 Oracle 문법만 변환
- sqlId 참조, parameterType, resultType 등은 그대로 유지

[출력 형식 — 반드시 다음 JSON 단일 객체로만 응답. 다른 텍스트 출력 금지]
{
  "converted": "<변환된 전체 코드>",
  "mappings": [
    {
      "id": 1,
      "srcStart": <변환 전 원본의 문자 시작 오프셋, 0-based>,
      "srcEnd":   <변환 전 원본의 문자 끝 오프셋, exclusive>,
      "dstStart": <변환 후 코드의 문자 시작 오프셋>,
      "dstEnd":   <변환 후 코드의 문자 끝 오프셋>,
      "color":    "<#RRGGBB 파스텔 색상, mapping별 고유>",
      "note":     "<무엇이 왜 바뀌었는지 한 줄 설명>"
    }
  ],
  "difficulty": "Easy | Medium | Hard",
  "warnings": ["<자동 변환 불가/검토 필요 항목 한국어 설명>", ...]
}

[입력]
${source}
`;
}
module.exports = { buildConversionPrompt };
```

**파싱 시 주의**:
- 응답이 ```json ... ``` 코드펜스로 감싸진 경우 제거 후 파싱
- 파싱 실패 시 1회 재시도 (`"이전 응답이 JSON 파싱 실패. 반드시 단일 JSON 객체로만 다시 응답하세요."`)
- 2회 실패 시 `{ converted: "", mappings: [], difficulty: "Unknown", warnings: ["LLM 응답 파싱 실패"] }` 반환

---

## 7. UI 요구사항 (`public/index.html` + `app.js`)

### 7-1. 레이아웃
```
┌─────────────────────────────────────────────────────────┐
│ SQLShift                          [단건] [폴더 일괄] 모드│
├─────────────────────────────────────────────────────────┤
│ 입력 방식: [텍스트] [파일 첨부] [폴더 경로]              │
├─────────────────────────────────────────────────────────┤
│ ┌─ Oracle ─────────────┐  ┌─ Aurora MySQL ────────────┐ │
│ │                       │  │                            │ │
│ │  (Monaco Editor)      │  │  (Monaco Editor, readonly) │ │
│ │  변경 부분 배경색      │  │  변경 부분 동일 색상       │ │
│ │                       │  │                            │ │
│ └───────────────────────┘  └────────────────────────────┘ │
│ [난이도: Medium]  [경고 3건]  [변환] [복사] [다운로드]  │
├─────────────────────────────────────────────────────────┤
│ ▶ 변환 노트 (mapping별 설명, 호버 시 강조)               │
└─────────────────────────────────────────────────────────┘
```

### 7-2. 핵심 동작
- **Monaco Editor 사용** (CDN: `https://cdn.jsdelivr.net/npm/monaco-editor@0.45.0/min/vs`).
  - 좌측: editable, language=`sql` (mybatis면 `xml`)
  - 우측: readonly, language=`sql` (또는 `xml`)
- **하이라이트**: 응답 mappings 배열을 받아서 양쪽 editor에 `deltaDecorations` 호출.
  - 각 mapping의 `color` 값을 배경색으로 사용 (CSS class를 동적으로 생성)
  - mapping이 많을 경우(>20) 단순 라인 단위로 폴백
- **호버 툴팁**: Monaco의 `registerHoverProvider`로 mapping note 표시
- **하이라이트 클릭 동기화**: 좌측 색칠 영역 클릭 시 우측 같은 색 영역으로 스크롤 (가능하면)
- **난이도 뱃지**: Easy=초록 / Medium=노랑 / Hard=빨강
- **경고 패널**: warnings 배열을 접이식 리스트로 표시

### 7-3. 폴더 일괄 모드
- 폴더 경로 입력 + (출력 폴더 경로 입력) + 실행
- 진행률 표시 (X/Y 처리됨)
- 결과 표: 파일명 / 난이도 / 상태 / 경고 수 (정렬·필터 가능)
- 검토 리포트(`_review_report.md`) 다운로드 버튼

---

## 8. 작업 단계 — 이 순서대로 (각 Step 완료 후 동작 확인)

### Step 1 — 프로젝트 골격
- `package.json` 생성 (express, dotenv, @anthropic-ai/sdk 의존성)
- 폴더 구조 생성, `.gitignore`, `.env.example`, `README.md` 초안
- **확인**: `npm install` 성공

### Step 2 — Provider 계층
- `ClaudeProvider.js`, `ClaudeCodeProvider.js`, `ClaudeAPIProvider.js`, 팩토리 작성
- 간단한 테스트 스크립트(`scripts/test-provider.js`): "1+1은?" 던져서 응답 출력
- **확인**: `PROVIDER=code node scripts/test-provider.js` 실행 시 응답 출력. `PROVIDER=api`도 키 있으면 확인

### Step 3 — `/api/convert` 엔드포인트 (텍스트만)
- Express 서버 기동, conversion 프롬프트 적용, JSON 파싱·재시도 로직 포함
- 샘플 SQL 1건 curl로 호출 → 변환 결과 확인
- **확인**: `curl -X POST http://localhost:3000/api/convert -H 'content-type: application/json' -d '{"source":"SELECT NVL(name,\"X\") FROM emp WHERE ROWNUM<=10","type":"sql"}'`

### Step 4 — 기본 UI (Monaco 없이 textarea로)
- 좌우 textarea + 변환 버튼만
- 일단 mappings는 무시하고 converted만 표시
- **확인**: 브라우저에서 변환 동작

### Step 5 — Monaco + 구문 단위 하이라이트
- Monaco Editor 통합
- mappings 기반 양쪽 동시 색칠
- 호버 툴팁
- **확인**: NVL, SYSDATE 등이 양쪽 패널에서 같은 색으로 칠해짐

### Step 6 — 폴더 일괄 (`/api/convert-batch`)
- fs로 폴더 재귀 탐색 (.sql, .xml 필터)
- 병렬도 제한 (concurrency 3) — Claude 호출 폭주 방지
- 결과 저장 + `_review_report.md` 생성
- **확인**: samples 폴더 통째로 변환 성공

### Step 7 — 난이도 분류·경고 UI
- 난이도 뱃지, 경고 접이식 리스트, mapping 노트 패널
- **확인**: Hard 케이스(CONNECT BY) 변환 시 warnings 잘 표시

### Step 8 — `/api/explain` (EXPLAIN 해석) — Phase 2
- 별도 탭/모드로 EXPLAIN 입력 → 해석 + 튜닝 제안 표시
- **확인**: 풀스캔 EXPLAIN 붙여넣으면 인덱스 제안 등 출력

### Step 9 — 마무리
- README에 사용법, 시연 시나리오, MVP 범위 정리
- samples 폴더에 데모용 SQL 5건 이상 채우기 (Easy/Medium/Hard 골고루)

---

## 9. 샘플 데이터 (`samples/`)

다음 5개 파일을 처음부터 생성해두세요 (시연용):

1. **01_simple_nvl.sql** (Easy)
   ```sql
   SELECT NVL(emp_name, '미정') AS name, SYSDATE AS now FROM employees;
   ```
2. **02_outer_join.sql** (Medium)
   ```sql
   SELECT e.name, d.dept_name
     FROM employees e, departments d
    WHERE e.dept_id = d.dept_id(+) AND ROWNUM <= 10;
   ```
3. **03_connect_by.sql** (Hard)
   ```sql
   SELECT LEVEL, emp_id, mgr_id, name
     FROM employees
    START WITH mgr_id IS NULL
   CONNECT BY PRIOR emp_id = mgr_id;
   ```
4. **04_pivot.sql** (Hard)
   ```sql
   SELECT * FROM (SELECT dept_id, salary FROM employees)
   PIVOT (SUM(salary) FOR dept_id IN (10 AS d10, 20 AS d20, 30 AS d30));
   ```
5. **05_mybatis_mapper.xml** (Medium)
   ```xml
   <select id="findEmps" parameterType="map" resultType="Emp">
     SELECT NVL(e.name, '미정') AS name, SYSDATE AS reg_date
       FROM employees e
      WHERE 1=1
     <if test="deptId != null"> AND e.dept_id = #{deptId} </if>
     <if test="rowLimit != null"> AND ROWNUM &lt;= #{rowLimit} </if>
   </select>
   ```

---

## 10. README 핵심 내용 (생성 시 포함)

- 제품 한 줄 설명, 데모 GIF 자리 표시
- 설치: `npm install` → `cp .env.example .env` → `.env` 수정 → `npm start`
- 두 가지 모드 설명 (code / api)
- 시연 시나리오 (위 §0 핵심 시나리오 그대로)
- 알려진 한계 (Hard 케이스는 검토 권장 등)
- 라이선스/팀 정보

---

## 11. 주의사항 (반드시 지킬 것)

1. **ANTHROPIC_API_KEY 누출 금지** — 브라우저 측 코드(public/)에서 절대 참조하지 말 것. 항상 서버 사이드에서만 사용.
2. **ClaudeCodeProvider는 ANTHROPIC_API_KEY 환경변수를 제거하고 spawn** — 안 그러면 Max 구독 대신 API 키 쪽으로 청구됨.
3. **폴더 일괄 변환의 동시 호출 수 제한** — concurrency 3으로 고정. 더 많으면 rate limit.
4. **변환 결과 디스크 저장 시 경로 안전성 검사** — `..` 트래버설 방지.
5. **에러 응답은 항상 JSON** — 프론트에서 일관 처리 가능하도록.
6. **시연 노트북 의존성 최소화** — 외부 CDN은 Monaco만. 나머지는 npm 패키지.

---

## 12. 시작 명령

위 §8 Step 1부터 순서대로 수행하세요. 각 Step 완료 후 변경 사항 요약과 다음 Step에서 할 일을 한 줄로 보고하세요. 임의로 Step 건너뛰기, 기술 스택 변경, MVP 범위 확장 금지.
