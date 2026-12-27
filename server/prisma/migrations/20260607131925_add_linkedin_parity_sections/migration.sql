-- CreateEnum
CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'SELF_EMPLOYED', 'FREELANCE', 'CONTRACT', 'INTERNSHIP', 'APPRENTICESHIP', 'SEASONAL');

-- CreateEnum
CREATE TYPE "WorkLocationType" AS ENUM ('ON_SITE', 'HYBRID', 'REMOTE');

-- CreateEnum
CREATE TYPE "LanguageProficiency" AS ENUM ('ELEMENTARY', 'LIMITED_WORKING', 'PROFESSIONAL_WORKING', 'FULL_PROFESSIONAL', 'NATIVE_OR_BILINGUAL');

-- AlterTable
ALTER TABLE "employment_records" ADD COLUMN     "description" TEXT,
ADD COLUMN     "displayOrder" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "employmentType" "EmploymentType" NOT NULL DEFAULT 'FULL_TIME',
ADD COLUMN     "location" TEXT,
ADD COLUMN     "locationType" "WorkLocationType" NOT NULL DEFAULT 'ON_SITE',
ADD COLUMN     "mediaUrls" TEXT[],
ADD COLUMN     "skillsUsed" TEXT[];

-- AlterTable
ALTER TABLE "professional_identity_objects" ADD COLUMN     "followerCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "locationCity" TEXT,
ADD COLUMN     "locationCountry" TEXT,
ADD COLUMN     "locationRegion" TEXT,
ADD COLUMN     "openToHiring" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "openToServices" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "openToWork" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pronouns" TEXT,
ADD COLUMN     "websiteUrl" TEXT;

-- CreateTable
CREATE TABLE "profile_contact_info" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "websiteUrl" TEXT,
    "address" TEXT,
    "twitterUrl" TEXT,
    "githubUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "profile_contact_info_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "education_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "schoolName" TEXT NOT NULL,
    "schoolLogoUrl" TEXT,
    "degree" TEXT,
    "fieldOfStudy" TEXT,
    "startYear" INTEGER,
    "endYear" INTEGER,
    "activities" TEXT,
    "description" TEXT,
    "grade" TEXT,
    "skills" TEXT[],
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "education_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certification_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "issuingOrganisation" TEXT NOT NULL,
    "issueDate" TIMESTAMP(3),
    "expiryDate" TIMESTAMP(3),
    "doesNotExpire" BOOLEAN NOT NULL DEFAULT false,
    "credentialId" TEXT,
    "credentialUrl" TEXT,
    "credentialVcId" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "certification_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "associatedOrgName" TEXT,
    "associatedOrgId" TEXT,
    "description" TEXT,
    "projectUrl" TEXT,
    "skills" TEXT[],
    "mediaUrls" TEXT[],
    "contributors" TEXT[],
    "gastiTaskIds" TEXT[],
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publication_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "publisher" TEXT NOT NULL,
    "publicationDate" TIMESTAMP(3),
    "publicationUrl" TEXT,
    "description" TEXT,
    "coAuthors" TEXT[],
    "gastiAnchorTxId" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "publication_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "language_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "proficiency" "LanguageProficiency" NOT NULL DEFAULT 'PROFESSIONAL_WORKING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "language_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "volunteer_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "organisation" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "cause" TEXT,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "volunteer_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "honor_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "issuedBy" TEXT,
    "associatedWith" TEXT,
    "issueDate" TIMESTAMP(3),
    "description" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "honor_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "number" TEXT,
    "associatedWith" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "course_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "test_score_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "testName" TEXT NOT NULL,
    "score" TEXT NOT NULL,
    "testDate" TIMESTAMP(3),
    "description" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "test_score_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_memberships" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" TEXT,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organization_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "description" TEXT,
    "linkedPersonaId" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recommendation_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "recommenderName" TEXT NOT NULL,
    "recommenderTitle" TEXT NOT NULL,
    "recommenderProfileUrl" TEXT,
    "recommenderDid" TEXT,
    "recommenderPhotoUrl" TEXT,
    "relationshipDescription" TEXT,
    "recommendationDate" TIMESTAMP(3),
    "recommendationText" TEXT NOT NULL,
    "vcId" TEXT,
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recommendation_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "profile_contact_info_pioDid_key" ON "profile_contact_info"("pioDid");

-- CreateIndex
CREATE INDEX "education_records_pioDid_idx" ON "education_records"("pioDid");

-- CreateIndex
CREATE INDEX "education_records_orgId_idx" ON "education_records"("orgId");

-- CreateIndex
CREATE INDEX "certification_records_pioDid_idx" ON "certification_records"("pioDid");

-- CreateIndex
CREATE INDEX "certification_records_orgId_idx" ON "certification_records"("orgId");

-- CreateIndex
CREATE INDEX "project_records_pioDid_idx" ON "project_records"("pioDid");

-- CreateIndex
CREATE INDEX "project_records_orgId_idx" ON "project_records"("orgId");

-- CreateIndex
CREATE INDEX "publication_records_pioDid_idx" ON "publication_records"("pioDid");

-- CreateIndex
CREATE INDEX "publication_records_orgId_idx" ON "publication_records"("orgId");

-- CreateIndex
CREATE INDEX "language_records_pioDid_idx" ON "language_records"("pioDid");

-- CreateIndex
CREATE UNIQUE INDEX "language_records_pioDid_language_key" ON "language_records"("pioDid", "language");

-- CreateIndex
CREATE INDEX "volunteer_records_pioDid_idx" ON "volunteer_records"("pioDid");

-- CreateIndex
CREATE INDEX "honor_records_pioDid_idx" ON "honor_records"("pioDid");

-- CreateIndex
CREATE INDEX "course_records_pioDid_idx" ON "course_records"("pioDid");

-- CreateIndex
CREATE INDEX "test_score_records_pioDid_idx" ON "test_score_records"("pioDid");

-- CreateIndex
CREATE INDEX "organization_memberships_pioDid_idx" ON "organization_memberships"("pioDid");

-- CreateIndex
CREATE INDEX "service_records_pioDid_idx" ON "service_records"("pioDid");

-- CreateIndex
CREATE INDEX "recommendation_records_pioDid_isVisible_idx" ON "recommendation_records"("pioDid", "isVisible");

-- CreateIndex
CREATE INDEX "recommendation_records_orgId_idx" ON "recommendation_records"("orgId");

-- AddForeignKey
ALTER TABLE "profile_contact_info" ADD CONSTRAINT "profile_contact_info_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "education_records" ADD CONSTRAINT "education_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "education_records" ADD CONSTRAINT "education_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certification_records" ADD CONSTRAINT "certification_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certification_records" ADD CONSTRAINT "certification_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_records" ADD CONSTRAINT "project_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_records" ADD CONSTRAINT "project_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publication_records" ADD CONSTRAINT "publication_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publication_records" ADD CONSTRAINT "publication_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "language_records" ADD CONSTRAINT "language_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "language_records" ADD CONSTRAINT "language_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "volunteer_records" ADD CONSTRAINT "volunteer_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "volunteer_records" ADD CONSTRAINT "volunteer_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "honor_records" ADD CONSTRAINT "honor_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "honor_records" ADD CONSTRAINT "honor_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_records" ADD CONSTRAINT "course_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_records" ADD CONSTRAINT "course_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_score_records" ADD CONSTRAINT "test_score_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_score_records" ADD CONSTRAINT "test_score_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_records" ADD CONSTRAINT "service_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_records" ADD CONSTRAINT "service_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recommendation_records" ADD CONSTRAINT "recommendation_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recommendation_records" ADD CONSTRAINT "recommendation_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
