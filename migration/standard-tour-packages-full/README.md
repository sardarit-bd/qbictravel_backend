# Full Production VPS Migration Package — 133 Standard Tour Packages

This package migrates all **133** complete Standard Tour Packages (Service core, freshly rewritten Overview, formatted Itinerary, Pricing, Featured Image & Gallery URLs, WordPress traceability metadata, and applied Product Builder revision) from LOCAL PostgreSQL (`127.0.0.1:5432/tour_db`) to the Live VPS Production PostgreSQL database (`qbictravel`).

- **Protects existing Production data:** Never overwrites or deletes the 22 existing Production Services (including the 14 existing `TOUR_PACKAGE` records). Any conflicting record is detected in `dry-run.mjs` and skipped by `import-packages.mjs`.
- **Fresh Production UUIDs:** Never forces Local UUIDs; uses `createNewService` → `getOrCreateActiveRevision` → `saveDraftRevision` → `publishDraftRevision`.

---

## 1. Transfer Package from Local to VPS (SCP)

```bash
ssh <VPS_USER>@<VPS_HOST> "mkdir -p /var/www/qbictravel_backend/migration/standard-tour-packages-full"

scp -r /home/owakeel/Workspace/Owakeel/carlsimpson/qbictravel_backend-main/migration/standard-tour-packages-full/* \
  <VPS_USER>@<VPS_HOST>:/var/www/qbictravel_backend/migration/standard-tour-packages-full/
```

---

## 2. Mandatory Pre-Import Production Backup (Run on VPS)

```bash
cd /var/www/qbictravel_backend
mkdir -p backups
set -a && source .env && set +a
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl \
  --file="/var/www/qbictravel_backend/backups/qbictravel_pre_133_full_import_$(date +%Y%m%d_%H%M%S).dump"
ls -lh /var/www/qbictravel_backend/backups/qbictravel_pre_133_full_import_*.dump
```

---

## 3. Execution Order (Run on VPS)

### Step A — Verify File Checksums
```bash
cd /var/www/qbictravel_backend/migration/standard-tour-packages-full
sha256sum standard-tour-packages-133-full.json dry-run.mjs import-packages.mjs verify-import.mjs
cat migration-manifest.json
```

### Step B — Dry-Run Conflict & Schema Check (Read-Only)
```bash
cd /var/www/qbictravel_backend
node migration/standard-tour-packages-full/dry-run.mjs
```
Review `willCreate` and `conflictsToSkip` before proceeding.

### Step C — Execute Full Import
```bash
cd /var/www/qbictravel_backend
node migration/standard-tour-packages-full/import-packages.mjs --apply
```

### Step D — Post-Import Verification
```bash
cd /var/www/qbictravel_backend
node migration/standard-tour-packages-full/verify-import.mjs
```

---

## 4. Pre-Flight Notes & Blockers to Check
1. **Frontend Image Host (`next.config.ts`):** All 133 imported tours reference `https://www.qbictravel.com/?attachment_id=...` images. Ensure the live frontend `next.config.ts` includes `hostname: "www.qbictravel.com"` under `images.remotePatterns` before displaying the imported tours on Production.
2. **Compiled Backend (`dist/`):** Ensure `npm run build` has been run in `/var/www/qbictravel_backend` so `dist/src/...` exists.
3. **Rollback:** Restore via `pg_restore --clean --if-exists --no-owner --no-acl -d "$DATABASE_URL" /var/www/qbictravel_backend/backups/<file>.dump`.
