-- Create enum for standard lifecycle.
CREATE TYPE "StandardStatus" AS ENUM ('APPROVED_PUBLISHED', 'UNDER_DEVELOPMENT');

-- Add status column with safe default for existing rows.
ALTER TABLE "Standard"
ADD COLUMN "status" "StandardStatus" NOT NULL DEFAULT 'UNDER_DEVELOPMENT';
