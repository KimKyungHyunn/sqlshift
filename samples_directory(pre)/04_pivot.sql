SELECT * FROM (SELECT dept_id, salary FROM employees)
                  PIVOT (SUM(salary) FOR dept_id IN (10 AS d10, 20 AS d20, 30 AS d30));
