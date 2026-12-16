-- Creates the three database roles on the first start of an empty database.
--
--   tailor_owner     owns the tables and runs migrations. Not used by the apps.
--   tailor_app       used by the API and worker. Subject to row-level security,
--                    so it only ever sees the shop set for the current transaction.
--   tailor_platform  used only for the Platform Admin console. It can read and
--                    change shops but has no access to shop data such as users.
--
-- Passwords come from the environment (see .env). Nothing is fixed here.
--
-- This is plain SQL run by psql rather than a shell script on purpose: a shell
-- script checked out on Windows with CRLF line endings fails with
-- "bad interpreter" (exit 126), while psql reads CRLF and LF alike.

\set ON_ERROR_STOP on
\getenv owner_password DB_OWNER_PASSWORD
\getenv app_password DB_APP_PASSWORD
\getenv platform_password DB_PLATFORM_PASSWORD

-- Stop with a clear message instead of creating roles with empty passwords.
SELECT :{?owner_password} AND :{?app_password} AND :{?platform_password} AS passwords_set \gset
\if :passwords_set
\else
  \warn 'DB_OWNER_PASSWORD, DB_APP_PASSWORD and DB_PLATFORM_PASSWORD must be set (run node deploy/init-env.mjs).'
  SELECT 1/0;
\endif

CREATE ROLE tailor_owner LOGIN BYPASSRLS PASSWORD :'owner_password';
CREATE ROLE tailor_app LOGIN NOBYPASSRLS PASSWORD :'app_password';
CREATE ROLE tailor_platform LOGIN NOBYPASSRLS PASSWORD :'platform_password';

CREATE DATABASE tailor OWNER tailor_owner;
REVOKE ALL ON DATABASE tailor FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE tailor TO tailor_app, tailor_platform;
-- Prisma Migrate needs a scratch database it can create and drop in development.
ALTER ROLE tailor_owner CREATEDB;

\connect tailor
ALTER SCHEMA public OWNER TO tailor_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO tailor_app, tailor_platform;
