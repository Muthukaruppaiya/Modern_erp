# Creates local role `erp` and database `indian_erp` on PostgreSQL 17 (port 5432).
# Requires the local postgres superuser password (this machine uses postgres/postgres).

$ErrorActionPreference = "Stop"
$psql = "C:\Program Files\PostgreSQL\17\bin\psql.exe"
if (-not (Test-Path $psql)) {
  throw "PostgreSQL 17 psql not found at $psql"
}

$env:PGPASSWORD = if ($env:POSTGRES_SUPERUSER_PASSWORD) { $env:POSTGRES_SUPERUSER_PASSWORD } else { "postgres" }

& $psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -c @"
DO `$`$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'erp') THEN
    CREATE ROLE erp LOGIN PASSWORD 'erp_dev_password' CREATEDB;
  ELSE
    ALTER ROLE erp CREATEDB;
  END IF;
END
`$`$;
"@

$exists = & $psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='indian_erp'"
if (-not $exists.Trim()) {
  & $psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE indian_erp OWNER erp;"
}

& $psql -h 127.0.0.1 -p 5432 -U postgres -d indian_erp -v ON_ERROR_STOP=1 -c "GRANT ALL ON SCHEMA public TO erp; ALTER SCHEMA public OWNER TO erp;"
Write-Host "Database indian_erp is ready for user erp."
