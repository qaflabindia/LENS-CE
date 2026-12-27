-- AlterTable
ALTER TABLE "professional_identity_objects" ADD COLUMN     "avatarUpdatedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "profile_avatars" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "mimeType" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "profile_avatars_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "profile_avatars_pioDid_key" ON "profile_avatars"("pioDid");

-- AddForeignKey
ALTER TABLE "profile_avatars" ADD CONSTRAINT "profile_avatars_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;
