---
name: sqlshift
description: >
  Oracle SQL · MyBatis 매퍼(XML)를 Aurora MySQL 호환 문법으로 변환한다.
  결과를 로컬 SQLShift 웹앱(localhost:3000/api/render)에 푸시해 시각화한다.
  단건(채팅 붙여넣기/파일 경로)과 폴더 일괄을 지원한다.
  사내 노하우 룰은 single-paste(채팅 붙여넣기) 모드에서는 OFF/ON 듀얼로 좌·우 비교,
  single-file·batch 모드에서는 항상 ON 으로 자동 적용된다 (별도 플래그·트리거어 없음).
  "/sqlshift", "Oracle 쿼리 MySQL로 변환", "Aurora로 바꿔줘",
  "MyBatis 매퍼 변환", "이 SQL 마이그레이션" 등의 변환 요청에서 반드시 트리거하라.
  EXPLAIN 해석은 별도 스킬 `sqlexplain` (슬래시 커맨드 `/sqlexplain`) 이 담당한다.
  변환만 하고 웹앱 푸시를 생략하는 것은 금지한다
  (서버 미기동 시는 경고 후 변환·저장 단계까지 끝까지 수행).
---

# SQLShift — Oracle → Aurora MySQL 변환 스킬

## 스킬 구조

```
.claude/skills/sqlshift/
└── SKILL.md          ← 메인 (지금 이 파일)
```

웹앱은 별도 프로세스(`http://localhost:3000`)로 실행 중이라고 가정한다.
스킬 자체는 변환·저장·푸시 로직만 담고, 시각화는 웹앱에 위임한다.

**동작 흐름 — 4 Phase / 8 Step**

```
Phase A — 분석  : Step 1 입력 분석     →  Step 2 모드·룰 확정
Phase B — 변환  : Step 3 룰 로드       →  Step 4 변환 + JSON 생성
Phase C — 출력  : Step 5 디스크 저장   →  Step 6 웹앱 푸시   →  Step 7 채팅 요약
Phase D — 반복  : Step 8 피드백 처리
```

> Phase C 의 세 Step(5·6·7)은 **모두 수행**한다. 어느 하나 생략 금지.
> 단, 6번 푸시는 서버 미기동 시 경고 후 통과해도 된다(이때도 5·7은 끝까지 수행).

---

## Phase A — 분석

### Step 1: 입력 분석

이 스킬은 **Oracle SQL · MyBatis XML → Aurora MySQL 변환** 워크플로 전용이다. (EXPLAIN 해석은 별도 스킬 `sqlexplain` 이 담당.)

다음 신호 중 하나라도 보이면 변환 워크플로 활성화.

- 사용자가 `/sqlshift ...` 형태로 명시 호출
- 메시지에 **Oracle 전용 문법** (`NVL(`, `SYSDATE`, `ROWNUM`, `CONNECT BY`, `(+)`, `PIVOT`, `MERGE INTO`, `||` 결합, `seq.NEXTVAL` 등) + 변환/마이그레이션 의도("MySQL로", "Aurora로", "바꿔", "변환")가 동시에 나타날 때
- `.sql` / `.xml(MyBatis)` 파일·폴더 경로를 제시하며 변환을 요청할 때

**`/sqlshift` 호출인데 본문이 MySQL EXPLAIN 형식인 경우** — 변환을 시도하지 말고 다음 메시지를 채팅에 출력한 뒤 종료한다.

```
⚠ EXPLAIN 결과로 보입니다. 해석은 `/sqlexplain` 을 사용하세요.
```

EXPLAIN 형식 판정 신호: `id|select_type|table|type|possible_keys|key|...` 표 헤더, `EXPLAIN FORMAT=TREE` 출력의 `-> ` 들여쓰기 트리, 또는 `FORMAT=JSON` 의 `"query_block"` 키.

**활성화하지 않는 경우** — 단순 코드 설명·리뷰 질문 (변환 의도 없음).

### Step 2: 모드·룰 확정

#### 2-A. 입력 모드 분류

| 인자 | 모드 |
|---|---|
| 디렉터리 경로 | **batch** |
| `.sql` 또는 `.xml` 파일 경로 | **single-file** |
| 그 외(코드 블록/문자열) | **single-paste** |

**batch 모드 파일 수 캡 (하드 리밋 10)**
탐색 결과 변환 대상(`.sql` + `.xml`)이 **10개 초과**면 변환을 거부하고 다음 메시지를 채팅에 출력한 뒤 종료한다.
탐색 시 다음은 제외한다: `node_modules/`, `.git/`, 이미 존재하는 `*-converted/` 디렉터리, 그리고 **`*.converted.sql` / `*.converted.xml`** (이전 변환 산출물 재변환 방지).

```
⚠ 폴더 안에 변환 대상이 N개입니다 (한도 10개).
   하위 디렉터리 단위로 나눠서 다시 호출해 주세요. 예: /sqlshift ./samples/mapper-a
```

10 이하면 정상 진행. (이 한도는 데모 안정성·토큰 한계 대비 고정값으로, 임의 우회 금지.)

#### 2-B. `type` 판정

- `.xml` 확장자 또는 본문에 `<select>`/`<insert>`/`<update>`/`<delete>`/`<mapper>` → `mybatis`
- 그 외 → `sql`

#### 2-C. 노하우 룰 활성 여부 (모드별 고정)

활성 여부는 모드에 따라 **자동으로** 정해진다. 별도 플래그·자연어 트리거어 없음.

| 모드 | 룰 적용 |
|---|---|
| **single-paste** | OFF · ON **둘 다** 생성 (시연용 듀얼 비교) |
| **single-file** | **항상 ON** |
| **batch** | **항상 ON** |

> 단건 붙여넣기는 OFF/ON 화면 비교가 목적이라 듀얼 그대로. 그 외 모드는 사내 노하우가 디폴트 — 룰을 끄고 싶으면 SPA UI 의 룰 토글로 처리한다 (CLI 토글 없음).

---

## Phase B — 변환

### Step 3: 노하우 룰 로드 (ON일 때만)

`server/knowhow/KNOWHOW.md` 파일을 읽어, `## 제목` 단위 각 규칙을 변환 컨텍스트에 추가한다.
각 제목은 `N. [공통|개별] <제목>` 형식이다 — **N은 제목에 박힌 고정 번호 ID**(등장 위치가 아님), 태그는 적용 범위.
적용된 규칙이 있으면 해당 변환의 `warnings` 와 mapping `note` 에 **반드시** `[사용자룰 N]` 마커를 붙인다 (N은 룰 제목의 고정 번호). **공통**(예: 6번 헤더)은 패턴 무관 모든 변환에 적용, **개별**은 대상 패턴이 나타날 때만 적용·마킹한다.

룰 OFF 면 이 Step은 건너뛴다.

### Step 4: 변환 + JSON 생성

§B-스키마 의 JSON 객체를 생성한다. **변환 실행** 은 Claude(현재 대화의 모델) 자신이 직접 수행 — 별도 API/서버 호출 없음. (※ 변환 **규칙** 은 아래 SSOT 블록으로 SPA 변환 라우트와 공유한다.)

**모드별 변환 규칙**
- **single-paste**: **OFF 결과·ON 결과 두 벌을 모두 생성**한다 (SPA 좌·우 비교 시연용). Step 6 에서 두 번 푸시.
  - OFF 결과: 룰 미주입. mapping `note` / `warnings` 에 `[사용자룰 N]` 마커 없음.
  - ON 결과: §Step 3 노하우 룰 주입. 적용된 항목에 `[사용자룰 N]` 마커 부착.
- **single-file / batch**: 듀얼 아님. **ON 결과 한 벌만** 생성한다 (모드별 고정, §Step 2-C).

> 아래 §B-규칙·난이도·§B-스키마·§B-팔레트 블록은 **SSOT**다. 웹앱 변환 라우트(`/api/convert`)도 이 블록을 추출해 LLM 프롬프트에 임베드한다. 마커(`<!-- ssot:conversion-rules:* -->`)는 추출용이므로 제거하지 말 것.

<!-- ssot:conversion-rules:start -->

#### B-규칙 — 어떻게 변환할지

- **OFF (룰 미적용)**: Claude 의 일반 Oracle/MySQL 지식으로 1차 변환만 수행한다. 별도의 변환 사전을 주입하지 않는다 — 모델이 학습으로 알고 있는 표준 매핑(예: `NVL→IFNULL`, `SYSDATE→NOW()`, `ROWNUM→LIMIT`, `(+)→LEFT JOIN`, `CONNECT BY→WITH RECURSIVE`, `PIVOT→CASE+GROUP BY`, `MERGE→ON DUPLICATE KEY UPDATE`, 타입 매핑 등)을 그대로 사용한다.
- **ON (룰 적용)**: 위 1차 변환 결과에 §Step 3 에서 로드한 사내 노하우 룰을 **추가로** 덮어쓴다. 노하우 룰이 일반 변환과 충돌하면 **노하우가 우선**.
- **MyBatis 공통**: `<if>`/`<foreach>`/`<choose>`/`<where>`/`<set>`/`<trim>` 동적 태그와 `sqlId`/`parameterType`/`resultType` 메타 속성은 OFF/ON 무관하게 항상 보존. 태그 **내부** 의 SQL 만 변환한다.

#### 난이도 분류

- **Easy**: 단순 함수/타입 치환 위주 (NVL, SYSDATE, VARCHAR2 등)
- **Medium**: 구조 변경 동반 (ROWNUM 페이징, `(+)` 외부조인, MERGE 등)
- **Hard**: 결과 자체가 달라질 수 있음 (CONNECT BY, PIVOT, NULL 처리, 사내 sentinel/마스킹 같은 정책 변환)

#### B-스키마 (변환 결과 JSON)

기존 `/api/convert` 응답과 동일한 모양.

```json
{
  "converted": "<변환된 전체 코드>",
  "mappings": [
    {
      "id": 1,
      "srcText": "NVL(name, '미정')",
      "dstText": "IFNULL(name, '미정')",
      "color": "#FFE082",
      "note": "NVL → IFNULL (의미 동일)"
    }
  ],
  "difficulty": "Easy",
  "warnings": ["..."]
}
```

매핑 규칙 (오프셋 X, 텍스트 기반):
- `srcText`: **변환 전 코드에 실제로 존재하는 부분 문자열**. 그대로 복사해서 넣을 것. 임의 정규화·요약 금지.
- `dstText`: **변환 후 코드에 실제로 존재하는 대응 부분 문자열**. 동일 원칙.
- `mappings` 배열은 **`srcText` 가 원본에 나타나는 등장 순서**대로 정렬한다. 동일 토큰이 여러 번 나오면 프런트가 N번째 매치를 N번째 mapping 으로 연결한다 (mapping 순서 = source 등장 순서).
- `color`: 아래 **팔레트**에서 mapping `id` 순서대로 순환 선택.
- mapping 최소 개수:
  - **단순 치환 위주** (NVL/SYSDATE/타입 등) → 변환 가능한 모든 토큰을 mapping 으로 포함.
  - **구조 재작성** (CONNECT BY → CTE, PIVOT → CASE 등) → 짚을 토큰이 적어도 **최소 1개**는 만들어 두 코드의 핵심 대응 지점을 보여준다.
- 순수 추가/삭제 mapping (예: `IS NULL` → `IS NULL OR col = ''` 처럼 한쪽에만 존재하는 토막)은 가능하면 단독으로 두지 말고, 식별 가능한 **인접 컨텍스트**(컬럼명·기준 키워드)를 포함해 `srcText`/`dstText` 를 양쪽에서 모두 찾을 수 있게 묶는다.
- 문자 오프셋(`srcStart` 등)은 **출력하지 않는다** — 위치 계산은 프런트가 `indexOf` 로 처리.
- **불변식**: `(입력 원문).includes(srcText)` 와 `(converted).includes(dstText)` 가 반드시 참이어야 한다 — 공백·따옴표·대소문자·한글 한 글자도 바꾸지 말 것 (재구성·요약 금지).
- 변환되지 않는 주변 절 키워드(`WHERE`, `AND`, `OR`, `FROM`, `SELECT`, `ON` 등)는 `srcText`/`dstText` 에 포함하지 않는다 — 바뀌는 표현 그 자체만 남긴다. 예: `WHERE ROWNUM <= 10` 에서 `srcText` 는 `ROWNUM <= 10` (WHERE 제외), 대응 `dstText` 는 `LIMIT 10`.
- 변경이 없는 부분은 mapping 에 넣지 않는다.

#### B-팔레트 (하이라이트 색, 고정)

`mappings[].color` 는 아래 8색만 사용한다. **임의 hex 생성 금지.**
**선택 규칙 (단일):** mapping 의 `id` 를 8 로 나눈 나머지로 결정 (`id=1`→1번, `id=8`→8번, `id=9`→1번 …). 용도 힌트는 **참고용** 이며 색 선택 기준이 아니다.

| 순번 | hex | 용도 힌트 |
| --- | --- | --- |
| 1 | `#FFE082` | 노랑 — 함수 치환 (NVL→IFNULL 등) |
| 2 | `#A5D6A7` | 초록 — ROWNUM→LIMIT, 페이징 |
| 3 | `#90CAF9` | 파랑 — 날짜/시간 (SYSDATE→NOW 등) |
| 4 | `#F48FB1` | 분홍 — 외부조인 `(+)` → JOIN |
| 5 | `#CE93D8` | 보라 — DECODE→CASE, MERGE |
| 6 | `#FFCC80` | 주황 — 타입 변경 (NUMBER, VARCHAR2 등) |
| 7 | `#80DEEA` | 시안 — 문자열 결합 `\|\|` → CONCAT |
| 8 | `#EF9A9A` | 연빨강 — Hard/위험 (CONNECT BY, PIVOT, NULL) |

용도 힌트는 가이드. 동일 종류의 변환이 여러 번 나오면 같은 색 재사용 OK (단, mapping `id` 는 계속 증가).

<!-- ssot:conversion-rules:end -->

---

## Phase C — 출력 & 푸시 (모두 수행 — 생략 금지)

### Step 5: 디스크 저장

| 모드 | 동작 |
|---|---|
| single-paste | 디스크 저장 안 함 |
| single-file (`<parent>/foo.sql`) | **`<parent>-converted/foo.sql`** 로 변환 코드만 저장 (메타 X, 파일명·확장자 그대로). `.xml` 도 동일 패턴 |
| batch (`dir/`) | `dir-converted/` 디렉터리에 동일 구조로 변환 파일 저장 + `_review_report.md` 생성 (§C-리포트) |

> 원본 폴더에 변환 산출물이 섞이지 않도록 single-file 도 batch 와 동일하게 `<parent>-converted/` 상위 sibling 디렉터리로 분리한다. `<parent>` 가 cwd(`.`) 면 `./converted/foo.sql` 로 대체.

저장 시 경로 트래버설(`..`) 안전성 검사. 입력 폴더 바깥 쓰기 금지.
**충돌 회피**
- single-file: 같은 이름 파일이 이미 `<parent>-converted/` 안에 있으면 `foo-2.sql`, `foo-3.sql` 식으로 파일명에 숫자 suffix
- batch: 출력 디렉터리(`dir-converted/`)가 이미 존재하면 `dir-converted-2/`, `dir-converted-3/` 식으로 디렉터리에 숫자 suffix
- 공통: 최대 99 까지 시도, 그 이후엔 실패 처리

### Step 6: 웹앱 푸시 — `POST /api/render`

엔드포인트: `http://localhost:3000/api/render`
Content-Type: `application/json`
타임아웃: 5초

**세션 분리** — 페이로드에 `sessionId` 필드를 추가하면 서버가 슬롯별로 결과를 분리 보관하고, 브라우저는 `?session=<id>` URL 로 해당 슬롯만 폴링한다. 여러 터미널이 동시에 시연·검증할 때 각 브라우저가 자기 결과만 받도록 하려면 사용. 형식: 영숫자 + `._-`, 최대 64자.

**세션 ID 결정 절차 (강제)** — 푸시 직전 매 호출마다 아래 순서로 수행한다:

1. `printenv SQLSHIFT_SESSION` 을 실행한다.
2. 결과가 **비어 있지 않으면** → 그 값을 페이로드 `sessionId` 에 그대로 박는다.
3. 결과가 **비어 있으면** → 페이로드에서 `sessionId` 필드를 **생략**한다. 서버가 `default` 슬롯으로 처리한다.

> env 주입 권장 형태: `SQLSHIFT_SESSION=demo1 claude` (한 줄 prefix). `export SQLSHIFT_SESSION=demo1 && claude` 는 wrapper/alias(`cld` 등) 환경에서 자식 프로세스로 env 가 전달 안 될 수 있다.

**single 페이로드**
```json
{
  "mode": "single",
  "source": "<원본>",
  "type": "sql",
  "result": { "converted": "...", "mappings": [], "difficulty": "Easy", "warnings": [] },
  "appliedRules": false,
  "sessionId": "<선택: 영숫자/._- 최대 64자>"
}
```

**batch 페이로드**
```json
{
  "mode": "batch",
  "inputPath": "<입력 폴더>",
  "outputPath": "<출력 폴더>",
  "summary": { "total": 30, "easy": 18, "medium": 8, "hard": 3, "failed": 1 },
  "files": [
    {
      "file": "sub/UserMapper.xml",
      "type": "mybatis",
      "status": "ok",
      "difficulty": "Medium",
      "warnings": [],
      "source": "<해당 파일의 원본 코드>",
      "result": { "converted": "", "mappings": [], "difficulty": "Medium", "warnings": [] }
    }
  ],
  "appliedRules": false
}
```

> `files[i].source` 는 **필수**. SPA 비교 모달 좌측 Oracle(원본) 패널이 이 값으로 채워진다. 빠지면 좌측이 빈 화면으로 뜬다.
> 실패(`status: "failed"`) 파일도 가능하면 원본을 그대로 실어 보낸다 — 사용자가 비교 모달에서 원본을 확인하고 손으로 고칠 수 있게.

호출 예 (curl):
```bash
curl -sS -X POST http://localhost:3000/api/render \
  -H 'content-type: application/json' \
  --max-time 5 \
  -d @.sqlshift-cache/last_payload.json
```

**임시 페이로드 파일 위치 — `.sqlshift-cache/last_payload.json` (프로젝트 루트 안)**
- `/tmp/` 같은 cwd 바깥 경로를 쓰면 Claude Code 의 Read/Write 권한 프롬프트가 시연 중에 뜬다. cwd 내부면 무프롬프트.
- 파일은 다음 푸시가 덮어쓰므로 별도 정리(`rm`) 불필요 — 정리 단계 자체를 없애 프롬프트 한 번 더 줄임.
- `.gitignore` 에 `.sqlshift-cache/` 추가됨. 커밋되지 않음.
- 단건 듀얼 푸시(OFF/ON) 의 경우 같은 파일에 OFF 결과를 덮어쓰고 푸시 → ON 결과로 덮어쓰고 푸시 (직렬). 파일 두 개 운용 안 함.

**single-paste 모드 — 듀얼 푸시 (Step 4 듀얼 결과와 페어)**
- **푸시 1**: OFF 결과 페이로드, `appliedRules:false` → SPA 가 좌측 OFF 패널만 갱신
- **푸시 2**: ON 결과 페이로드, `appliedRules:true` → SPA 가 우측 ON 패널만 갱신 (좌측 OFF 는 유지)
- 두 푸시 모두 `source` 는 동일 원문 사용. 푸시 1 의 응답이 200 인지 확인 후 푸시 2 진행 (직렬). 한쪽 실패해도 다른 쪽은 계속.

**푸시 실패 시(연결 거부 / 5xx / 타임아웃)**
- 채팅에 `⚠ 웹앱 푸시 실패 (서버 미기동?). 변환·저장은 완료.` 한 줄 출력
- Step 5(저장), Step 7(채팅 요약)은 정상 진행

### Step 7: 채팅 요약

| 모드 | 출력 |
|---|---|
| single | 난이도 뱃지(Easy/Medium/Hard), 경고 개수, 변환된 코드(코드블록), 주요 mapping note 3~5개 |
| batch | 요약 표(총/Easy/Medium/Hard/Failed), `_review_report.md` 경로, `<output>/` 경로 |
| 공통 | 웹앱 푸시 성공/실패 한 줄 |

#### C-리포트 — `_review_report.md` 포맷

`<output>/_review_report.md`:

```markdown
# SQLShift 변환 검토 리포트

- 생성: <ISO timestamp>
- 입력: {입력 경로}
- 출력: {출력 경로}
- 노하우 룰 주입: ON | OFF

## 요약
- 총: N
- Easy: a
- Medium: b
- Hard: c
- 실패: d

## 파일별 상세
| 파일 | 난이도 | 상태 | 경고 |
| --- | --- | --- | --- |
| sub/UserMapper.xml | Medium | ok | 2 |
| broken.sql | - | failed | (에러 메시지) |

## Hard / 실패 케이스 노트
(Hard 파일과 실패 파일의 warnings 본문을 모아 정리)
```

---

## Phase D — 반복

### Step 8: 피드백 처리

변환 후 사용자가 수정·재실행을 요청하면 다음 규칙으로 처리한다.

| 요청 유형 | 처리 |
|---|---|
| "다시 변환" / "재변환" | 동일 입력으로 Phase A부터 재실행 |
| "룰 끄고 비교하고 싶어" | single-file/batch 는 CLI 에서 룰 OFF 불가 — SPA UI 의 룰 토글로 안내. single-paste 는 어차피 OFF/ON 동시 생성. |
| "이 부분만 다르게" | 해당 mapping/구문을 사용자 지시대로 수정한 결과를 만들고 Phase C 재수행 |
| "다른 파일도" / "이 폴더도" | 새 입력으로 Phase A부터 신규 실행 (이전 결과 유지) |
| 단순 질문 ("왜 이렇게 바뀜?") | 변환 재실행 없이 텍스트로만 답변 |

재실행 시에도 **Phase C 세 Step 은 모두 수행** (디스크 저장 + 푸시 + 채팅 요약).

---

## 사용 예시

### 예 1. 단건 붙여넣기 (OFF/ON 듀얼 자동)
```
/sqlshift
SELECT NVL(name, '미정') AS name, SYSDATE AS now
  FROM employees
 WHERE ROWNUM <= 10;
```
→ OFF·ON 두 벌 모두 생성 → 채팅에 결과 요약 + 웹앱 단건 패널 좌(OFF)·우(ON) 동시 하이라이트.

### 예 2. 파일 입력 (룰 항상 ON)
```
/sqlshift ./samples/05_mybatis_mapper.xml
```
→ `server/knowhow/KNOWHOW.md` 룰 자동 주입 → `./samples-converted/05_mybatis_mapper.xml` 저장 → 웹앱 푸시 → 변환 노트에 `[사용자룰 N]` 마커.

### 예 3. 폴더 일괄 (룰 항상 ON)
```
/sqlshift ./samples
```
→ `./samples-converted/` 생성, 각 `.sql`/`.xml` 변환·저장 (룰 ON), `_review_report.md` 작성 (헤더에 `노하우 룰 주입: ON`) → 웹앱 폴더 모드 패널에 요약 + 파일 목록 푸시.

---

## 안전 가이드

- 디스크 저장 시 경로 트래버설(`..`) 검사. 입력 폴더 바깥 쓰기 금지.
- 노하우 룰 주입 시 `server/knowhow/KNOWHOW.md` 외 다른 파일을 임의로 읽지 않는다.
- `ANTHROPIC_API_KEY` 등 비밀값은 채팅·디스크·웹앱 페이로드 어디에도 포함하지 않는다.
- `node_modules`, `.git`, 그리고 이미 `*-converted/` 가 있는 디렉터리는 batch 탐색에서 제외. 이전 변환 산출물(`*.converted.sql`, `*.converted.xml`)도 재변환 대상에서 제외.

## 한계

- 변환 결과는 항상 검토 필요. 특히 Hard 케이스(`CONNECT BY`, `PIVOT`, NULL 처리)는 실행 결과 비교 권장.
- single-paste 모드는 디스크에 저장하지 않으므로, 영구 보존이 필요하면 파일 경로 모드를 사용.
- 웹앱 미기동 시 시각적 결과는 볼 수 없다 — 변환·저장 자체는 계속 동작.
- 폴더 변환은 한 턴에 모든 파일을 처리한다. 변환 대상이 **20개를 넘으면 거부**하므로(Step 2-A 캡), 하위 디렉터리 단위로 나눠 호출해야 한다.
