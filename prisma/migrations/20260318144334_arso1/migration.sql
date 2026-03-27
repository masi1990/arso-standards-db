-- CreateEnum
CREATE TYPE "StandardCategory" AS ENUM ('Products_Goods', 'Services', 'Tests_Analysis_Sampling', 'Codes_Glossaries_Units');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('TOKEN_REQUEST', 'TOKEN_VALIDATE', 'TOKEN_REFRESH', 'TOKEN_REVOKE', 'SESSION_CREATE', 'SESSION_REVOKE', 'SEARCH', 'FILTER', 'STANDARD_VIEW', 'THC_VIEW', 'TARIFFLINE_VIEW', 'REPORT_GENERATE', 'REPORT_DOWNLOAD', 'REPORT_DELETE', 'ADMIN_LOGIN', 'ADMIN_LOGOUT', 'ADMIN_USER_CREATE', 'ADMIN_USER_UPDATE', 'ADMIN_USER_DISABLE', 'STANDARD_CREATE', 'STANDARD_UPDATE', 'STANDARD_DELETE', 'MAPPING_CREATE', 'MAPPING_UPDATE', 'MAPPING_DELETE');

-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('SUPERADMIN', 'ADMIN', 'AUDITOR', 'SUPPORT', 'READONLY');

-- CreateTable
CREATE TABLE "THC" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT,
    "tcCode" TEXT,
    "tcName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "THC_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TariffLine" (
    "hsCode" TEXT NOT NULL,
    "heading" TEXT,
    "description" TEXT,
    "baseRate" DECIMAL(10,4),
    "yearlyRates" JSONB,
    "unit" TEXT,
    "effectiveFrom" TIMESTAMPTZ(6),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TariffLine_pkey" PRIMARY KEY ("hsCode")
);

-- CreateTable
CREATE TABLE "Standard" (
    "id" TEXT NOT NULL,
    "arsNumber" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleFr" TEXT,
    "titleAr" TEXT,
    "titlePt" TEXT,
    "category" "StandardCategory" NOT NULL,
    "year" INTEGER NOT NULL,
    "thcId" TEXT NOT NULL,
    "version" TEXT,
    "supersededById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Standard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StandardHSMapping" (
    "id" TEXT NOT NULL,
    "standardId" TEXT NOT NULL,
    "hsCode" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "validFrom" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validTo" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StandardHSMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublicUser" (
    "id" TEXT NOT NULL,
    "emailHash" TEXT NOT NULL,
    "emailEncrypted" TEXT NOT NULL,
    "nameEncrypted" TEXT NOT NULL,
    "phone" TEXT,
    "consentGivenAt" TIMESTAMPTZ(6),
    "consentVersion" TEXT,
    "consentWithdrawnAt" TIMESTAMPTZ(6),
    "dataRetentionUntil" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublicUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublicSessionToken" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "lastUsedAt" TIMESTAMPTZ(6),
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "ipAddresses" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "revokedAt" TIMESTAMPTZ(6),
    "revokedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublicSessionToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminUser" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "AdminRole" NOT NULL DEFAULT 'ADMIN',
    "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false,
    "twoFactorSecretEncrypted" TEXT,
    "twoFactorRecoveryCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastLoginAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "action" "AuditAction" NOT NULL,
    "userId" TEXT,
    "adminId" TEXT,
    "sessionTokenId" TEXT,
    "details" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "timestamp" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomReport" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "userId" TEXT,
    "parameters" JSONB NOT NULL,
    "filePath" TEXT NOT NULL,
    "downloadCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateLimit" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "windowStart" TIMESTAMPTZ(6) NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "THC_code_key" ON "THC"("code");

-- CreateIndex
CREATE INDEX "THC_code_idx" ON "THC"("code");

-- CreateIndex
CREATE INDEX "THC_tcCode_idx" ON "THC"("tcCode");

-- CreateIndex
CREATE INDEX "TariffLine_heading_idx" ON "TariffLine"("heading");

-- CreateIndex
CREATE INDEX "TariffLine_isActive_idx" ON "TariffLine"("isActive");

-- CreateIndex
CREATE INDEX "TariffLine_effectiveFrom_idx" ON "TariffLine"("effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "Standard_arsNumber_key" ON "Standard"("arsNumber");

-- CreateIndex
CREATE INDEX "Standard_category_year_idx" ON "Standard"("category", "year");

-- CreateIndex
CREATE INDEX "Standard_thcId_idx" ON "Standard"("thcId");

-- CreateIndex
CREATE INDEX "Standard_supersededById_idx" ON "Standard"("supersededById");

-- CreateIndex
CREATE INDEX "StandardHSMapping_standardId_idx" ON "StandardHSMapping"("standardId");

-- CreateIndex
CREATE INDEX "StandardHSMapping_hsCode_idx" ON "StandardHSMapping"("hsCode");

-- CreateIndex
CREATE INDEX "StandardHSMapping_standardId_isPrimary_idx" ON "StandardHSMapping"("standardId", "isPrimary");

-- CreateIndex
CREATE INDEX "StandardHSMapping_validFrom_validTo_idx" ON "StandardHSMapping"("validFrom", "validTo");

-- CreateIndex
CREATE UNIQUE INDEX "StandardHSMapping_standardId_hsCode_validFrom_key" ON "StandardHSMapping"("standardId", "hsCode", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "PublicUser_emailHash_key" ON "PublicUser"("emailHash");

-- CreateIndex
CREATE INDEX "PublicUser_dataRetentionUntil_idx" ON "PublicUser"("dataRetentionUntil");

-- CreateIndex
CREATE INDEX "PublicUser_emailHash_idx" ON "PublicUser"("emailHash");

-- CreateIndex
CREATE UNIQUE INDEX "PublicSessionToken_token_key" ON "PublicSessionToken"("token");

-- CreateIndex
CREATE INDEX "PublicSessionToken_userId_idx" ON "PublicSessionToken"("userId");

-- CreateIndex
CREATE INDEX "PublicSessionToken_expiresAt_idx" ON "PublicSessionToken"("expiresAt");

-- CreateIndex
CREATE INDEX "PublicSessionToken_revokedAt_idx" ON "PublicSessionToken"("revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");

-- CreateIndex
CREATE INDEX "AuditLog_action_timestamp_idx" ON "AuditLog"("action", "timestamp");

-- CreateIndex
CREATE INDEX "AuditLog_userId_timestamp_idx" ON "AuditLog"("userId", "timestamp");

-- CreateIndex
CREATE INDEX "AuditLog_adminId_timestamp_idx" ON "AuditLog"("adminId", "timestamp");

-- CreateIndex
CREATE INDEX "AuditLog_sessionTokenId_timestamp_idx" ON "AuditLog"("sessionTokenId", "timestamp");

-- CreateIndex
CREATE INDEX "AuditLog_timestamp_idx" ON "AuditLog"("timestamp");

-- CreateIndex
CREATE INDEX "CustomReport_userId_idx" ON "CustomReport"("userId");

-- CreateIndex
CREATE INDEX "CustomReport_expiresAt_idx" ON "CustomReport"("expiresAt");

-- CreateIndex
CREATE INDEX "CustomReport_createdAt_idx" ON "CustomReport"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RateLimit_key_key" ON "RateLimit"("key");

-- CreateIndex
CREATE INDEX "RateLimit_expiresAt_idx" ON "RateLimit"("expiresAt");

-- CreateIndex
CREATE INDEX "RateLimit_windowStart_idx" ON "RateLimit"("windowStart");

-- AddForeignKey
ALTER TABLE "Standard" ADD CONSTRAINT "Standard_thcId_fkey" FOREIGN KEY ("thcId") REFERENCES "THC"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Standard" ADD CONSTRAINT "Standard_supersededById_fkey" FOREIGN KEY ("supersededById") REFERENCES "Standard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StandardHSMapping" ADD CONSTRAINT "StandardHSMapping_standardId_fkey" FOREIGN KEY ("standardId") REFERENCES "Standard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StandardHSMapping" ADD CONSTRAINT "StandardHSMapping_hsCode_fkey" FOREIGN KEY ("hsCode") REFERENCES "TariffLine"("hsCode") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicSessionToken" ADD CONSTRAINT "PublicSessionToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "PublicUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "PublicUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_sessionTokenId_fkey" FOREIGN KEY ("sessionTokenId") REFERENCES "PublicSessionToken"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomReport" ADD CONSTRAINT "CustomReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "PublicUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
