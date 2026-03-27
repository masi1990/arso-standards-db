/*
  Warnings:

  - The values [SUPERADMIN,ADMIN,AUDITOR,SUPPORT,READONLY] on the enum `AdminRole` will be removed. If these variants are still used in the database, this will fail.

*/
-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('IN_REVIEW', 'VERIFIED');

-- AlterEnum
BEGIN;
CREATE TYPE "AdminRole_new" AS ENUM ('SUPER_ADMIN', 'STANDARD_MANAGER', 'TC_MANAGER');
ALTER TABLE "public"."AdminUser" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "AdminUser" ALTER COLUMN "role" TYPE "AdminRole_new" USING ("role"::text::"AdminRole_new");
ALTER TYPE "AdminRole" RENAME TO "AdminRole_old";
ALTER TYPE "AdminRole_new" RENAME TO "AdminRole";
DROP TYPE "public"."AdminRole_old";
ALTER TABLE "AdminUser" ALTER COLUMN "role" SET DEFAULT 'TC_MANAGER';
COMMIT;

-- AlterTable
ALTER TABLE "AdminUser" ADD COLUMN     "contactPhone" TEXT,
ADD COLUMN     "firstName" TEXT,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "lastLoginIP" TEXT,
ADD COLUMN     "lastName" TEXT,
ALTER COLUMN "role" SET DEFAULT 'TC_MANAGER';

-- AlterTable
ALTER TABLE "Standard" ADD COLUMN     "isVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tcId" TEXT,
ADD COLUMN     "verifiedAt" TIMESTAMP(3),
ADD COLUMN     "verifiedById" TEXT;

-- AlterTable
ALTER TABLE "StandardHSMapping" ADD COLUMN     "isVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'IN_REVIEW',
ADD COLUMN     "verifiedAt" TIMESTAMP(3),
ADD COLUMN     "verifiedById" TEXT;

-- AlterTable
ALTER TABLE "THC" ADD COLUMN     "description" TEXT;

-- CreateTable
CREATE TABLE "TechnicalCommittee" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "thcId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TechnicalCommittee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TariffChangeLog" (
    "id" TEXT NOT NULL,
    "hsCode" TEXT NOT NULL,
    "changeType" TEXT NOT NULL,
    "oldData" JSONB,
    "newData" JSONB,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "notifiedManagers" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TariffChangeLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StandardMappingVerification" (
    "id" TEXT NOT NULL,
    "mappingId" TEXT NOT NULL,
    "verifierId" TEXT NOT NULL,
    "status" "VerificationStatus" NOT NULL DEFAULT 'IN_REVIEW',
    "comments" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "verificationNotes" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StandardMappingVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "THCManager" (
    "id" TEXT NOT NULL,
    "adminUserId" TEXT NOT NULL,
    "thcId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assignedBy" TEXT,
    "isLead" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "THCManager_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationComment" (
    "id" TEXT NOT NULL,
    "verificationId" TEXT NOT NULL,
    "commenterId" TEXT NOT NULL,
    "comment" TEXT NOT NULL,
    "attachments" JSONB,
    "parentId" TEXT,
    "isResolved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VerificationComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MappingChangeRequest" (
    "id" TEXT NOT NULL,
    "mappingId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "currentHsCode" TEXT NOT NULL,
    "proposedHsCode" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "justification" TEXT NOT NULL,
    "supportingDocs" JSONB,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewComments" TEXT,
    "implementedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MappingChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TechnicalCommittee_code_key" ON "TechnicalCommittee"("code");

-- CreateIndex
CREATE INDEX "TechnicalCommittee_thcId_idx" ON "TechnicalCommittee"("thcId");

-- CreateIndex
CREATE INDEX "TechnicalCommittee_code_idx" ON "TechnicalCommittee"("code");

-- CreateIndex
CREATE INDEX "TariffChangeLog_hsCode_idx" ON "TariffChangeLog"("hsCode");

-- CreateIndex
CREATE INDEX "TariffChangeLog_effectiveFrom_idx" ON "TariffChangeLog"("effectiveFrom");

-- CreateIndex
CREATE INDEX "StandardMappingVerification_verifierId_idx" ON "StandardMappingVerification"("verifierId");

-- CreateIndex
CREATE INDEX "StandardMappingVerification_status_idx" ON "StandardMappingVerification"("status");

-- CreateIndex
CREATE UNIQUE INDEX "StandardMappingVerification_mappingId_key" ON "StandardMappingVerification"("mappingId");

-- CreateIndex
CREATE INDEX "THCManager_adminUserId_idx" ON "THCManager"("adminUserId");

-- CreateIndex
CREATE INDEX "THCManager_thcId_idx" ON "THCManager"("thcId");

-- CreateIndex
CREATE UNIQUE INDEX "THCManager_adminUserId_thcId_key" ON "THCManager"("adminUserId", "thcId");

-- CreateIndex
CREATE INDEX "VerificationComment_verificationId_idx" ON "VerificationComment"("verificationId");

-- CreateIndex
CREATE INDEX "VerificationComment_commenterId_idx" ON "VerificationComment"("commenterId");

-- CreateIndex
CREATE INDEX "MappingChangeRequest_mappingId_idx" ON "MappingChangeRequest"("mappingId");

-- CreateIndex
CREATE INDEX "MappingChangeRequest_requestedById_idx" ON "MappingChangeRequest"("requestedById");

-- CreateIndex
CREATE INDEX "MappingChangeRequest_status_idx" ON "MappingChangeRequest"("status");

-- CreateIndex
CREATE INDEX "Standard_verifiedById_idx" ON "Standard"("verifiedById");

-- AddForeignKey
ALTER TABLE "TechnicalCommittee" ADD CONSTRAINT "TechnicalCommittee_thcId_fkey" FOREIGN KEY ("thcId") REFERENCES "THC"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TariffChangeLog" ADD CONSTRAINT "TariffChangeLog_hsCode_fkey" FOREIGN KEY ("hsCode") REFERENCES "TariffLine"("hsCode") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Standard" ADD CONSTRAINT "Standard_tcId_fkey" FOREIGN KEY ("tcId") REFERENCES "TechnicalCommittee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Standard" ADD CONSTRAINT "Standard_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StandardHSMapping" ADD CONSTRAINT "StandardHSMapping_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StandardMappingVerification" ADD CONSTRAINT "StandardMappingVerification_mappingId_fkey" FOREIGN KEY ("mappingId") REFERENCES "StandardHSMapping"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StandardMappingVerification" ADD CONSTRAINT "StandardMappingVerification_verifierId_fkey" FOREIGN KEY ("verifierId") REFERENCES "AdminUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "THCManager" ADD CONSTRAINT "THCManager_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "THCManager" ADD CONSTRAINT "THCManager_thcId_fkey" FOREIGN KEY ("thcId") REFERENCES "THC"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationComment" ADD CONSTRAINT "VerificationComment_verificationId_fkey" FOREIGN KEY ("verificationId") REFERENCES "StandardMappingVerification"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationComment" ADD CONSTRAINT "VerificationComment_commenterId_fkey" FOREIGN KEY ("commenterId") REFERENCES "AdminUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationComment" ADD CONSTRAINT "VerificationComment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "VerificationComment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MappingChangeRequest" ADD CONSTRAINT "MappingChangeRequest_mappingId_fkey" FOREIGN KEY ("mappingId") REFERENCES "StandardHSMapping"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MappingChangeRequest" ADD CONSTRAINT "MappingChangeRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "AdminUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MappingChangeRequest" ADD CONSTRAINT "MappingChangeRequest_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
