MERGE INTO EQP_STATUS A
    USING (
        SELECT #{eqpId} AS EQP_ID
         , #{statCd} AS STAT_CD
        FROM DUAL
    ) B
    ON (A.EQP_ID = B.EQP_ID)
    WHEN MATCHED THEN
        UPDATE SET
            A.STAT_CD       = B.STAT_CD
            , A.LAST_CHG_DATE = SYSDATE
    WHEN NOT MATCHED THEN
        INSERT (EQP_ID, STAT_CD, FRST_REG_DATE)
            VALUES (B.EQP_ID, B.STAT_CD, SYSDATE);