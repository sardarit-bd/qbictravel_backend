#!/usr/bin/env node
/**
 * Safe Production Full Package Importer for 133 Standard Tour Packages.
 * - Requires `--apply` flag to write to Production DB.
 * - Generates fresh Production UUIDs (never forces Local UUIDs).
 * - Uses existing Product Builder workflow:
 *     createNewService -> getOrCreateActiveRevision -> saveDraftRevision -> publishDraftRevision
 * - SKIPS any record that conflicts with existing Production Services (never overwrites or deletes existing records).
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import { prisma } from "../../dist/src/lib/prisma.js";
import { createNewService } from "../../dist/src/modules/service/serviceService.js";
import {
  getOrCreateActiveRevision,
  saveDraftRevision,
  publishDraftRevision,
} from "../../dist/src/modules/service/serviceRevisionService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.join(__dirname, "standard-tour-packages-133-full.json");
const MANIFEST_PATH = path.join(__dirname, "migration-manifest.json");
const APPLY = process.argv.includes("--apply");

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function findExistingConflict(rec, existingServices) {
  const byWpId = existingServices.find(
    (s) => rec.wordpressPostId && String(s.metadata?.wordpressSource?.postId ?? "") === String(rec.wordpressPostId)
  );
  if (byWpId) return { match: byWpId, reason: "wordpressPostId" };

  const byName = existingServices.find(
    (s) =>
      s.name.trim().toLowerCase() === rec.name.trim().toLowerCase() &&
      (!rec.tourCode ||
        !s.metadata?.tourCode ||
        String(s.metadata?.tourCode) === String(rec.tourCode))
  );
  if (byName) return { match: byName, reason: "exactName" };

  return null;
}

async function main() {
  if (!APPLY) {
    console.log("Refusing to write without --apply. Run dry-run.mjs first, then pass --apply.");
    process.exit(0);
  }

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf-8"));
  const dataBuf = fs.readFileSync(DATA_PATH);
  const actualSha = sha256(dataBuf);
  if (actualSha !== manifest.files["standard-tour-packages-133-full.json"].sha256) {
    throw new Error("CHECKSUM MISMATCH on standard-tour-packages-133-full.json");
  }

  const payload = JSON.parse(dataBuf.toString("utf-8"));
  const records = payload.records;

  const existingServices = await prisma.service.findMany({
    select: { id: true, name: true, status: true, metadata: true },
  });
  const beforeCount = existingServices.length;

  let created = 0;
  let skippedConflicts = 0;
  let failed = 0;

  for (const rec of records) {
    const conflict = findExistingConflict(rec, existingServices);
    if (conflict) {
      skippedConflicts++;
      continue;
    }

    try {
      // 1. Create Service with fresh Production UUID as DRAFT
      const svc = await createNewService({
        name: rec.name,
        description: rec.description || "",
        type: rec.type || "TOUR",
        status: "DRAFT",
        pricingType: rec.pricingType || "PER_PERSON",
        providerName: rec.providerName || null,
        metadata: rec.metadata,
        pricing: rec.pricing,
      });

      // 2. Create & Save Active Revision via existing Builder workflow
      const rev = await getOrCreateActiveRevision(svc.id);
      const savedRev = await saveDraftRevision(svc.id, rev.id, {
        draftData: rec.builderDraftData,
        expectedVersion: rev.version,
      });

      // 3. Publish via existing Builder workflow
      await publishDraftRevision(svc.id, savedRev.id, {
        expectedVersion: savedRev.version,
      });

      existingServices.push({ id: svc.id, name: rec.name, status: "PUBLISHED", metadata: rec.metadata });
      created++;
    } catch (err) {
      failed++;
      console.error(`FAILED #${rec.line} "${rec.name}" (WP ${rec.wordpressPostId}):`, err?.message || err);
    }
  }

  const afterCount = await prisma.service.count();
  console.log("IMPORT SUMMARY:", {
    beforeCount,
    afterCount,
    sourceTotal: records.length,
    created,
    skippedConflicts,
    failed,
  });

  await prisma.$disconnect();
  if (failed > 0) process.exit(1);
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
