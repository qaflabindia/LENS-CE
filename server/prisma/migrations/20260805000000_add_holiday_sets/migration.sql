-- AlterTable
ALTER TABLE "users" ADD COLUMN "holidaySetId" TEXT;

-- AlterTable
ALTER TABLE "schedule_requests" ADD COLUMN "holidaySetId" TEXT;

-- CreateTable
CREATE TABLE "holiday_sets" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "holiday_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" TEXT NOT NULL,
    "holidaySetId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "isMandatory" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "holiday_sets_orgId_idx" ON "holiday_sets"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "holiday_sets_orgId_code_key" ON "holiday_sets"("orgId", "code");

-- CreateIndex
CREATE INDEX "holidays_holidaySetId_date_idx" ON "holidays"("holidaySetId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "holidays_holidaySetId_date_key" ON "holidays"("holidaySetId", "date");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_holidaySetId_fkey" FOREIGN KEY ("holidaySetId") REFERENCES "holiday_sets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_requests" ADD CONSTRAINT "schedule_requests_holidaySetId_fkey" FOREIGN KEY ("holidaySetId") REFERENCES "holiday_sets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_sets" ADD CONSTRAINT "holiday_sets_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_holidaySetId_fkey" FOREIGN KEY ("holidaySetId") REFERENCES "holiday_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

