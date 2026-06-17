SELECT user_id, name, IFNULL(nick, '미정') AS nick
  FROM tb_user
 WHERE org_cd = 'A001'
   AND reg_dt >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
   AND DEL_YN = 'N';
