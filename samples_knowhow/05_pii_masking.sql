-- ============================================================
-- [노하우 #5] 민감정보 컬럼(PHONE, JUMIN, EMAIL) 자동 마스킹
-- ------------------------------------------------------------
-- 차별 포인트:
--   - 룰 OFF: PHONE / JUMIN / EMAIL 을 원본 그대로 SELECT.
--             → 사내 개인정보 정책 위반 가능.
--   - 룰 ON : SELECT 절에서 자동 마스킹 래핑.
--             PHONE → CONCAT(LEFT(PHONE,3),'-****-',RIGHT(PHONE,4)) AS PHONE
--             JUMIN → CONCAT(LEFT(JUMIN,6),'-*******')              AS JUMIN
--             EMAIL → CONCAT(LEFT(SUBSTRING_INDEX(EMAIL,'@',1),2),
--                            '****@', SUBSTRING_INDEX(EMAIL,'@',-1)) AS EMAIL
--             단, WHERE 절·JOIN 키로 쓰이는 PHONE 은 원본 유지.
-- 검증 포인트:
--   1) SELECT 의 PHONE / JUMIN / EMAIL 컬럼이 마스킹 함수로 래핑됐는가
--   2) alias 가 원본 컬럼명과 동일하게 유지됐는가 (resultType=map 호환)
--   3) WHERE 의 PHONE 비교는 원본 그대로인가
-- ============================================================

SELECT
    M.MEMBER_ID,
    M.MEMBER_NM,
    M.PHONE,
    M.JUMIN,
    M.EMAIL
FROM MEMBER M
WHERE M.USE_YN = 'Y'
  AND M.PHONE = '010-1234-5678';
