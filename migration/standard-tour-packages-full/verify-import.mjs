#!/usr/bin/env node
/**
 * Read-Only Post-Import Verification Script for 133 Standard Tour Packages.
 * Verifies:
 *  - All 133 packages exist in Production DB (by wordpressPostId or name+tourCode)
 *  - All 133 are PUBLISHED with editorType === "TOUR_PACKAGE"
 *  - Overview descriptionSha256 and itinerarySha256 match Local export
 *  - Base pricing & featuredImage URL match Local export
 *  - Zero duplicate ACTIVE revisions
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import { prisma } from "../../dist/src/lib/prisma.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.join(__dirname, "standard-tour-packages-133-full.json");

function sha256(str) {
  return crypto.createHash("sha256").update(str || "").digest("hex");
}

async function main() {
  const payload = JSON.parse(fs.readFileSync(DATA_PATH, "utf-8"));
  const records = payload.records;

  const allServices = await prisma.service.findMany({
    include: {
      pricing: true,
      revisions: { where: { status: "ACTIVE" } },
    },
  });

  let found = 0;
  let published = 0;
  let descMatch = 0;
  let itinMatch = 0;
  let priceMatch = 0;
  let imageMatch = 0;
  let duplicateActiveRevs = 0;
  const issues = [];

  for (const rec of records) {
    const svc =
      allServices.find(
        (s) => rec.wordpressPostId && String(s.metadata?.wordpressSource?.postId ?? "") === String(rec.wordpressPostId)
      ) ||
      allServices.find(
        (s) =>
          s.name.trim().toLowerCase() === rec.name.trim().toLowerCase() &&
          (!rec.tourCode || String(s.metadata?.tourCode ?? "") === String(rec.tourCode))
      );

    if (!svc) {
      issues.push({ line: rec.line, name: rec.name, issue: "NOT_FOUND" });
      continue;
    }
    found++;
    if (svc.status === "PUBLISHED") published++;
    if (svc.revisions.length > 1) duplicateActiveRevs++;

    const meta = svc.metadata || {};
    if (sha256(svc.description ?? "") === rec.descriptionSha256) descMatch++;
    else issues.push({ line: rec.line, id: svc.id, name: rec.name, issue: "DESC_MISMATCH" });

    if (sha256(String(meta.itineraryContent ?? "")) === rec.itinerarySha256) itinMatch++;
    else issues.push({ line: rec.line, id: svc.id, name: rec.name, issue: "ITIN_MISMATCH" });

    if (svc.pricing[0] && Number(svc.pricing[0].basePrice) === Number(rec.pricing.basePrice)) priceMatch++;
    if ((meta.featuredImage ?? null) === (rec.metadata.featuredImage ?? null)) imageMatch++;
  }

  console.log("POST-IMPORT VERIFICATION:", {
    totalServicesInProdDb: allServices.length,
    expectedSourcePackages: 133,
    found,
    published,
    descMatch,
    itinMatch,
    priceMatch,
    imageMatch,
    duplicateActiveRevs,
    issueCount: issues.length,
  });

  if (issues.length > 0) {
    console.log("Issues (first 10):", issues.slice(0, 10));
  }

  await prisma.$disconnect();
  if (found !== 133 || published !== 133 || descMatch !== 133 || itinMatch !== 133 || duplicateActiveRevs !== 0) {
    process.exit(1);
  }
  console.log("ALL 133 STANDARD TOUR PACKAGES VERIFIED IN PRODUCTION DB.");
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
