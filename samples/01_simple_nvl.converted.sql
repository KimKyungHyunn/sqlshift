SELECT CONCAT_WS('', emp_id, emp_name) as idname, IFNULL(emp_name, '미정') AS name, NOW() AS now FROM employees;
