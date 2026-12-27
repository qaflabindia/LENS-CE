-- TeamMember tenure: soft-end membership (transactional history — never deleted).
ALTER TABLE "team_members" ADD COLUMN "leftAt" TIMESTAMP(3);
ALTER TABLE "team_members" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

-- Replace the strict unique with a partial unique: one ACTIVE tenure per (team, user),
-- while allowing historical (left) tenures to coexist for the same pair.
DROP INDEX IF EXISTS "team_members_teamId_userId_key";
CREATE INDEX IF NOT EXISTS "team_members_teamId_userId_idx" ON "team_members" ("teamId", "userId");
CREATE UNIQUE INDEX "team_members_active_tenure_key" ON "team_members" ("teamId", "userId") WHERE "leftAt" IS NULL;
