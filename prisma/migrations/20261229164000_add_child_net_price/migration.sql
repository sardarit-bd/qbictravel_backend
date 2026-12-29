-- Additive migration:
-- 1. Add nullable netPriceChild column to ServicePricing for Standard per-person child operator net cost.
-- 2. Add nullable netPriceChild column to ServicePackage for Package child operator net cost.
-- Existing ServicePricing, ServicePackage, Service, and Booking records remain completely valid and untouched.

ALTER TABLE "ServicePricing"
ADD COLUMN IF NOT EXISTS "netPriceChild" DECIMAL(10, 2);

ALTER TABLE "ServicePackage"
ADD COLUMN IF NOT EXISTS "netPriceChild" DECIMAL(10, 2);
