-- Additive migration:
-- 1. Add nullable netPrice column to ServicePricing for Standard per-person operator net cost.
-- 2. Create Operator table for Admin Operator Management.
-- Existing ServicePricing, Service, and Booking records remain completely valid and untouched.

ALTER TABLE "ServicePricing"
ADD COLUMN IF NOT EXISTS "netPrice" DECIMAL(10, 2);

CREATE TABLE IF NOT EXISTS "Operator" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "contactEmail" TEXT,
  "contactPhone" TEXT,
  "notes" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "Operator_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Operator_name_key" ON "Operator"("name");
CREATE INDEX IF NOT EXISTS "Operator_isActive_idx" ON "Operator"("isActive");
CREATE INDEX IF NOT EXISTS "Operator_name_idx" ON "Operator"("name");
