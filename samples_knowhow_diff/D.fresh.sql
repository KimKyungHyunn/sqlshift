SELECT user_id, name, NVL(email, 'noemail@x') AS email
  FROM tb_member
 WHERE join_dt >= TRUNC(SYSDATE - 7);
