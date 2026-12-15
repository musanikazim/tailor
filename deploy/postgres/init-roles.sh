#!/bin/sh
# Creates the three database roles on the first start of an empty database.
#
#   tailor_owner     owns the tables and runs migrations. Not used by the apps.
#   tailor_app       used by the API and worker. Subject to row-level security,
#                    so it only ever sees the shop set for the current transaction.
#   tailor_platform  used only for the Platform Admin console. It can read and
#                    change shops but has no access to shop data such as users.
#
# Passwords come from the environment (see .env). Nothing is fixed here.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v owner_password="$DB_OWNER_PASSWORD" \
  -v app_password="$DB_APP_PASSWORD" \
  -v platform_password="$DB_PLATFORM_PASSWORD" <<'SQL'
CREATE ROLE tailor_owner LOGIN BYPASSRLS PASSWORD :'owner_password';
CREATE ROLE tailor_app LOGIN NOBYPASSRLS PASSWORD :'app_password';
CREATE ROLE tailor_platform LOGIN NOBYPASSRLS PASSWORD :'platform_password';

CREATE DATABASE tailor OWNER tailor_owner;
REVOKE ALL ON DATABASE tailor FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE tailor TO tailor_app, tailor_platform;
-- Prisma Migrate needs a scratch database it can create and drop in development.
ALTER ROLE tailor_owner CREATEDB;
SQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname tailor <<'SQL'
ALTER SCHEMA public OWNER TO tailor_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO tailor_app, tailor_platform;
SQL
