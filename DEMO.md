# SQLShift 시연 계획

> 사내 Skill 경진대회 시연 흐름. 10분 기준.
> 발표 한 줄: **"입력은 터미널 Skill, 시각화는 웹앱"** — 단순 LLM 호출 웹앱이 아니라, Skill 워크플로가 결과 채널을 가진 구조임을 보인다.

---

## 0. 사전 준비 (시연 시작 1분 전)

| 항목 | 명령 / 확인 |
|---|---|
| 웹앱 기동 | 터미널 A: `npm start` → `http://localhost:3000` 200 OK |
| Claude Code 진입 | 터미널 B: `SQLSHIFT_SESSION=demo1 claude` (env prefix 형태 강제 — wrapper 환경 호환) |
| 브라우저 | `http://localhost:3000?session=demo1` 빈 화면으로 열어두기 |

비고 
- 세션 id 주입 없이 터미널 실행 및 http://localhost:3000 ui 확인도 가능함
- 단 해당 터미널로 여러 테스트 진행 시 이전의 테스트 결과가 브라우저에서 지워짐

---

## 1. 단건 — OFF/ON 듀얼 비교 (3분)

**메시지**: "Skill 의 핵심 차별점 = 사내 노하우 룰 자동 주입, OFF/ON 동시 비교"

```
/sqlshift
SELECT NVL(name, '미정') AS name, SYSDATE AS now
  FROM employees
 WHERE ROWNUM <= 10;
```

기대 동작:
- 좌측 OFF 패널 · 우측 ON 패널 동시 채워짐 (듀얼 푸시)
- 8색 고정 팔레트로 매핑 하이라이트
- 난이도 뱃지(Easy/Medium/Hard) / warnings / mapping note 짚어주기
- ON 결과에는 `[사용자룰 N]` 마커 부착

---

## 2. 사내 룰이 진짜 먹히는지 (2분)

**메시지**: "일반 LLM 이 못 잡는 사내 컨벤션 — KNOWHOW.md 가 SSOT"

```
/sqlshift --rules @samples_knowhow/03_empty_string_null.sql
/sqlshift --rules @samples_knowhow/05_pii_masking.sql
```

기대 동작:
- 우측 ON 결과에만 빈 문자열 NULL 처리 / PII 마스킹 래핑이 반영
- 좌측 OFF 와 직접 비교 → "이런 정책은 모델 단독으로 못 잡는다"
- 노하우 베이스 탭 열어 `server/knowhow/KNOWHOW.md` SSOT 표시

---

## 3. 폴더 일괄 + 리뷰 리포트 (2분)

```
/sqlshift --rules ./samples_demo
```

기대 동작:
- `./samples-converted/` 생성, 각 `.sql`/`.xml` 변환·저장
- `_review_report.md` 자동 작성 (요약 표 + Hard/실패 노트)
- 웹앱 폴더 모드: 요약 표(총/Easy/Medium/Hard/Failed) + 파일 클릭 시 좌우 비교 모달
- 하드 캡 20개 강조 (시연 안정성 + 토큰 한계 대비 고정값)

---

## 4. 별도 스킬 — EXPLAIN 해석 (2분)

**메시지**: "Skill 은 한 도구가 아니라 워크플로 단위 — 변환과 진단을 분리"

```
/sqlexplain
<MySQL EXPLAIN 결과 붙여넣기>
```

기대 동작:
- 한국어 해석 + 성능 문제점 + 튜닝 제안이 EXPLAIN 패널에 푸시
- `/sqlshift` 입력에 EXPLAIN 형식이 들어오면 거부 메시지 → 트리거 분리 확인

---
