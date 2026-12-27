-- CreateEnum
CREATE TYPE "PolicyExceptionScope" AS ENUM ('HARDENING_PROFILE', 'RUNTIME');

-- CreateEnum
CREATE TYPE "PolicyExceptionType" AS ENUM ('ALLOW_HOST', 'ALLOW_COMMAND', 'ALLOW_WRITE_PATH', 'GATEWAY_BYPASS', 'PROVIDER_OVERRIDE');

-- CreateEnum
CREATE TYPE "PolicyExceptionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED');

-- CreateTable
CREATE TABLE "policy_exception_requests" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "hardeningProfileId" TEXT,
    "runtimeRegistryId" TEXT,
    "requestedById" TEXT NOT NULL,
    "approvedById" TEXT,
    "scope" "PolicyExceptionScope" NOT NULL,
    "exceptionType" "PolicyExceptionType" NOT NULL,
    "status" "PolicyExceptionStatus" NOT NULL DEFAULT 'PENDING',
    "requestedValue" JSONB NOT NULL,
    "justification" TEXT NOT NULL,
    "reviewNotes" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "policy_exception_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "policy_exception_requests_orgId_status_idx" ON "policy_exception_requests"("orgId", "status");

-- CreateIndex
CREATE INDEX "policy_exception_requests_expiresAt_idx" ON "policy_exception_requests"("expiresAt");

-- AddForeignKey
ALTER TABLE "policy_exception_requests" ADD CONSTRAINT "policy_exception_requests_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
