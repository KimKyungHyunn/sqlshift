---
name: sqlexplain
description: >
  MySQL EXPLAIN 결과를 한국어로 해석하고, 성능 문제점과 튜닝 제안을 도출한다.
  결과를 로컬 SQLShift 웹앱(localhost:3000/api/render)에 푸시해 시각화한다.
  `/sqlexplain` 슬래시 커맨드로만 트리거된다 — SQL/MyBatis 변환은 별도 스킬 `sqlshift` 가 담당.
  해석만 하고 웹앱 푸시를 생략하는 것은 금지한다
  (서버 미기동 시는 경고 후 해석·요약 단계까지 끝까지 수행).
---

# SQLExplain — MySQL 실행계획 해석 스킬

## 스킬 구조

```
.claude/skills/sqlexplain/
└── SKILL.md          ← 메인 (지금 이 파일)
```

웹앱은 별도 프로세스(`http://localhost:3000`)로 실행 중이라고 가정한다.
스킬 자체는 해석·푸시 로직만 담고, 시각화는 웹앱에 위임한다.

**동작 흐름 — 5 Step**

```
Step 1 입력 보존  →  Step 2 해석 + JSON 생성  →  Step 3 웹앱 푸시  →  Step 4 채팅 요약  →  Step 5 피드백
```

> Step 3·4 는 **모두 수행**한다. Step 3 푸시는 서버 미기동 시 경고 후 통과해도 되지만, Step 4 채팅 요약은 끝까지 수행.

---

## Step 1: 입력 보존

`/sqlexplain` 호출 시 본문에 붙여넣은 EXPLAIN 결과 텍스트를 그대로 보존 (`plan`). table/JSON/TREE 어떤 포맷이든 OK. 임의 정규화 금지.

EXPLAIN 형식 판정 신호:
- `id|select_type|table|type|possible_keys|key|...` 표 헤더
- `EXPLAIN FORMAT=TREE` 출력의 `-> ` 들여쓰기 트리
- `EXPLAIN FORMAT=JSON` 의 `"query_block"` 키

본문이 EXPLAIN 형식이 아니면 채팅에 "EXPLAIN 결과가 아닙니다. SQL 변환은 `/sqlshift` 를 사용하세요." 출력 후 종료.

상한: 10만 자. 초과 시 채팅에 "EXPLAIN 결과가 너무 큽니다 (10만 자 상한). 일부만 붙여넣어 주세요." 출력 후 중단.

---

## Step 2: 해석 + JSON 생성

§E-출력 스키마 의 JSON 객체를 생성한다. **해석 실행** 은 Claude(현재 대화의 모델) 자신이 직접 수행 — 별도 API/서버 호출 없음. (※ 해석 **규칙** 은 아래 SSOT 블록으로 SPA EXPLAIN 라우트와 공유한다.)

> 아래 §E-해석 포인트·§E-심각도 기준·§E-튜닝 제안 원칙·§E-출력 스키마 블록은 **SSOT**다. 웹앱 EXPLAIN 라우트(`/api/explain`)도 이 블록을 추출해 LLM 프롬프트에 임베드한다. 마커(`<!-- ssot:explain-rules:* -->`)는 추출용이므로 제거하지 말 것.

<!-- ssot:explain-rules:start -->

### E-해석 포인트 — 어떤 컬럼을 보고 무엇을 판단할지

- `type` 컬럼: `ALL`=전체 풀스캔(가장 나쁨), `index`=인덱스 풀스캔, `range`/`ref`/`eq_ref`/`const`=인덱스 사용(좋음)
- `key` 컬럼: `NULL` 이면 인덱스 미사용. `possible_keys` 는 있는데 `key` 가 `NULL` 이면 옵티마이저가 인덱스를 못 골랐다는 신호
- `rows` 컬럼: 스캔 예상 행 수. 큰 값(수만 이상)이면 풀스캔/저효율 신호
- `Extra` 컬럼 의미:
  - `Using filesort`  → ORDER BY 가 인덱스로 처리 못 되어 정렬 비용 발생
  - `Using temporary` → GROUP BY/DISTINCT/UNION 으로 임시 테이블 생성 (메모리·디스크 비용)
  - `Using where`     → WHERE 가 인덱스 이후 적용 (대개 정상)
  - `Using index`     → 커버링 인덱스 — 인덱스만으로 답이 나옴 (좋음)
  - `Using join buffer` → 조인 컬럼에 인덱스 없음
- `select_type` 컬럼: `SUBQUERY` / `DEPENDENT SUBQUERY` 는 종속 서브쿼리. 외부 행마다 재실행되어 비용 큼 → 재작성 후보

### E-심각도 기준

- **high**   : 풀스캔(`type=ALL`) + rows 큼 / 종속 서브쿼리 반복 / `Using temporary` + `filesort` 결합 / 인덱스 미사용으로 큰 테이블 조인
- **medium** : `filesort` 또는 `temporary` 단독 / `possible_keys` 는 있지만 `key NULL` / rows 가 중간 정도
- **low**    : 경미한 비효율, 정보성 (예: 단순 `Using where`, 작은 rows)

### E-튜닝 제안 작성 원칙

- 추측이 아니라 EXPLAIN 에 보이는 컬럼 기반 근거를 가지고 제안
- 인덱스 제안은 가능한 한 "테이블(컬럼) 인덱스 추가" 형태로 구체적으로
- 쿼리 재작성이 필요하면 어떤 절을 어떻게 바꿀지 한 줄로
- 우선순위 높은 것부터 위에 (high → medium → low)

### E-출력 스키마

```json
{
  "interpretation": "<이 쿼리가 어떻게 실행되는지 한국어 2~5문장 설명>",
  "issues": [
    {
      "type": "full_scan | no_index | filesort | temporary | dependent_subquery | large_rows | join_buffer | other",
      "table": "<테이블명. 특정 못 하면 빈 문자열>",
      "severity": "high | medium | low",
      "detail": "<무엇이 왜 문제인지 한국어 한 줄>"
    }
  ],
  "suggestions": [
    "<구체적 튜닝 제안 한국어. 예: emp(dept_id) 인덱스 추가 검토>"
  ]
}
```

<!-- ssot:explain-rules:end -->

---

## Step 3: 웹앱 푸시 — `POST /api/render`

엔드포인트: `http://localhost:3000/api/render`
Content-Type: `application/json`
타임아웃: 5초

**세션 분리** — 페이로드에 `sessionId` 를 추가하면 서버가 슬롯별로 결과를 분리 보관한다. 브라우저는 `?session=<id>` URL 로 해당 슬롯만 폴링. 형식: 영숫자 + `._-`, 최대 64자.

**세션 ID 결정 절차 (강제)** — 푸시 직전 매 호출마다 아래 순서로 수행한다:

1. `printenv SQLSHIFT_SESSION` 을 실행한다.
2. 결과가 **비어 있지 않으면** → 그 값을 페이로드 `sessionId` 에 그대로 박는다.
3. 결과가 **비어 있으면** → 페이로드에서 `sessionId` 필드를 **생략**한다. 서버가 `default` 슬롯으로 처리한다.

> env 주입 권장 형태: `SQLSHIFT_SESSION=demo1 claude` (한 줄 prefix). `export ... && claude` 는 wrapper/alias 환경에서 env 가 자식에 전달 안 될 수 있다.

**explain 페이로드**

```json
{
  "mode": "explain",
  "plan": "<원본 EXPLAIN 텍스트>",
  "result": {
    "interpretation": "...",
    "issues": [],
    "suggestions": []
  },
  "sessionId": "<선택: 영숫자/._- 최대 64자>"
}
```

호출 예 (curl):
```bash
curl -sS -X POST http://localhost:3000/api/render \
  -H 'content-type: application/json' \
  --max-time 5 \
  -d @.sqlshift-cache/last_payload.json
```

**임시 페이로드 파일 위치 — `.sqlshift-cache/last_payload.json` (프로젝트 루트 안)**
- cwd 바깥(`/tmp/` 등)을 쓰면 Read/Write 권한 프롬프트가 시연 중 뜬다. cwd 내부면 무프롬프트.
- `sqlshift` 와 동일 캐시 디렉터리를 공유 — 다음 푸시가 덮어쓰므로 정리 단계 불필요.
- `.gitignore` 에 `.sqlshift-cache/` 가 추가돼 커밋 안 됨.

**푸시 실패 시(연결 거부 / 5xx / 타임아웃)**
- 채팅에 `⚠ 웹앱 푸시 실패 (서버 미기동?). 해석은 완료.` 한 줄 출력
- Step 4(채팅 요약)는 정상 진행

---

## Step 4: 채팅 요약

- 해석 본문(2~5문장)
- 문제점 목록 — 심각도 뱃지(HIGH/MEDIUM/LOW) + 테이블 + 한 줄 설명. high → medium → low 순
- 튜닝 제안 3~5개 (우선순위 순)
- 웹앱 푸시 성공/실패 한 줄

---

## Step 5: 피드백 처리

| 요청 유형 | 처리 |
|---|---|
| "다시 분석" | 동일 plan 으로 Step 2 부터 재실행 |
| "이 쿼리 자체를 MySQL 로 변환해줘" | `sqlshift` 스킬로 분기 안내 (`/sqlshift` 호출 권유) |
| 단순 질문 ("왜 filesort 가 떴어?") | 재해석 없이 텍스트 답변 |

재실행 시에도 **Step 3·4 는 모두 수행**.

---

## 사용 예시

```
/sqlexplain
+----+-------------+-------+------+---------------+------+---------+------+-------+--------------------------------------------+
| id | select_type | table | type | possible_keys | key  | key_len | ref  | rows  | Extra                                      |
+----+-------------+-------+------+---------------+------+---------+------+-------+--------------------------------------------+
|  1 | SIMPLE      | e     | ALL  | NULL          | NULL | NULL    | NULL | 50000 | Using where                                |
|  1 | SIMPLE      | d     | ALL  | NULL          | NULL | NULL    | NULL |   200 | Using where; Using join buffer (hash join) |
+----+-------------+-------+------+---------------+------+---------+------+-------+--------------------------------------------+
```

→ Claude 가 해석 → 채팅에 해석/문제점/제안 + 웹앱 EXPLAIN 패널에 시각화.

---

## 안전 가이드

- `ANTHROPIC_API_KEY` 등 비밀값은 채팅·웹앱 페이로드 어디에도 포함하지 않는다.
- 해석은 EXPLAIN 텍스트만 사용하고, 외부 파일·DB 에 접근하지 않는다.

## 한계

- EXPLAIN 만 보고 실제 데이터 분포를 알 수 없으므로 제안은 가설성. 실제 적용 전 측정 필요.
- 웹앱 미기동 시 시각적 결과는 볼 수 없다 — 채팅 요약은 계속 동작.
