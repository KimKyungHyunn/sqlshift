-- ============================================================
-- [노하우 #7] 정수형 표준: NUMBER → BIGINT 고정
-- ------------------------------------------------------------
-- 차별 포인트:
--   - 룰 OFF: LLM 의 기본 선호대로 NUMBER → DECIMAL(p,0) 또는 INT 로
--             변환되는 경우가 잦음 → 사내 비표준.
--   - 룰 ON : 정수형 NUMBER 는 자릿수 무관하게 모두 BIGINT 로 통일.
--             NUMBER(p,s) 처럼 소수부가 있는 것만 DECIMAL(p,s) 유지.
--             NUMBER(1) 플래그라도 정수 컨벤션이면 BIGINT,
--             명백한 boolean 이면 TINYINT(1) 허용.
--             AUTO_INCREMENT 컬럼은 BIGINT AUTO_INCREMENT.
-- 검증 포인트:
--   1) USER_ID/ORDER_ID/CNT/AMT_KRW → BIGINT 로 변환됐는가
--   2) PRICE NUMBER(10,2) → DECIMAL(10,2) 그대로 유지됐는가
--   3) USE_YN_FLAG NUMBER(1) 의 처리 방향(BIGINT vs TINYINT) 확인
--   4) ID 컬럼이 BIGINT AUTO_INCREMENT 로 나왔는가
-- ============================================================

CREATE TABLE ORDER_ITEM (
    ITEM_ID       NUMBER         NOT NULL,         -- PK, AUTO_INCREMENT 대상
    ORDER_ID      NUMBER(19)     NOT NULL,         -- FK
    USER_ID       NUMBER(10)     NOT NULL,
    PRODUCT_CD    VARCHAR2(32)   NOT NULL,
    QTY           NUMBER(8)      DEFAULT 0,
    PRICE         NUMBER(10, 2)  DEFAULT 0,        -- 소수부 있음 → DECIMAL 유지
    AMT_KRW       NUMBER(15)     DEFAULT 0,
    USE_YN_FLAG   NUMBER(1)      DEFAULT 1,        -- 플래그 용도
    CONSTRAINT PK_ORDER_ITEM PRIMARY KEY (ITEM_ID)
);
