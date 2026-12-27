-- AlterTable
ALTER TABLE "public_accounts" ADD COLUMN "linkedinSub" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "public_accounts_linkedinSub_key" ON "public_accounts"("linkedinSub");
