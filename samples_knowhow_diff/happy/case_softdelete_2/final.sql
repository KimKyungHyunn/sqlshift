SELECT COUNT(*) AS cnt
  FROM tb_order
 WHERE order_dt >= CURDATE()
   AND DEL_YN = 'N';
