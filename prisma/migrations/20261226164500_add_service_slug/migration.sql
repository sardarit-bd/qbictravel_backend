-- Additive schema-only migration: add nullable unique SEO slug to Service
ALTER TABLE "Service" ADD COLUMN IF NOT EXISTS "slug" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Service_slug_key" ON "Service"("slug");
CREATE INDEX IF NOT EXISTS "Service_slug_idx" ON "Service"("slug");
