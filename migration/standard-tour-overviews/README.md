# VPS Production Migration Package — 133 Standard Tour Package Overviews

This package migrates **only the `description` (Overview)** of the **133** freshly rewritten Standard Tour Packages from LOCAL PostgreSQL (`127.0.0.1:5432/tour_db`) to the Production VPS PostgreSQL database using the backend's existing revision & publishing workflow (`getOrCreateActiveRevision` → `saveDraftRevision` → `publishDraftRevision`).

- **Zero schema changes**
- **Zero modifications** to Itineraries, Pickup Zones, Pricing, Images, Metadata, or other package types
- **Idempotent** (records already matching byte-for-byte are skipped)

---

## 1. Transfer Package from Local Machine to VPS

Create the destination directory on the VPS and copy all 5 files via `scp`:

```bash
ssh <VPS_USER>@<VPS_HOST> "mkdir -p /var/www/qbictravel_backend/migration/standard-tour-overviews"

scp -r /home/owakeel/Workspace/Owakeel/carlsimpson/qbictravel_backend-main/migration/standard-tour-overviews/* \
  <VPS_USER>@<VPS_HOST>:/var/www/qbictravel_backend/migration/standard-tour-overviews/
```

---

## 2. Mandatory Pre-Migration Production Database Backup (Run on VPS)

SSH into the VPS and create a verified `pg_dump` backup using the production `DATABASE_URL` in `/var/www/qbictravel_backend/.env`:

```bash
cd /var/www/qbictravel_backend
mkdir -p backups
set -a && source .env && set +a
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl \
  --file="/var/www/qbictravel_backend/backups/prod_pre_133_overviews_$(date +%Y%m%d_%H%M%S).dump"
ls -lh /var/www/qbictravel_backend/backups/prod_pre_133_overviews_*.dump
```

> **Do not proceed** unless the `.dump` file exists and has a non-zero file size.

---

## 3. Execution Order (Run on VPS)

### Step A — Verify Checksums
```bash
cd /var/www/qbictravel_backend/migration/standard-tour-overviews
sha256sum standard-tour-overviews-133.json migrate-overviews.mjs verify-migration.mjs
cat migration-manifest.json
```

### Step B — Dry-Run (Read-Only Check)
```bash
cd /var/www/qbictravel_backend
node migration/standard-tour-overviews/migrate-overviews.mjs
```
Confirm `matched: 133`, `missing: 0`, and `failed: 0`.

### Step C — Apply Migration
```bash
cd /var/www/qbictravel_backend
node migration/standard-tour-overviews/migrate-overviews.mjs --apply
```

### Step D — Post-Migration Verification
```bash
cd /var/www/qbictravel_backend
node migration/standard-tour-overviews/verify-migration.mjs
```
Expected output: `ALL 133 STANDARD TOUR PACKAGE OVERVIEWS VERIFIED SUCCESSFULLY.`

---

## 4. Important Pre-Flight Notes

1. **Compiled Backend Required:** `migrate-overviews.mjs` and `verify-migration.mjs` import from `../../dist/src/...`. Ensure `npm run build` has already been run in `/var/www/qbictravel_backend`.
2. **Pre-Existing 133 Services Required:** This script updates `description` on existing Standard Tour Package records (matching by `serviceId` → `metadata.wordpressSource.postId` → `name + tourCode`). If the 133 Standard Tour Packages have not yet been imported onto the VPS database, the dry-run will report `missing: 133` and you must import the base 133 tours first.
3. **Rollback:** If needed, restore the pre-migration `.dump` file with `pg_restore --clean --if-exists --no-owner --no-acl -d "$DATABASE_URL" /var/www/qbictravel_backend/backups/<file>.dump`.
