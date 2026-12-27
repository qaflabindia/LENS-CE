-- Fix public schema ownership for lens_user
ALTER SCHEMA public OWNER TO lens_user;
GRANT ALL ON SCHEMA public TO lens_user;
GRANT ALL PRIVILEGES ON DATABASE lens_db TO lens_user;
