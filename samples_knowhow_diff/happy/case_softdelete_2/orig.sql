SELECT COUNT(*) AS cnt
  FROM tb_order
 WHERE order_dt >= TRUNC(SYSDATE);
