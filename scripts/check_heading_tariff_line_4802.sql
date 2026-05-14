-- Diagnostic: heading 4802 (48.02) vs tariff line 4802.55.00 / variants
-- Run from backend:  npx prisma db execute --schema ../prisma/schema.prisma --file ../scripts/check_heading_tariff_line_4802.sql

-- 1) Official heading row
SELECT 'TariffHeading' AS section,
  th."digits",
  th."displayCode",
  LENGTH(COALESCE(th."description", '')) AS desc_chars,
  LEFT(th."description", 200) AS description_start
FROM "TariffHeading" th
WHERE th."digits" = '4802';

-- 2) Specific tariff line(s) matching 480255*
SELECT 'TariffLine_480255' AS section,
  tl."hsCode",
  tl."heading" AS legacy_heading_field,
  tl."headingDigits",
  LEFT(tl."description", 200) AS line_description_start,
  LENGTH(COALESCE(tl."description", '')) AS line_desc_chars,
  th."displayCode" AS joined_heading_display,
  LEFT(th."description", 200) AS joined_heading_desc_start,
  (tl."description" IS NOT DISTINCT FROM th."description") AS line_desc_equals_heading_desc,
  (LEFT(REGEXP_REPLACE(tl."hsCode", '[^0-9]', '', 'g'), 4) <> COALESCE(tl."headingDigits", '')) AS heading_digits_mismatch_hs_prefix
FROM "TariffLine" tl
LEFT JOIN "TariffHeading" th ON th."digits" = tl."headingDigits"
WHERE REGEXP_REPLACE(tl."hsCode", '[^0-9]', '', 'g') LIKE '480255%';

-- 3) Any 4802 lines where line text equals heading text (data quality)
SELECT 'Dup_heading_line_desc' AS section,
  tl."hsCode",
  tl."headingDigits"
FROM "TariffLine" tl
INNER JOIN "TariffHeading" th ON th."digits" = tl."headingDigits"
WHERE tl."headingDigits" = '4802'
  AND tl."description" IS NOT NULL
  AND th."description" IS NOT NULL
  AND tl."description" = th."description";
