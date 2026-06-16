-- ============================================================
-- [노하우 #2] 날짜 포맷 토큰 변환 (Oracle ↔ MySQL 형식 문자열)
-- ------------------------------------------------------------
-- 차별 포인트:
--   - 룰 OFF: TO_CHAR/TO_DATE 만 DATE_FORMAT/STR_TO_DATE 로 바꾸고
--             까다로운 토큰(FM·DY·IW·FF3·Q·WW, HH/MI 혼동)을
--             그대로 두거나 잘못 매핑함 → 결과 문자열 깨짐.
--   - 룰 ON : 토큰까지 명시적으로 치환
--             YYYY→%Y, MM→%m, DD→%d, HH24→%H, MI→%i, SS→%s,
--             FMMonth→%M, DY→%a, IYYY-IW→%x-%v, FF3→%f (마이크로초),
--             Q/WW 는 QUARTER()/WEEK() 함수로 분리.
--             특히 MM(월)/MI(분) 구분 주의.
-- 검증 방법: 결과 문자열에 'FMMonth' / 'DY' / 'IW' / 'FF3' 같은
--           Oracle 전용 토큰이 남아 있지 않은지 확인.
-- ============================================================

SELECT
    ORDER_ID,
    TO_CHAR(ORDER_DT, 'YYYY-MM-DD HH:MI:SS')         AS HH_MI_TRAP,    -- HH/MI 혼동 유도
    TO_CHAR(ORDER_DT, 'FMMonth DY, YYYY')            AS LOCALE_TXT,    -- FM/Month/DY
    TO_CHAR(ORDER_DT, 'IYYY-"W"IW')                  AS ISO_WEEK,      -- ISO 주차
    TO_CHAR(ORDER_DT, 'YYYY/MM/DD HH24:MI:SS.FF3')   AS WITH_MS,       -- 밀리초
    TO_CHAR(ORDER_DT, 'Q')                           AS QTR,           -- 분기
    TO_CHAR(ORDER_DT, 'WW')                          AS WEEK_NO        -- 주차
FROM ORDER_HIST
WHERE ORDER_DT >= TO_DATE('20260101', 'YYYYMMDD');
