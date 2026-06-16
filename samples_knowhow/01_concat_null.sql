-- ============================================================
-- [노하우 #1] 문자열 결합(||) → CONCAT 시 NULL 처리 차이
-- ------------------------------------------------------------
-- 차별 포인트:
--   - 룰 OFF: `a || b` → `CONCAT(a, b)` 로 단순 변환
--             → MIDDLE_NAME 이 NULL 이면 전체 결과가 NULL
--   - 룰 ON : `CONCAT_WS('', ...)` 또는 `IFNULL(col, '')` 로 감쌈
--             → NULL 을 빈 문자열로 처리해 결과 보존
-- 검증 방법: MIDDLE_NAME 이 NULL 인 행에서 FULL_NAME 결과 비교.
-- ============================================================

SELECT
    USER_ID,
    FIRST_NAME || ' ' || MIDDLE_NAME || ' ' || LAST_NAME AS FULL_NAME,
    '[' || DEPT_CODE || '] ' || DEPT_NAME AS DEPT_LABEL
FROM EMP_MASTER
WHERE USE_YN = 'Y';
