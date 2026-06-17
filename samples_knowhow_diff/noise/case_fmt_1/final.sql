select id,
       IFNULL(name, '미정')
  from tb_a
 where col = 'X';
