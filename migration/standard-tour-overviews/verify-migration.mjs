#!/usr/bin/env node
/**
 * Read-Only Post-Migration Verification Script for 133 Standard Tour Package Overviews.
 * Checks:
 *  1. Exactly 133 target records exist in Production DB.
 *  2. All 133 Overview contents match local source SHA-256 byte-for-byte.
 *  3. All 133 records have status === "PUBLISHED".
 *  4. Zero duplicate ACTIVE revisions.
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import { prisma } from "../../dist/src/lib/prisma.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.join(__dirname, "standard-tour-overviews-133.json");

function sha256(str) {
  return crypto.createHash("sha256").update(str || "").digest("hex");
}

async function main() {
  const payload = JSON.parse(fs.readFileSync(DATA_PATH, "utf-8"));
  const records = payload.records;

  const allServices = await prisma.service.findMany({
    include: { revisions: { where: { status: "ACTIVE" } } },
  });

  let found = 0;
  let exactOverviewMatch = 0;
  let published = 0;
  let duplicateActiveRevs = 0;
  let remainingActiveRevs = 0;
  const mismatches = [];

  for (const rec of records) {
    const svc =
      allServices.find((s) => s.id === rec.serviceId) ||
      allServices.find((s) => String(s.metadata?.wordpressSource?.postId ?? "") === String(rec.wordpressPostId)) ||
      allServices.find(
        (s) =>
          s.name === rec.name &&
          String(s.metadata?.editorType ?? "") === "TOUR_PACKAGE" &&
          (!rec.tourCode || String(s.metadata?.tourCode ?? s.metadata?.wordpressSource?.tourCode ?? "") === rec.tourCode)
      );

    if (!svc) {
      mismatches.push({ line: rec.line, name: rec.name, issue: "NOT_FOUND" });
      continue;
    }
    found++;
    if (svc.status === "PUBLISHED") published++;
    if (svc.revisions.length > 0) remainingActiveRevs += svc.revisions.length;
    if (svc.revisions.length > 1) duplicateActiveRevs++;

    const actualSha = sha256(svc.description ?? "");
    if (actualSha === rec.descriptionSha256) {
      exactOverviewMatch++;
    } else {
      mismatches.push({ line: rec.line, id: svc.id, name: rec.name, issue: "OVERVIEW_SHA256_MISMATCH" });
    }
  }

  const summary = {
    expectedTotal: 133,
    found,
    exactOverviewMatch,
    published,
    remainingActiveRevs,
    duplicateActiveRevs,
    mismatchCount: mismatches.length,
  };
  console.log("VERIFICATION SUMMARY:", summary);
  if (mismatches.length > 0) {
    console.log("Mismatches (first 10):", mismatches.slice(0, 10));
  }

  await prisma.$disconnect();
  if (found !== 133 || exactOverviewMatch !== 133 || published !== 133 || duplicateActiveRevs !== 0) {
    process.exit(1);
  }
  console.log("ALL 133 STANDARD TOUR PACKAGE OVERVIEWS VERIFIED SUCCESSFULLY.");
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
