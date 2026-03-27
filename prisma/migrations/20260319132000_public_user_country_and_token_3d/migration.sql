-- Enforce a 3-day validity window for existing session tokens
UPDATE "PublicSessionToken"
SET "expiresAt" = LEAST("expiresAt", "createdAt" + INTERVAL '3 days')
WHERE "expiresAt" IS NOT NULL;
