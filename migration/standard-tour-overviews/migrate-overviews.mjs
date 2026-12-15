#!/usr/bin/env node
/**
 * Safe Production VPS Migration Script for 133 Standard Tour Package Overviews.
 *
 * Defaults to DRY-RUN mode. Pass `--apply` to persist changes using the backend's
 * existing revision & publishing workflow:
 *   getOrCreateActiveRevision -> saveDraftRevision -> publishDraftRevision
 *
 * Updates ONLY `description` (Overview). Never modifies Itineraries, Pickup Zones,
 * Pricing, Images, Metadata, or unrelated package types.
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import { prisma } from "../../dist/src/lib/prisma.js";
import {
  getOrCreateActiveRevision,
  saveDraftRevision,
  publishDraftRevision,
} from "../../dist/src/modules/service/serviceRevisionService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.join(__dirname, "standard-tour-overviews-133.json");
const MANIFEST_PATH = path.join(__dirname, "migration-manifest.json");

const APPLY = process.argv.includes("--apply");

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

async function resolveTargetService(rec, allServices) {
  // 1. Exact UUID match
  const byId = allServices.find((s) => s.id === rec.serviceId);
  if (byId) return { service: byId, matchedBy: "serviceId" };

  // 2. Stable WordPress Post ID match in metadata.wordpressSource.postId
  if (rec.wordpressPostId) {
    const byWpId = allServices.find(
      (s) => String(s.metadata?.wordpressSource?.postId ?? "") === String(rec.wordpressPostId)
    );
    if (byWpId) return { service: byWpId, matchedBy: "wordpressPostId" };
  }

  // 3. Fallback: exact name + tourCode (for duplicate-title pairs like #205/#207)
  const byNameAndCode = allServices.filter(
    (s) =>
      s.name === rec.name &&
      String(s.metadata?.editorType ?? "") === "TOUR_PACKAGE" &&
      (!rec.tourCode || String(s.metadata?.tourCode ?? s.metadata?.wordpressSource?.tourCode ?? "") === rec.tourCode)
  );
  if (byNameAndCode.length === 1) return { service: byNameAndCode[0], matchedBy: "name+tourCode" };

  return { service: null, matchedBy: "NOT_FOUND" };
}

async function main() {
  console.log(`Mode: ${APPLY ? "APPLY (LIVE WRITE)" : "DRY-RUN (READ-ONLY)"}`);

  // Verify data file integrity against manifest
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf-8"));
  const dataBuf = fs.readFileSync(DATA_PATH);
  const actualSha = sha256(dataBuf);
  if (actualSha !== manifest.files["standard-tour-overviews-133.json"].sha256) {
    throw new Error(`CHECKSUM MISMATCH on standard-tour-overviews-133.json`);
  }
  console.log(`Checksum verified: ${actualSha}`);

  const payload = JSON.parse(dataBuf.toString("utf-8"));
  const records = payload.records;
  if (!Array.isArray(records) || records.length !== 133) {
    throw new Error(`Expected exactly 133 records, got ${records?.length}`);
  }

  const allServices = await prisma.service.findMany({
    select: { id: true, name: true, status: true, description: true, metadata: true },
  });

  let matched = 0;
  let alreadyUpToDate = 0;
  let wouldUpdate = 0;
  let updated = 0;
  let missing = 0;
  let failed = 0;
  const missingList = [];

  for (const rec of records) {
    const { service, matchedBy } = await resolveTargetService(rec, allServices);
    if (!service) {
      missing++;
      missingList.push({ line: rec.line, wpPostId: rec.wordpressPostId, name: rec.name });
      continue;
    }
    matched++;

    if ((service.description ?? "") === rec.description && service.status === "PUBLISHED") {
      alreadyUpToDate++;
      continue;
    }

    if (!APPLY) {
      wouldUpdate++;
      continue;
    }

    try {
      const rev = await getOrCreateActiveRevision(service.id);
      const currentDraft = rev.draftData || {};
      const saved = await saveDraftRevision(service.id, rev.id, {
        draftData: {
          ...currentDraft,
          description: rec.description,
        },
        expectedVersion: rev.version,
      });
      await publishDraftRevision(service.id, saved.id, { expectedVersion: saved.version });
      updated++;
    } catch (err) {
      failed++;
      console.error(`FAILED [${matchedBy}] #${rec.line} ${rec.name} (${service.id}):`, err?.message || err);
    }
  }

  console.log({
    mode: APPLY ? "APPLY" : "DRY-RUN",
    totalSourceRecords: records.length,
    matched,
    missing,
    alreadyUpToDate,
    wouldUpdate: APPLY ? 0 : wouldUpdate,
    updated: APPLY ? updated : 0,
    failed,
  });

  if (missingList.length > 0) {
    console.log("Unmatched records (check if Standard Tour Packages were imported on VPS):", missingList.slice(0, 10));
  }

  await prisma.$disconnect();
  if (failed > 0 || (APPLY && missing > 0)) process.exit(1);
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
