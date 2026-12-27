/*
  Warnings:

  - You are about to drop the column `address` on the `profile_contact_info` table. All the data in the column will be lost.

*/
-- CreateEnum
CREATE TYPE "EducationCourseType" AS ENUM ('FULL_TIME', 'PART_TIME', 'DISTANCE', 'CORRESPONDENCE');

-- CreateEnum
CREATE TYPE "EducationLevel" AS ENUM ('DOCTORATE', 'MASTERS', 'GRADUATION', 'DIPLOMA', 'CLASS_XII', 'CLASS_X', 'OTHER');

-- CreateEnum
CREATE TYPE "ProjectLocationType" AS ENUM ('ONSITE', 'OFFSITE', 'HYBRID', 'OTHER');

-- CreateEnum
CREATE TYPE "ProjectEngagementType" AS ENUM ('FULL_TIME', 'PART_TIME', 'OTHER');

-- CreateEnum
CREATE TYPE "PatentStatus" AS ENUM ('FILED', 'PUBLISHED', 'GRANTED', 'ABANDONED', 'OTHER');

-- CreateEnum
CREATE TYPE "DesiredJobType" AS ENUM ('PERMANENT', 'TEMPORARY', 'CONTRACT', 'FREELANCE', 'INTERNSHIP', 'OTHER');

-- CreateEnum
CREATE TYPE "PreferredShift" AS ENUM ('DAY', 'NIGHT', 'FLEXIBLE', 'ANY');

-- CreateEnum
CREATE TYPE "GenderType" AS ENUM ('MALE', 'FEMALE', 'NON_BINARY', 'PREFER_NOT_TO_SAY', 'OTHER');

-- CreateEnum
CREATE TYPE "MaritalStatus" AS ENUM ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'PREFER_NOT_TO_SAY');

-- CreateEnum
CREATE TYPE "ITSkillProficiency" AS ENUM ('BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'EXPERT');

-- AlterTable
ALTER TABLE "education_records" ADD COLUMN     "courseType" "EducationCourseType",
ADD COLUMN     "educationLevel" "EducationLevel",
ADD COLUMN     "isPrimaryMaster" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "employment_records" ADD COLUMN     "noticePeriod" TEXT;

-- AlterTable
ALTER TABLE "language_records" ADD COLUMN     "canRead" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "canSpeak" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "canWrite" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "professional_identity_objects" ADD COLUMN     "currentSalaryAmount" DECIMAL(12,2),
ADD COLUMN     "currentSalaryCurrency" TEXT DEFAULT 'INR',
ADD COLUMN     "expectedSalaryAmount" DECIMAL(12,2),
ADD COLUMN     "expectedSalaryCurrency" TEXT DEFAULT 'INR',
ADD COLUMN     "noticePeriod" TEXT,
ADD COLUMN     "noticePeriodDays" INTEGER,
ADD COLUMN     "resumeHeadline" TEXT,
ADD COLUMN     "totalExperienceMonths" INTEGER,
ADD COLUMN     "totalExperienceYears" INTEGER;

-- AlterTable
ALTER TABLE "profile_contact_info" DROP COLUMN "address",
ADD COLUMN     "addressCity" TEXT,
ADD COLUMN     "addressCountry" TEXT,
ADD COLUMN     "addressLine" TEXT,
ADD COLUMN     "addressPostal" TEXT,
ADD COLUMN     "addressState" TEXT,
ADD COLUMN     "emailVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "linkedinUrl" TEXT,
ADD COLUMN     "phoneVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "portfolioUrl" TEXT;

-- AlterTable
ALTER TABLE "project_records" ADD COLUMN     "clientName" TEXT,
ADD COLUMN     "engagementType" "ProjectEngagementType",
ADD COLUMN     "projectLocationType" "ProjectLocationType";

-- CreateTable
CREATE TABLE "resume_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "fileSizeKb" INTEGER,
    "mimeType" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "resume_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "it_skill_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "skillName" TEXT NOT NULL,
    "version" TEXT,
    "lastUsedYear" INTEGER,
    "experienceYears" INTEGER DEFAULT 0,
    "experienceMonths" INTEGER DEFAULT 0,
    "proficiency" "ITSkillProficiency" NOT NULL DEFAULT 'INTERMEDIATE',
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "it_skill_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "online_profile_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "profileName" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "online_profile_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_sample_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "description" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_sample_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "presentation_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "presentedAt" TEXT,
    "presentationUrl" TEXT,
    "description" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "presentation_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patent_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "patentNumber" TEXT,
    "status" "PatentStatus" NOT NULL DEFAULT 'FILED',
    "filedDate" TIMESTAMP(3),
    "grantedDate" TIMESTAMP(3),
    "description" TEXT,
    "inventors" TEXT[],
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "patent_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "career_profile_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "currentIndustry" TEXT,
    "department" TEXT,
    "roleCategory" TEXT,
    "jobRole" TEXT,
    "desiredJobType" "DesiredJobType",
    "desiredEmploymentType" "EmploymentType",
    "preferredShift" "PreferredShift",
    "preferredWorkLocations" TEXT[],
    "expectedSalaryCurrency" TEXT DEFAULT 'INR',
    "expectedSalaryAmount" DECIMAL(12,2),
    "expectedSalaryNegotiable" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "career_profile_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "personal_detail_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "gender" "GenderType",
    "maritalStatus" "MaritalStatus",
    "dateOfBirth" TIMESTAMP(3),
    "category" TEXT,
    "nationality" TEXT,
    "homeCity" TEXT,
    "homeState" TEXT,
    "homeCountry" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "personal_detail_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_permit_records" (
    "id" TEXT NOT NULL,
    "personalDetailId" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "permitStatus" TEXT NOT NULL,
    "validFrom" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_permit_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diversity_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "disabilityStatus" TEXT,
    "militaryExperience" TEXT,
    "careerBreak" TEXT,
    "veteranStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "diversity_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "resume_records_pioDid_isActive_idx" ON "resume_records"("pioDid", "isActive");

-- CreateIndex
CREATE INDEX "resume_records_orgId_idx" ON "resume_records"("orgId");

-- CreateIndex
CREATE INDEX "it_skill_records_pioDid_idx" ON "it_skill_records"("pioDid");

-- CreateIndex
CREATE INDEX "it_skill_records_orgId_idx" ON "it_skill_records"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "it_skill_records_pioDid_skillName_key" ON "it_skill_records"("pioDid", "skillName");

-- CreateIndex
CREATE INDEX "online_profile_records_pioDid_idx" ON "online_profile_records"("pioDid");

-- CreateIndex
CREATE INDEX "online_profile_records_orgId_idx" ON "online_profile_records"("orgId");

-- CreateIndex
CREATE INDEX "work_sample_records_pioDid_idx" ON "work_sample_records"("pioDid");

-- CreateIndex
CREATE INDEX "work_sample_records_orgId_idx" ON "work_sample_records"("orgId");

-- CreateIndex
CREATE INDEX "presentation_records_pioDid_idx" ON "presentation_records"("pioDid");

-- CreateIndex
CREATE INDEX "presentation_records_orgId_idx" ON "presentation_records"("orgId");

-- CreateIndex
CREATE INDEX "patent_records_pioDid_idx" ON "patent_records"("pioDid");

-- CreateIndex
CREATE INDEX "patent_records_orgId_idx" ON "patent_records"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "career_profile_records_pioDid_key" ON "career_profile_records"("pioDid");

-- CreateIndex
CREATE INDEX "career_profile_records_orgId_idx" ON "career_profile_records"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "personal_detail_records_pioDid_key" ON "personal_detail_records"("pioDid");

-- CreateIndex
CREATE INDEX "personal_detail_records_orgId_idx" ON "personal_detail_records"("orgId");

-- CreateIndex
CREATE INDEX "work_permit_records_personalDetailId_idx" ON "work_permit_records"("personalDetailId");

-- CreateIndex
CREATE UNIQUE INDEX "diversity_records_pioDid_key" ON "diversity_records"("pioDid");

-- CreateIndex
CREATE INDEX "diversity_records_orgId_idx" ON "diversity_records"("orgId");

-- AddForeignKey
ALTER TABLE "resume_records" ADD CONSTRAINT "resume_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resume_records" ADD CONSTRAINT "resume_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "it_skill_records" ADD CONSTRAINT "it_skill_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "it_skill_records" ADD CONSTRAINT "it_skill_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_profile_records" ADD CONSTRAINT "online_profile_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_profile_records" ADD CONSTRAINT "online_profile_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_sample_records" ADD CONSTRAINT "work_sample_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_sample_records" ADD CONSTRAINT "work_sample_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presentation_records" ADD CONSTRAINT "presentation_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presentation_records" ADD CONSTRAINT "presentation_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patent_records" ADD CONSTRAINT "patent_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patent_records" ADD CONSTRAINT "patent_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "career_profile_records" ADD CONSTRAINT "career_profile_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "career_profile_records" ADD CONSTRAINT "career_profile_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "personal_detail_records" ADD CONSTRAINT "personal_detail_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "personal_detail_records" ADD CONSTRAINT "personal_detail_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_permit_records" ADD CONSTRAINT "work_permit_records_personalDetailId_fkey" FOREIGN KEY ("personalDetailId") REFERENCES "personal_detail_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diversity_records" ADD CONSTRAINT "diversity_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diversity_records" ADD CONSTRAINT "diversity_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
