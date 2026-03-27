-- CreateTable
CREATE TABLE "TCManager" (
    "id" TEXT NOT NULL,
    "adminUserId" TEXT NOT NULL,
    "tcId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assignedBy" TEXT,
    "isLead" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "TCManager_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TCManager_adminUserId_idx" ON "TCManager"("adminUserId");

-- CreateIndex
CREATE INDEX "TCManager_tcId_idx" ON "TCManager"("tcId");

-- CreateIndex
CREATE UNIQUE INDEX "TCManager_adminUserId_tcId_key" ON "TCManager"("adminUserId", "tcId");

-- AddForeignKey
ALTER TABLE "TCManager" ADD CONSTRAINT "TCManager_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TCManager" ADD CONSTRAINT "TCManager_tcId_fkey" FOREIGN KEY ("tcId") REFERENCES "TechnicalCommittee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
