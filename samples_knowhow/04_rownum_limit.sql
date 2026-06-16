-- ============================================================
-- [노하우 #4] ROWNUM → LIMIT 시 정렬 보장 차이 (인라인 뷰 페이징)
-- ------------------------------------------------------------
-- 차별 포인트:
--   - 룰 OFF: Oracle 의 ROW_NUMBER() OVER (...) + 인라인 뷰 +
--             WHERE RN BETWEEN a AND b 페이징 패턴을
--             구조 그대로 옮기거나 어색하게 변환.
--             → MySQL 에서 불필요한 서브쿼리·정렬 중복 발생.
--   - 룰 ON : 인라인 뷰를 평탄화 → `ORDER BY ... LIMIT N OFFSET M`
--             단일 쿼리로 재작성. 비결정성 경고도 함께.
-- 검증 방법: 변환 결과가 단일 SELECT 로 평탄화됐는지,
--           LIMIT 20 OFFSET 20 형태로 페이지 번호가 반영됐는지 확인.
-- ============================================================

SELECT *
FROM (
    SELECT LOG_ID,
           USER_ID,
           EVT_TS,
           EVT_TYPE,
           ROW_NUMBER() OVER (ORDER BY EVT_TS DESC) AS RN
    FROM ACCESS_LOG
    WHERE EVT_TYPE = 'LOGIN'
)
WHERE RN BETWEEN 21 AND 40;
