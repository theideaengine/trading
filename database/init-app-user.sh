#!/bin/sh
# Creates the least-privilege database login the app uses (it can read and write rows, not change tables).
# Runs once, when the database volume is first created.
set -e
APP_PASSWORD="$(cat /run/tradingdesk/app_db_password)"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'trading_app') THEN
      CREATE ROLE trading_app WITH LOGIN PASSWORD '${APP_PASSWORD}';
    END IF;
  END
  \$\$;

  GRANT CONNECT ON DATABASE ${POSTGRES_DB} TO trading_app;
  GRANT USAGE ON SCHEMA public TO trading_app;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO trading_app;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO trading_app;
EOSQL
