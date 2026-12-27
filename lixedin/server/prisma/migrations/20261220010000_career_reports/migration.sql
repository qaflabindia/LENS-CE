CREATE TABLE "career_reports" (
  "profileId" TEXT NOT NULL REFERENCES "public_profiles"("id") ON DELETE CASCADE,
  "digest" TEXT NOT NULL,
  "stage" INTEGER NOT NULL,
  "text" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("profileId","digest","stage")
);
