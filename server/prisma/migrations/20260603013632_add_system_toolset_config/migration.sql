-- CreateTable
CREATE TABLE "system_toolset_configs" (
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "addedByUserId" TEXT,
    "addedByRole" TEXT,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedByUserId" TEXT,
    "removedAt" TIMESTAMP(3),
    "notes" TEXT,

    CONSTRAINT "system_toolset_configs_pkey" PRIMARY KEY ("name")
);
