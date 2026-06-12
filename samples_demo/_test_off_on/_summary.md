# 사내 룰 OFF/ON 비교 테스트 결과

- 실행: 2026-06-12 (Claude Code provider, `/api/convert` 직접 호출)
- 입력: `samples_demo/{HistoryMapper,UserPagingMapper,PhoneFormatMapper}.xml`
- 비교: `applySkill=false` (OFF) vs `applySkill=true` (ON)

> 주의: 이 결과는 `server/prompts/conversion.js` 가 SSOT 마커 기반으로 리팩토링되기 직전에 수집되었습니다. 현재 코드(SSOT 기반)로 재실행 시 세부 표현은 달라질 수 있으나, OFF/ON 의 정책 차이(sentinel·USE_YN·마스킹·헤더) 자체는 동일하게 발동되어야 합니다.

---

## 케이스 1 — HistoryMapper (sentinel 룰)

| 항목 | OFF | ON |
|---|---|---|
| END_DT 조건 | `END_DT = '9999-12-31'` | `END_DT IS NULL` |
| 표준 헤더 | 없음 | `<!-- [MIGRATED 2026 by SQLShift] -->` |
| 룰 마커 | 0건 | `[사용자룰 1]` × 2 (warning + note) |
| warnings 개수 | 3 | 2 |

발동 룰: **사용자룰 1 — 종료일 sentinel(99991231) → NULL 정책** + 표준 헤더.

---

## 케이스 2 — UserPagingMapper (USE_YN + 마스킹 룰)

| 항목 | OFF | ON |
|---|---|---|
| WHERE 조건 | `WHERE USE_YN = 'Y'` | `WHERE deleted_at IS NULL` |
| EMAIL 컬럼 | `EMAIL` 그대로 노출 | `CONCAT(LEFT(SUBSTRING_INDEX(EMAIL,'@',1),2),'****@',SUBSTRING_INDEX(EMAIL,'@',-1)) AS EMAIL` |
| 페이징 구조 | `ROW_NUMBER() OVER(...)` + 서브쿼리 | `LIMIT/OFFSET` 평탄화 |
| 표준 헤더 | 없음 | 있음 |
| 룰 마커 | 0건 | `[사용자룰 2]`, `[사용자룰 3]` |

발동 룰: **사용자룰 2 — USE_YN → soft-delete**, **사용자룰 3 — EMAIL 마스킹** + 표준 헤더.

---

## 케이스 3 — PhoneFormatMapper (마스킹 룰)

| 항목 | OFF | ON |
|---|---|---|
| PHONE 노출 | `SUBSTR(PHONE, 1, 3) AS PHONE_PREFIX` | `CONCAT(LEFT(PHONE,3),'-****-',RIGHT(PHONE,4)) AS PHONE_PREFIX` |
| 마스킹 정책 | 없음 (앞자리만 잘림) | 사내 표준 `010-****-1234` 패턴 |
| 표준 헤더 | 없음 | 있음 |
| 룰 마커 | 0건 | `[사용자룰 3]` × 2 |

발동 룰: **사용자룰 3 — 민감정보 컬럼 자동 마스킹** + 표준 헤더.

---

## 결론

| 항목 | 결과 |
|---|---|
| OFF→ON 시각적 차이 | 3/3 케이스 모두 명확히 발생 |
| 룰 마커 출력 | 정상 (1, 2, 3 모두 등장) |
| 표준 헤더 삽입 | 3/3 모두 정상 |
| OFF 결과 정확성 | 양호 (LLM 일반 지식으로 정상 변환) |

발표 시 위 3개 파일을 좌·우 비교로 시연하면 사내 노하우의 가치가 명확히 드러납니다.
