-- CreateEnum
CREATE TYPE "GrcMessageSide" AS ENUM ('INTERNAL', 'AUDITOR');

-- CreateTable
CREATE TABLE "grc_audit_request_messages" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "side" "GrcMessageSide" NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grc_audit_request_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "grc_audit_request_messages_orgId_requestId_createdAt_idx" ON "grc_audit_request_messages"("orgId", "requestId", "createdAt");

-- AddForeignKey
ALTER TABLE "grc_audit_request_messages" ADD CONSTRAINT "grc_audit_request_messages_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "grc_audit_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

