SELECT
    USER_ID,
    FIRST_NAME || ' ' || MIDDLE_NAME || ' ' || LAST_NAME AS FULL_NAME,
    '[' || NVL(DEPT_CODE, '000') || '] ' || DEPT_NAME AS DEPT_LABEL
FROM tb_user;
