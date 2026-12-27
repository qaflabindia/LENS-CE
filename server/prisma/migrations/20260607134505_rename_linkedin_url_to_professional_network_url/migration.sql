/*
  Warnings:

  - You are about to drop the column `linkedinUrl` on the `profile_contact_info` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "profile_contact_info" DROP COLUMN "linkedinUrl",
ADD COLUMN     "professionalNetworkUrl" TEXT;
