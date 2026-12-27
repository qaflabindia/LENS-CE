-- Add canonical platform name field to online_profile_records
-- and enforce uniqueness per-profile per-platform

ALTER TABLE "online_profile_records" ADD COLUMN "platform" TEXT NOT NULL DEFAULT '';

-- Back-fill existing rows: default platform to profileName if available
UPDATE "online_profile_records" SET "platform" = COALESCE(NULLIF("profileName", ''), 'Personal Website');

-- Now add the unique constraint
CREATE UNIQUE INDEX "online_profile_records_pioDid_platform_key" ON "online_profile_records"("pioDid", "platform");
