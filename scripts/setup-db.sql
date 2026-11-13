-- Run as postgres superuser against PostgreSQL 17 (port 5432).
-- Example:
--   "C:\Program Files\PostgreSQL\17\bin\psql.exe" -h 127.0.0.1 -U postgres -f scripts/setup-db.sql

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'erp') THEN
    CREATE ROLE erp LOGIN PASSWORD 'erp_dev_password';
  END IF;
END
$$;

SELECT 'Create database indian_erp manually if this file is re-run and it already exists';
