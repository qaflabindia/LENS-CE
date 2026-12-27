ALTER TABLE "tasks"
ADD COLUMN "staleAt" TIMESTAMP(3),
ADD COLUMN "staleById" TEXT,
ADD COLUMN "staleReason" TEXT;

CREATE INDEX "tasks_staleAt_idx" ON "tasks"("staleAt");
