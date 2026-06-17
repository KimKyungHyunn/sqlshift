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
