-- Add explicit assignee-queue pickup boundary fields.
ALTER TABLE "tasks"
ADD COLUMN "pickedUpAt" TIMESTAMP(3),
ADD COLUMN "pickedUpById" TEXT;

CREATE INDEX "tasks_pickedUpById_idx" ON "tasks"("pickedUpById");

ALTER TABLE "tasks"
ADD CONSTRAINT "tasks_pickedUpById_fkey"
FOREIGN KEY ("pickedUpById") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
