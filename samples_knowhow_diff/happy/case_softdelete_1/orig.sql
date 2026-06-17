SELECT user_id, name, NVL(nick, '미정') AS nick
  FROM tb_user
 WHERE org_cd = 'A001'
   AND reg_dt >= TRUNC(SYSDATE - 30);
