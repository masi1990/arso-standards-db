-- Add TariffHeading table (4-digit headings with dotted display code)
CREATE TABLE "TariffHeading" (
  "digits" VARCHAR(4) NOT NULL,
  "displayCode" VARCHAR(5) NOT NULL,
  "description" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TariffHeading_pkey" PRIMARY KEY ("digits")
);

CREATE UNIQUE INDEX "TariffHeading_displayCode_key" ON "TariffHeading"("displayCode");
CREATE INDEX "TariffHeading_displayCode_idx" ON "TariffHeading"("displayCode");

-- Add normalized headingDigits to tariff lines and FK to TariffHeading
ALTER TABLE "TariffLine" ADD COLUMN "headingDigits" VARCHAR(4);

CREATE INDEX "TariffLine_headingDigits_idx" ON "TariffLine"("headingDigits");

-- Backfill headingDigits from existing data (prefer existing TariffLine.heading, else derive from hsCode)
-- Normalization rule: take first 4 digits from the string (ignoring dots/spaces/etc.)
UPDATE "TariffLine"
SET "headingDigits" = LEFT(REGEXP_REPLACE(COALESCE("heading", "hsCode"), '\D', '', 'g'), 4)
WHERE "headingDigits" IS NULL
  AND LENGTH(LEFT(REGEXP_REPLACE(COALESCE("heading", "hsCode"), '\D', '', 'g'), 4)) = 4;

-- Seed TariffHeading rows for any headings present in TariffLine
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

-- Add FK after backfill/seed so existing rows don't violate referential integrity
ALTER TABLE "TariffLine"
ADD CONSTRAINT "TariffLine_headingDigits_fkey"
FOREIGN KEY ("headingDigits") REFERENCES "TariffHeading"("digits")
ON DELETE SET NULL ON UPDATE CASCADE;

