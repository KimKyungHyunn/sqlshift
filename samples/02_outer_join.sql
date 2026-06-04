SELECT e.name, d.dept_name
  FROM employees e, departments d
 WHERE e.dept_id = d.dept_id(+) AND ROWNUM <= 10;
