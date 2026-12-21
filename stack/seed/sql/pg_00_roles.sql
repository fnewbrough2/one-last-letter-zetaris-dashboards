-- Idempotent role and database creation for Workshop ERP (SYNTHETIC).
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'ro_user', :'ro_pw')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'ro_user') \gexec

SELECT format('ALTER ROLE %I WITH PASSWORD %L', :'ro_user', :'ro_pw') \gexec

SELECT 'CREATE DATABASE workshop_erp'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'workshop_erp') \gexec
