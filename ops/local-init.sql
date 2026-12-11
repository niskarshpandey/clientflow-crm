\set ON_ERROR_STOP on
\getenv app_password LOCAL_APP_PASSWORD
\getenv migration_password LOCAL_MIGRATION_PASSWORD
CREATE ROLE clientflow_app LOGIN PASSWORD :'app_password';
CREATE ROLE clientflow_migrate LOGIN PASSWORD :'migration_password';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO clientflow_migrate;
