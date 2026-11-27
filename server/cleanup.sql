DELETE FROM projects WHERE client_id LIKE 'CTEST%' OR pid LIKE 'PTEST%';
DELETE FROM users WHERE client_id LIKE 'CTEST%';
SELECT COUNT(*) AS remaining FROM projects;
