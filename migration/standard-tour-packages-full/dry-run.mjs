#!/usr/bin/env node
/**
 * Read-Only Production Dry-Run Validator for 133 Standard Tour Packages.
 * - Verifies SHA-256 of standard-tour-packages-133-full.json against migration-manifest.json
 * - Checks existing Production Services in `qbictravel`
 * - Detects any conflicts by wordpressPostId or exact name+tourCode
 * - Makes ZERO writes to the database.
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import { prisma } from "../../dist/src/lib/prisma.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.join(__dirname, "standard-tour-packages-133-full.json");
const MANIFEST_PATH = path.join(__dirname, "migration-manifest.json");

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
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf-8"));
  const dataBuf = fs.readFileSync(DATA_PATH);
  const actualSha = sha256(dataBuf);
  if (actualSha !== manifest.files["standard-tour-packages-133-full.json"].sha256) {
    throw new Error("CHECKSUM MISMATCH on standard-tour-packages-133-full.json");
  }
  console.log("Checksum verified:", actualSha);

  const payload = JSON.parse(dataBuf.toString("utf-8"));
  const records = payload.records;

  const existingServices = await prisma.service.findMany({
    select: { id: true, name: true, status: true, type: true, metadata: true },
  });
  const existingTourPackages = existingServices.filter(
    (s) => String(s.metadata?.editorType ?? "") === "TOUR_PACKAGE"
  );

  let willCreate = 0;
  const conflicts = [];

  for (const rec of records) {
    const conflict = findExistingConflict(rec, existingServices);
    if (conflict) {
      conflicts.push({
        line: rec.line,
        wpPostId: rec.wordpressPostId,
        name: rec.name,
        existingProdId: conflict.match.id,
        existingProdName: conflict.match.name,
        reason: conflict.reason,
      });
    } else {
      willCreate++;
    }
  }

  console.log("DRY-RUN SUMMARY (READ-ONLY):", {
    existingProductionServices: existingServices.length,
    existingProductionTourPackages: existingTourPackages.length,
    sourcePackagesToImport: records.length,
    willCreate,
    conflictsToSkip: conflicts.length,
  });

  if (conflicts.length > 0) {
    console.log("Conflicts detected (these will be SKIPPED to protect existing Production records):");
    for (const c of conflicts) {
      console.log(`  - #${c.line} "${c.name}" (WP ${c.wpPostId}) <-> Prod ID ${c.existingProdId} (${c.reason})`);
    }
  }

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
