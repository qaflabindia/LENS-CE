#!/bin/bash
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    ALTER SCHEMA public OWNER TO lens_user;
    GRANT ALL ON SCHEMA public TO lens_user;
    GRANT ALL PRIVILEGES ON DATABASE lens_db TO lens_user;
EOSQL
