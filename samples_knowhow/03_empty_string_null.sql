-- ============================================================
-- [노하우 #3] 빈 문자열과 NULL 차이
-- ------------------------------------------------------------
-- 차별 포인트:
--   - 룰 OFF: `col IS NULL` / `col IS NOT NULL` 을 그대로 옮김
--             → Oracle 시절 ''(빈 문자열)로 INSERT 된 행이
--               MySQL 에서는 NULL 이 아니라서 누락/오탐 발생.
--   - 룰 ON : `IS NULL` → `(col IS NULL OR col = '')`,
--             `IS NOT NULL` → `(col IS NOT NULL AND col <> '')`
--             로 모두 확장.
-- 검증 방법: 변환 결과의 WHERE 절 3줄이 모두 길어졌는지 확인.
--           '미입력 건' 카운트가 룰 ON/OFF 에 따라 달라짐.
-- ============================================================

SELECT
    CUST_ID,
    CUST_NM,
    REMARK,
    NICKNAME,
    ADDR_DETAIL
FROM CUSTOMER
WHERE REMARK      IS NULL
   OR NICKNAME    IS NOT NULL
   OR ADDR_DETAIL IS NULL;
