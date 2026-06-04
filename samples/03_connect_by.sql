SELECT LEVEL, emp_id, mgr_id, name
  FROM employees
 START WITH mgr_id IS NULL
CONNECT BY PRIOR emp_id = mgr_id;
