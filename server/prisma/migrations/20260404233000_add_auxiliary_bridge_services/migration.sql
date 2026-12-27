-- CreateEnum
CREATE TYPE "RuntimeBridgeType" AS ENUM ('EGRESS_PROXY', 'MCP_RELAY', 'EVENT_STREAM', 'CUSTOM');

-- CreateTable
CREATE TABLE "auxiliary_bridge_services" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "bridgeType" "RuntimeBridgeType" NOT NULL,
    "endpoint" TEXT NOT NULL,
    "authMode" "RuntimeGatewayAuthMode" NOT NULL DEFAULT 'TOKEN',
    "tokenReference" TEXT,
    "healthStatus" "RuntimeHealthStatus" NOT NULL DEFAULT 'UNKNOWN',
    "lastValidatedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "metadata" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auxiliary_bridge_services_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "auxiliary_bridge_services_orgId_isActive_idx" ON "auxiliary_bridge_services"("orgId", "isActive");

-- CreateIndex
CREATE INDEX "auxiliary_bridge_services_bridgeType_healthStatus_idx" ON "auxiliary_bridge_services"("bridgeType", "healthStatus");

-- AddForeignKey
ALTER TABLE "auxiliary_bridge_services" ADD CONSTRAINT "auxiliary_bridge_services_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
