-- Additive migration: add isFeatured flag and index to Service
ALTER TABLE "Service" ADD COLUMN IF NOT EXISTS "isFeatured" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "Service_isFeatured_idx" ON "Service"("isFeatured");
