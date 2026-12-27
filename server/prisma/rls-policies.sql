-- ============================================
-- ROW LEVEL SECURITY (RLS) IMPLEMENTATION — NOT CURRENTLY ACTIVE
-- ============================================
-- STATUS: the query-layer half of this is now built and tested —
-- src/lib/tenant-context.ts + src/lib/prisma.ts's Prisma Client Extension
-- transparently set app.current_org_id (via SET LOCAL, scoped per-transaction
-- so it's safe under PgBouncer transaction pooling) on every query made
-- through the default `prisma` export, gated behind the
-- LENS_ENFORCE_DB_TENANT_ISOLATION env var (default: off).
--
-- THE ACTUAL BLOCKER — proved empirically against this project's own
-- docker-compose Postgres, not theoretical: the database role the app
-- connects as (DATABASE_URL's user, = POSTGRES_USER = "lens_user" in
-- docker-compose.yml / install.sh / install-gcp.sh) is created by the
-- official postgres Docker image as a full superuser:
--
--   SELECT rolname, rolbypassrls, rolsuper FROM pg_roles WHERE rolname = 'lens_user';
--    rolname  | rolbypassrls | rolsuper
--   ----------+--------------+----------
--   lens_user | t            | t
--
-- Postgres superusers (and any role with BYPASSRLS) ignore RLS policies
-- unconditionally — no policy, no FORCE ROW LEVEL SECURITY, and nothing done
-- in application code can change that. Enabling the statements below today,
-- with the app still connecting as this role, would be a complete no-op:
-- zero enforcement, while looking like it's protected. Verified directly:
-- enabling RLS + a real policy on `tasks` and querying as `lens_user` with a
-- deliberately wrong app.current_org_id still returned every row; the exact
-- same policy, queried as a NOSUPERUSER NOBYPASSRLS role, correctly returned
-- zero rows with no/wrong context and the right rows with the right context.
--
-- ENABLEMENT CHECKLIST (do this before ever running this file for real):
--   1. Create a dedicated least-privilege runtime role, e.g.:
--        CREATE ROLE lens_app LOGIN PASSWORD '...' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
--        GRANT USAGE ON SCHEMA public TO lens_app;
--        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO lens_app;
--        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lens_app;
--        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO lens_app;
--   2. Keep the existing superuser role (lens_user) for `prisma migrate deploy`
--      / seed only — migrations need DDL privileges lens_app won't have.
--      Update the RUNTIME DATABASE_URL (the one the running `api` container
--      actually connects with) to lens_app; leave the migration/seed step's
--      DATABASE_URL on the superuser role.
--   3. Run this file against the database.
--   4. Set LENS_ENFORCE_DB_TENANT_ISOLATION=true for the api service.
--   5. Re-run the full app test suite plus a live two-tenant cross-org check
--      (create two orgs, confirm each only ever sees its own rows on every
--      RLS-enabled table, confirm Sovereign "scope=platform" admin views —
--      grep the codebase for `platformScope` — still work; the one found to
--      intersect these tables, admin.controller.ts's getEvidenceRecords, must
--      call tenant-context.ts's withPlatformScope() around its query).
--
-- Until all five steps are done, tenant isolation is enforced only at the
-- application layer (orgId filters on Prisma queries / parameterized raw
-- SQL — every current call site is correctly orgId-scoped as of this
-- writing, verified by code review and live DAST). This script adds a
-- second, independent database-level layer once wired up correctly.

-- Enable RLS on all tenant-scoped tables
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE schedule_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE time_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- ============================================
-- USERS TABLE POLICIES
-- ============================================

-- Policy: Users can only see users from their own organization
CREATE POLICY tenant_isolation_users ON users
    FOR SELECT
    USING (org_id = current_setting('app.current_org_id', true)::uuid);

-- Policy: Users can only update users from their own organization
CREATE POLICY tenant_isolation_users_update ON users
    FOR UPDATE
    USING (org_id = current_setting('app.current_org_id', true)::uuid);

-- Policy: Users can only delete users from their own organization
CREATE POLICY tenant_isolation_users_delete ON users
    FOR DELETE
    USING (org_id = current_setting('app.current_org_id', true)::uuid);

-- Policy: Users can only insert into their own organization
CREATE POLICY tenant_isolation_users_insert ON users
    FOR INSERT
    WITH CHECK (org_id = current_setting('app.current_org_id', true)::uuid);

-- ============================================
-- TASKS TABLE POLICIES
-- ============================================

CREATE POLICY tenant_isolation_tasks ON tasks
    FOR ALL
    USING (org_id = current_setting('app.current_org_id', true)::uuid)
    WITH CHECK (org_id = current_setting('app.current_org_id', true)::uuid);

-- ============================================
-- SCHEDULE REQUESTS TABLE POLICIES
-- ============================================

CREATE POLICY tenant_isolation_schedule_requests ON schedule_requests
    FOR ALL
    USING (org_id = current_setting('app.current_org_id', true)::uuid)
    WITH CHECK (org_id = current_setting('app.current_org_id', true)::uuid);

-- ============================================
-- TIME LOGS TABLE POLICIES
-- ============================================

-- Time logs are scoped via their associated task
CREATE POLICY tenant_isolation_time_logs ON time_logs
    FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM tasks 
            WHERE tasks.id = time_logs.task_id 
            AND tasks.org_id = current_setting('app.current_org_id', true)::uuid
        )
    );

-- ============================================
-- NOTIFICATIONS TABLE POLICIES
-- ============================================

-- Notifications are scoped via the user they belong to
CREATE POLICY tenant_isolation_notifications ON notifications
    FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM users 
            WHERE users.id = notifications.user_id 
            AND users.org_id = current_setting('app.current_org_id', true)::uuid
        )
    );

-- ============================================
-- AUDIT LOGS TABLE POLICIES
-- ============================================

-- Audit logs are scoped via the user who performed the action
CREATE POLICY tenant_isolation_audit_logs ON audit_logs
    FOR ALL
    USING (
        user_id IS NULL OR
        EXISTS (
            SELECT 1 FROM users 
            WHERE users.id = audit_logs.user_id 
            AND users.org_id = current_setting('app.current_org_id', true)::uuid
        )
    );

-- ============================================
-- BYPASS POLICY FOR SOVEREIGN ADMIN
-- ============================================

-- Create a function to check if current org is Sovereign (lens.com)
CREATE OR REPLACE FUNCTION is_sovereign_admin()
RETURNS BOOLEAN AS $$
DECLARE
    org_domain TEXT;
BEGIN
    SELECT domain INTO org_domain 
    FROM organizations 
    WHERE id = current_setting('app.current_org_id', true)::uuid;
    
    RETURN org_domain = 'lens.com';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Add bypass policies for Sovereign Admin
CREATE POLICY sovereign_bypass_users ON users
    FOR ALL
    USING (is_sovereign_admin())
    WITH CHECK (is_sovereign_admin());

CREATE POLICY sovereign_bypass_tasks ON tasks
    FOR ALL
    USING (is_sovereign_admin())
    WITH CHECK (is_sovereign_admin());

CREATE POLICY sovereign_bypass_schedule_requests ON schedule_requests
    FOR ALL
    USING (is_sovereign_admin())
    WITH CHECK (is_sovereign_admin());

-- ============================================
-- USAGE INSTRUCTIONS
-- ============================================

-- To use RLS in your application, set the org_id at the start of each transaction:
-- 
-- await prisma.$executeRaw`SET LOCAL app.current_org_id = ${orgId}`;
-- 
-- This is already implemented in the withRLS() utility function in lib/prisma.ts
