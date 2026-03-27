-- Repair sequence for tariff heading migration when FK is added before backfill.
-- Safe to run multiple times.

CREATE TABLE IF NOT EXISTS "TariffHeading" (
  "digits" VARCHAR(4) NOT NULL,
  "displayCode" VARCHAR(5) NOT NULL,
  "description" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TariffHeading_pkey" PRIMARY KEY ("digits")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TariffHeading_displayCode_key" ON "TariffHeading"("displayCode");
CREATE INDEX IF NOT EXISTS "TariffHeading_displayCode_idx" ON "TariffHeading"("displayCode");

ALTER TABLE "TariffLine"
ADD COLUMN IF NOT EXISTS "headingDigits" VARCHAR(4);

CREATE INDEX IF NOT EXISTS "TariffLine_headingDigits_idx" ON "TariffLine"("headingDigits");

ALTER TABLE "TariffLine"
DROP CONSTRAINT IF EXISTS "TariffLine_headingDigits_fkey";

UPDATE "TariffLine"
SET "headingDigits" = LEFT(REGEXP_REPLACE(COALESCE("heading", "hsCode"), '\D', '', 'g'), 4)
WHERE "headingDigits" IS NULL
  AND LENGTH(LEFT(REGEXP_REPLACE(COALESCE("heading", "hsCode"), '\D', '', 'g'), 4)) = 4;

INSERT INTO "TariffHeading" ("digits", "displayCode", "description", "createdAt", "updatedAt")
SELECT
  hd AS "digits",
  SUBSTRING(hd FROM 1 FOR 2) || '.' || SUBSTRING(hd FROM 3 FOR 2) AS "displayCode",
  NULL AS "description",
  CURRENT_TIMESTAMP AS "createdAt",
  CURRENT_TIMESTAMP AS "updatedAt"
FROM (
  SELECT DISTINCT "headingDigits" AS hd
  FROM "TariffLine"
  WHERE "headingDigits" IS NOT NULL
) x
ON CONFLICT ("digits") DO NOTHING;

ALTER TABLE "TariffLine"
ADD CONSTRAINT "TariffLine_headingDigits_fkey"
FOREIGN KEY ("headingDigits") REFERENCES "TariffHeading"("digits")
ON DELETE SET NULL ON UPDATE CASCADE;
