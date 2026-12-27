-- CreateTable
CREATE TABLE "lixedin_publication_outbox" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "packageId" TEXT,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "scheduledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lixedin_publication_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lixedin_publication_outbox_packageId_key" ON "lixedin_publication_outbox"("packageId");

-- CreateIndex
CREATE INDEX "lixedin_publication_outbox_status_scheduledAt_idx" ON "lixedin_publication_outbox"("status", "scheduledAt");

-- CreateIndex
CREATE INDEX "lixedin_publication_outbox_pioDid_idx" ON "lixedin_publication_outbox"("pioDid");
