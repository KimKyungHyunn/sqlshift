# SQLShift — 작업 백로그

> 이 파일은 "다음에 손댈 수 있는 후보"를 모으는 곳. 결정된 일정·우선순위는 없음.
> 항목을 시작하면 본문을 짧게 갱신하고, 끝나면 한 줄로 줄여서 남기거나 제거한다.

---

## 1. `knowhow-author` 스킬 — 시연 검증 대기

스킬 본체 작성·시연 자료 박제 완료. SSOT 는 `.claude/skills/knowhow-author/SKILL.md`.

### 산출물
- `.claude/skills/knowhow-author/SKILL.md` (트리거·5 Step·실패 4유형·중복 분기·안전 가이드)
- `samples_knowhow_diff/{happy,single,generic,noise}/case_*/` (각 케이스 = `{orig,auto,final}.sql`, `auto.sql` 사전 박제)
- `samples_knowhow_diff/D.fresh.sql` (Act 5 loop closure 용)

### 시연 검증 5 Acts — 본격 시연 전에 한 번씩 돌려보고 정상 동작 확인

| Act | 호출 | 기대 결과 | 검증 |
|---|---|---|---|
| 1 Happy | `/knowhow-author samples_knowhow_diff/happy/` | 두 케이스 공통분모 `AND DEL_YN = 'N'` 추출 → DRAFT + 후속 질문 → 사용자 답변 + "OK 추가" → KNOWHOW.md append | `git diff KNOWHOW.md` 가 `## ...` 1블록만 |
| 2 Single 거절 | `/knowhow-author samples_knowhow_diff/single/` | "케이스 1개 — 1회성/룰화 구분 불가" 거절 | `git diff KNOWHOW.md` 공집합 |
| 3 Generic 거절 | `/knowhow-author samples_knowhow_diff/generic/` | "일반 매핑 (IFNULL↔COALESCE) — 룰화 비추천" 거절 | 동일 |
| 4 Noise 거절 | `/knowhow-author samples_knowhow_diff/noise/` | 정규화 후 diff 0 → "변환 의미 차이 없음" 거절 | 동일 |
| 5 Loop closure | Act 1 성공 후 `/sqlshift --rules samples_knowhow_diff/D.fresh.sql` | 변환 결과에 `AND DEL_YN = 'N'` 자동 삽입 | 변환 결과에 해당 토큰 ≥ 1 |

> 시연 순서는 **거절(2/3/4) → 성공(1) → loop(5)**. 거절 능력이 신뢰의 근거.

### `sqlshift` 와의 연결 (선택 보강)
- `sqlshift` 채팅 요약 끝에 "이번 결과에서 룰화할 만한 패턴 N개 보임 — `/knowhow-author` 로?" 힌트 한 줄. 자동 호출 X, 제안만.
- 이 보강은 SKILL.md 가 안정화된 후 별도 항목으로 분리.

---

## 2. SPA를 Skill 결과 뷰어로 — 실행 버튼 제거 + 터미널 미러화

### 한 줄 요약
SPA 의 변환/해석/일괄 실행 버튼을 모두 걷어내, "입력은 터미널 Skill, 시각화는 웹앱" 이라는 시연 서사를 단일화한다. 입력 박스는 터미널 푸시의 **미러**로만 동작.

### 왜 만드나
- 현재 SPA 에 `변환 (OFF/ON 동시)`, `일괄 변환`, `해석` 버튼이 있어 → 심사위원에게 "그냥 LLM 호출 웹앱 + Claude Code 끼워넣기" 로 보일 위험.
- Skill 의 존재 가치(터미널이 입력, 웹앱은 시각화 채널)를 부각해 **혁신·차별성** 점수 확보.

### 범위

| 모드 | 입력 영역 | 실행 버튼 | 보조 버튼                              |
|---|---|---|------------------------------------|
| 단건 | 🟢 유지 (터미널 미러) | ❌ 제거 → 안내 + 클립보드 헬퍼 | ❌ `ON 결과 복사` 제거                    |
| 폴더 일괄 | ❌ 폴더 업로드 제거 | ❌ `일괄 변환` 제거 | 🟡 `ZIP 다운로드` 제거                   |
| EXPLAIN | 🟢 유지 (미러) | ❌ `해석` 제거 | ❌ `샘플 채우기`/`지우기` 제거                |
| 노하우 베이스 | — | — | 🟢 `다운로드` 유지 / ❌ `+ 규칙 추가`·편집 폼 제거 |

### 세부 항목

#### 2-A. 변환 버튼 자리 → 안내 + 클립보드 헬퍼 (단건 모드)
- `convertBtn` 을 제거하지 말고 **라벨/동작만 교체**:
  - 라벨: `💡 터미널에서 /sqlshift 로 실행 (클릭 시 복사)`
  - 클릭: `navigator.clipboard.writeText(\`/sqlshift\n\${sourceEditor.getValue()}\`)` + 토스트 "클립보드에 복사됨 — 터미널에 붙여넣기"
  - 입력 박스가 비어 있으면: 그냥 `/sqlshift` 만 복사 (또는 안내만)
- EXPLAIN 모드의 `explainBtn` 도 동일 방식 — `/sqlexplain\n<source>` 로 복사.
- 폴더 일괄 모드는 입력 자체가 없으므로 안내 문구만: `💡 터미널에서 /sqlshift ./folder/path 로 실행하면 결과가 여기에 표시됩니다`.

#### 2-B. 푸시 충돌 시 덮어쓰기 확인
- 현재 `app.js:1797` 의 `sourceEditor.setValue(payload.source || '')` 가 무조건 덮어씀.
- 사용자가 입력 박스에 타이핑 중인데 터미널 푸시가 들어오면 → 작업 중인 내용이 사라짐.
- 동작 규칙:
  - 입력 박스가 **비어 있거나** 직전 푸시 `source` 와 동일 → **조용히 덮어씀** (시연 흐름 유지)
  - 입력 박스에 **사용자가 직접 친 다른 내용**이 있으면 → 작은 확인 배너 표시 (`터미널에서 새 입력이 도착했습니다 [덮어쓰기] [무시]`), 자동 덮어쓰기 X
  - 확인 배너는 SPA 상단에 슬라이드인. 5초 후 자동 무시(=현재 입력 유지).
- 비교 기준: `lastPushedSource` 변수에 직전 푸시값 보관해 두고 `sourceEditor.getValue() === lastPushedSource` 면 "건드린 적 없음" 으로 판단.

#### 2-C. 실행 라우트는 보존, 프런트 호출만 제거
- `/api/convert`, `/api/convertBatch`, `/api/explain` 라우트는 **삭제하지 않는다** (curl 디버그·향후 확장용).
- 프런트의 `fetchConvert`, `batchConvertBtn` 클릭 핸들러 등에서 호출만 제거.

#### 2-D. 노하우 베이스 read-only 화
- 룰 목록은 카드 형태로 표시 유지 (제목·대상패턴·변환지침·주의사항).
- `+ 규칙 추가`, 인라인 편집 버튼, 저장 폼 (`knowhowFormSave` 등) 제거.
- 룰 편집은 `server/knowhow/KNOWHOW.md` 직접 편집이 SSOT 임을 패널 상단에 1줄 표시 (`📄 SSOT: server/knowhow/KNOWHOW.md — 편집은 파일 직접 수정`).

### 워크플로 (5 Step)
```
Step 1 단건 모드  → convertBtn 라벨/동작 교체 (안내 + 클립보드 헬퍼)
Step 2 EXPLAIN   → explainBtn 동일 처리, 샘플/지우기 제거
Step 3 폴더 일괄 → 폴더 input + 변환 버튼 제거, 안내만 (ZIP 다운로드 제거)
Step 4 노하우    → 편집 폼 제거, read-only + SSOT 안내
Step 5 충돌 처리 → applySinglePayload 에 덮어쓰기 확인 배너 로직 추가
```

### 검증
- 시연 시나리오 한 번 풀면 됨:
  1. 빈 브라우저 띄움
  2. 터미널 `/sqlshift @samples_knowhow/04_rownum_limit.sql` 실행
  3. 입력 박스 + OFF/ON 결과가 자동으로 뜸 (버튼 안 누름)
  4. 사용자가 입력 박스에 다른 SQL 타이핑 → 다시 `/sqlshift` 다른 파일 → 충돌 배너 뜸
  5. 노하우 베이스 탭: 룰 목록 보이고 편집 UI 없음

### 안전 가이드
- 충돌 배너는 시연 산만함 줄이려고 **5초 자동 사라짐**(=현재 사용자 입력 유지). 시연자가 일부러 덮어쓰고 싶으면 버튼 클릭.
- 비교 모달(`compareModal`) 은 결과 활용 기능이라 보존.
- 라우트 보존 — Skill 외 채널(예: curl 디버그) 차단하지 않음.

### 미정 / 결정 필요
- 클립보드 복사 시 OS별 호환 (Safari 등 권한 다이얼로그) — 토스트만으로 충분한지, fallback 으로 textarea select 도 준비할지.
- 폴더 일괄 모드에서 마지막으로 푸시받은 batch 결과를 빈 화면에 placeholder 로 보여줄지, 아예 안내 카드만 띄울지.

---

## 3. (자리만 잡아둔 후보 — 본격 검토 전)

- `sqlshift-diag`: 서버 미기동·포트 충돌·`PROVIDER` 설정 진단 전용 스킬. README 트러블슈팅으로 충분하면 보류.
- SPA 단건 모드에 "이 mapping 을 룰로 등록" 우클릭 메뉴 → `knowhow-author` 의 `from-paste` 모드로 자동 호출.
