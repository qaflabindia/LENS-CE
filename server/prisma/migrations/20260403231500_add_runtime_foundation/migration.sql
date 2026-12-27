-- CreateEnum
CREATE TYPE "RuntimeType" AS ENUM ('OPENCLAW');

-- CreateEnum
CREATE TYPE "RuntimeHealthStatus" AS ENUM ('UNKNOWN', 'HEALTHY', 'DEGRADED', 'UNREACHABLE');

-- CreateEnum
CREATE TYPE "RuntimeGatewayAuthMode" AS ENUM ('TOKEN', 'NONE');

-- CreateEnum
CREATE TYPE "RuntimeProviderKind" AS ENUM ('OPENAI', 'ANTHROPIC', 'GEMINI', 'NVIDIA', 'COMPATIBLE_OPENAI', 'COMPATIBLE_ANTHROPIC');

-- CreateTable
CREATE TABLE "runtime_gateway_configs" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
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

    CONSTRAINT "runtime_gateway_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_profiles" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "providerKind" "RuntimeProviderKind" NOT NULL,
    "model" TEXT NOT NULL,
    "baseUrl" TEXT,
    "authReference" TEXT,
    "healthStatus" "RuntimeHealthStatus" NOT NULL DEFAULT 'UNKNOWN',
    "lastValidatedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "capabilities" JSONB,
    "settings" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "provider_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "runtime_registries" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "runtimeType" "RuntimeType" NOT NULL DEFAULT 'OPENCLAW',
    "baseUrl" TEXT NOT NULL,
    "healthStatus" "RuntimeHealthStatus" NOT NULL DEFAULT 'UNKNOWN',
    "runtimeVersion" TEXT,
    "gatewayConfigId" TEXT,
    "providerProfileId" TEXT,
    "capabilities" JSONB,
    "metadata" JSONB,
    "lastHealthCheckAt" TIMESTAMP(3),
    "lastError" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "runtime_registries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "runtime_gateway_configs_orgId_isActive_idx" ON "runtime_gateway_configs"("orgId", "isActive");

-- CreateIndex
CREATE INDEX "provider_profiles_orgId_providerKind_isActive_idx" ON "provider_profiles"("orgId", "providerKind", "isActive");

-- CreateIndex
CREATE INDEX "runtime_registries_orgId_isActive_idx" ON "runtime_registries"("orgId", "isActive");

-- CreateIndex
CREATE INDEX "runtime_registries_healthStatus_idx" ON "runtime_registries"("healthStatus");

-- AddForeignKey
ALTER TABLE "runtime_gateway_configs" ADD CONSTRAINT "runtime_gateway_configs_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_profiles" ADD CONSTRAINT "provider_profiles_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "runtime_registries" ADD CONSTRAINT "runtime_registries_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "runtime_registries" ADD CONSTRAINT "runtime_registries_gatewayConfigId_fkey" FOREIGN KEY ("gatewayConfigId") REFERENCES "runtime_gateway_configs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "runtime_registries" ADD CONSTRAINT "runtime_registries_providerProfileId_fkey" FOREIGN KEY ("providerProfileId") REFERENCES "provider_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
