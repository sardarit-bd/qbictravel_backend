import crypto from "node:crypto";
import { prisma } from "../../lib/prisma.js";
import AppError from "../../shared/utils/AppError.js";

export interface CategoryDestinationSummary {
  id: string;
  name: string;
  slug: string;
  isPublished: boolean;
  heroImage?: string;
  description?: string;
}

export interface TourCategoryRecord {
  id: string;
  slug: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  usageCount?: number;
  showOnHomepage?: boolean;
  homepageOrder?: number;
  homepageTitle?: string;
  homepageDescription?: string;
  homepageImage?: string;
  destinationId?: string | null;
  destination?: CategoryDestinationSummary | null;
}

export interface HomepageExperienceSectionContent {
  eyebrow: string;
  heading: string;
  description: string;
}

export interface PublicHomepageExperienceSection {
  section: HomepageExperienceSectionContent;
  categories: PublicHomepageCategoryItem[];
}

export interface PublicHomepageCategoryItem {
  id: string;
  slug: string;
  name: string;
  title: string;
  description: string;
  image: string;
  destinationId: string;
  destinationName: string;
  destinationSlug: string;
  href: string;
}

export interface UpdateTourCategoryHomepageInput {
  showOnHomepage?: boolean;
  homepageTitle?: string;
  homepageDescription?: string;
  homepageImage?: string;
  destinationId?: string | null;
}

const SETTING_CATEGORY = "tour_categories";
const SETTING_KEY = "tour_categories_registry";
const DESTINATIONS_SETTING_KEY = "tour_destinations_registry";
const HOMEPAGE_EXPERIENCE_SECTION_KEY = "homepage_experience_section";

const DEFAULT_HOMEPAGE_EXPERIENCE_SECTION: HomepageExperienceSectionContent = {
  eyebrow: "EXPLORE BY EXPERIENCE",
  heading: "Find Your Phuket Experience",
  description:
    "From island adventures to private boat trips, explore the experiences available in Phuket.",
};

const LEGACY_CATEGORY_LABELS: Record<string, string> = {
  "island-tours": "Island Tours",
  "snorkeling-diving": "Snorkeling & Diving",
  "water-activities": "Water Activities",
  "adventure": "Adventure",
  "cultural": "Cultural & Sightseeing",
  "cultural-sightseeing": "Cultural & Sightseeing",
  "shows-entertainment": "Shows & Entertainment",
  "transfers": "Transfers",
};

export function normalizeCategoryName(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ");
}

export function toCategorySlug(raw: string): string {
  return normalizeCategoryName(raw)
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function formatCategoryDisplayLabel(slug: string, rawOriginal?: string): string {
  if (LEGACY_CATEGORY_LABELS[slug]) return LEGACY_CATEGORY_LABELS[slug];
  if (rawOriginal && /[A-Z]/.test(rawOriginal)) {
    return normalizeCategoryName(rawOriginal);
  }
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function parseRegistryJson(value: string | null | undefined): TourCategoryRecord[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TourCategoryRecord =>
        Boolean(item && typeof item.id === "string" && typeof item.slug === "string" && typeof item.name === "string")
    );
  } catch {
    return [];
  }
}

async function loadDestinationsMap(): Promise<Map<string, CategoryDestinationSummary>> {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: DESTINATIONS_SETTING_KEY },
  });
  const map = new Map<string, CategoryDestinationSummary>();
  if (!setting?.value) return map;
  try {
    const parsed = JSON.parse(setting.value);
    if (!Array.isArray(parsed)) return map;
    for (const item of parsed) {
      if (
        item &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.slug === "string" &&
        typeof item.name === "string"
      ) {
        map.set(item.id, {
          id: item.id,
          name: item.name,
          slug: item.slug,
          isPublished: Boolean(item.isPublished),
          heroImage: typeof item.heroImage === "string" ? item.heroImage : "",
          description: typeof item.description === "string" ? item.description : "",
        });
      }
    }
  } catch {
    return map;
  }
  return map;
}

function validateHomepageImageUrl(raw: unknown): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") {
    throw new AppError("Homepage image must be a valid URL string", 400);
  }
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.length > 2048) {
    throw new AppError("Homepage image URL must be 2048 characters or fewer", 400);
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new AppError("Homepage image URL must use http, https, or a relative path", 400);
    }
    return trimmed;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("Homepage image must be a valid URL or relative path", 400);
  }
}

function normalizeHomepageText(raw: unknown, label: string, maxLength: number): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") {
    throw new AppError(`${label} must be a string`, 400);
  }
  const trimmed = raw.trim();
  if (trimmed.length > maxLength) {
    throw new AppError(`${label} must be ${maxLength} characters or fewer`, 400);
  }
  return trimmed;
}

async function saveRegistry(records: TourCategoryRecord[], actorId?: string): Promise<void> {
  const sanitized = records.map(({ usageCount: _u, destination: _d, ...rest }) => rest);
  const serialized = JSON.stringify(sanitized);
  await prisma.systemSetting.upsert({
    where: { key: SETTING_KEY },
    create: {
      category: SETTING_CATEGORY,
      key: SETTING_KEY,
      value: serialized,
      description: "Centralized dynamic Tour Categories registry shared across all Package Builders and Tour Listing filters.",
      ...(actorId ? { updatedById: actorId } : {}),
    },
    update: {
      value: serialized,
      ...(actorId ? { updatedById: actorId } : {}),
    },
  });
}

/**
 * Loads the centralized Tour Categories registry, idempotently incorporating
 * any legitimate existing categories already assigned on non-archived services
 * (without ever inventing categories from package types).
 */
export async function listTourCategories(): Promise<TourCategoryRecord[]> {
  const [setting, existingServices] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { key: SETTING_KEY } }),
    prisma.service.findMany({
      where: { type: "TOUR", archivedAt: null },
      select: { id: true, metadata: true },
    }),
  ]);

  const records = parseRegistryJson(setting?.value);
  const bySlug = new Map<string, TourCategoryRecord>();
  const byId = new Map<string, TourCategoryRecord>();
  for (const rec of records) {
    bySlug.set(rec.slug, rec);
    byId.set(rec.id, rec);
  }

  let mutated = false;
  const now = new Date().toISOString();

  for (const svc of existingServices) {
    const meta = (svc.metadata || {}) as Record<string, any>;
    const rawValues: string[] = [];
    if (Array.isArray(meta.categories)) {
      for (const c of meta.categories) {
        if (typeof c === "string" && c.trim()) rawValues.push(c.trim());
      }
    }
    if (typeof meta.tourType === "string" && meta.tourType.trim()) {
      rawValues.push(meta.tourType.trim());
    }
    if (typeof meta.category === "string" && meta.category.trim()) {
      rawValues.push(meta.category.trim());
    }

    for (const raw of rawValues) {
      const slug = toCategorySlug(raw);
      if (!slug || slug === "all" || bySlug.has(slug)) continue;
      const entry: TourCategoryRecord = {
        id: crypto.randomUUID(),
        slug,
        name: formatCategoryDisplayLabel(slug, raw),
        createdAt: now,
        updatedAt: now,
      };
      bySlug.set(slug, entry);
      byId.set(entry.id, entry);
      records.push(entry);
      mutated = true;
    }
  }

  if (mutated || !setting) {
    await saveRegistry(records);
  }

  // Compute live tour usage count per category slug across non-archived tours
  const usageBySlug = new Map<string, number>();
  for (const svc of existingServices) {
    const assigned = extractServiceCategorySlugs(svc.metadata, byId);
    for (const s of assigned) {
      usageBySlug.set(s, (usageBySlug.get(s) ?? 0) + 1);
    }
  }

  const destinationsMap = await loadDestinationsMap();

  return records
    .map((rec, idx) => ({
      ...rec,
      showOnHomepage: Boolean(rec.showOnHomepage),
      homepageOrder: typeof rec.homepageOrder === "number" ? rec.homepageOrder : idx,
      destinationId: rec.destinationId ?? null,
      destination: rec.destinationId ? destinationsMap.get(rec.destinationId) ?? null : null,
      usageCount: usageBySlug.get(rec.slug) ?? 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getHomepageExperienceSectionContent(): Promise<HomepageExperienceSectionContent> {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: HOMEPAGE_EXPERIENCE_SECTION_KEY },
  });
  if (!setting?.value) {
    return { ...DEFAULT_HOMEPAGE_EXPERIENCE_SECTION };
  }
  try {
    const parsed = JSON.parse(setting.value) as Partial<HomepageExperienceSectionContent>;
    return {
      eyebrow:
        typeof parsed.eyebrow === "string" && parsed.eyebrow.trim()
          ? parsed.eyebrow.trim()
          : DEFAULT_HOMEPAGE_EXPERIENCE_SECTION.eyebrow,
      heading:
        typeof parsed.heading === "string" && parsed.heading.trim()
          ? parsed.heading.trim()
          : DEFAULT_HOMEPAGE_EXPERIENCE_SECTION.heading,
      description:
        typeof parsed.description === "string" && parsed.description.trim()
          ? parsed.description.trim()
          : DEFAULT_HOMEPAGE_EXPERIENCE_SECTION.description,
    };
  } catch {
    return { ...DEFAULT_HOMEPAGE_EXPERIENCE_SECTION };
  }
}

export async function updateHomepageExperienceSectionContent(
  input: Partial<HomepageExperienceSectionContent>,
  actorId?: string
): Promise<HomepageExperienceSectionContent> {
  const current = await getHomepageExperienceSectionContent();
  const next: HomepageExperienceSectionContent = {
    eyebrow:
      input.eyebrow !== undefined
        ? normalizeHomepageText(input.eyebrow, "Section eyebrow", 80) ||
          DEFAULT_HOMEPAGE_EXPERIENCE_SECTION.eyebrow
        : current.eyebrow,
    heading:
      input.heading !== undefined
        ? normalizeHomepageText(input.heading, "Section heading", 140) ||
          DEFAULT_HOMEPAGE_EXPERIENCE_SECTION.heading
        : current.heading,
    description:
      input.description !== undefined
        ? normalizeHomepageText(input.description, "Section description", 400) ||
          DEFAULT_HOMEPAGE_EXPERIENCE_SECTION.description
        : current.description,
  };

  await prisma.systemSetting.upsert({
    where: { key: HOMEPAGE_EXPERIENCE_SECTION_KEY },
    create: {
      category: "homepage",
      key: HOMEPAGE_EXPERIENCE_SECTION_KEY,
      value: JSON.stringify(next),
      description: "Dynamic heading and description for the Homepage Explore by Experience section.",
      ...(actorId ? { updatedById: actorId } : {}),
    },
    update: {
      value: JSON.stringify(next),
      ...(actorId ? { updatedById: actorId } : {}),
    },
  });

  return next;
}

export async function reorderHomepageCategories(
  categoryIds: string[],
  actorId?: string
): Promise<TourCategoryRecord[]> {
  if (!Array.isArray(categoryIds)) {
    throw new AppError("categoryIds must be an array", 400);
  }
  const current = await listTourCategories();
  const orderMap = new Map<string, number>();
  categoryIds.forEach((id, index) => {
    if (typeof id === "string" && id.trim() && !orderMap.has(id.trim())) {
      orderMap.set(id.trim(), index);
    }
  });

  const now = new Date().toISOString();
  const updated = current.map((cat) => {
    const nextOrder = orderMap.get(cat.id);
    if (nextOrder === undefined) return cat;
    return {
      ...cat,
      homepageOrder: nextOrder,
      updatedAt: now,
    };
  });

  await saveRegistry(updated, actorId);
  return updated;
}

export async function listPublicHomepageCategories(): Promise<PublicHomepageCategoryItem[]> {
  const [categories, destinationsMap] = await Promise.all([
    listTourCategories(),
    loadDestinationsMap(),
  ]);

  const sorted = [...categories].sort((a, b) => {
    const orderA = typeof a.homepageOrder === "number" ? a.homepageOrder : 9999;
    const orderB = typeof b.homepageOrder === "number" ? b.homepageOrder : 9999;
    if (orderA !== orderB) return orderA - orderB;
    return a.name.localeCompare(b.name);
  });

  const results: PublicHomepageCategoryItem[] = [];
  for (const cat of sorted) {
    if (!cat.showOnHomepage) continue;
    if (!cat.destinationId) continue;

    const dest = destinationsMap.get(cat.destinationId);
    if (!dest || !dest.isPublished || !dest.slug) continue;

    results.push({
      id: cat.id,
      slug: cat.slug,
      name: cat.name,
      title: (cat.homepageTitle && cat.homepageTitle.trim()) || cat.name,
      description:
        (cat.homepageDescription && cat.homepageDescription.trim()) ||
        dest.description ||
        "",
      image:
        (cat.homepageImage && cat.homepageImage.trim()) ||
        dest.heroImage ||
        "",
      destinationId: dest.id,
      destinationName: dest.name,
      destinationSlug: dest.slug,
      href: `/tour-destination/${dest.slug}`,
    });
  }

  return results;
}

export async function getPublicHomepageExperienceSection(): Promise<PublicHomepageExperienceSection> {
  const [section, categories] = await Promise.all([
    getHomepageExperienceSectionContent(),
    listPublicHomepageCategories(),
  ]);
  return { section, categories };
}

export async function updateTourCategoryHomepage(
  categoryId: string,
  input: UpdateTourCategoryHomepageInput,
  actorId?: string
): Promise<TourCategoryRecord> {
  const current = await listTourCategories();
  const idx = current.findIndex((c) => c.id === categoryId);
  if (idx === -1) {
    throw new AppError("Tour category not found", 404);
  }

  const existing = current[idx];
  const destinationsMap = await loadDestinationsMap();

  let nextDestinationId: string | null = existing.destinationId ?? null;
  if (input.destinationId !== undefined) {
    if (input.destinationId === null || input.destinationId === "") {
      nextDestinationId = null;
    } else if (typeof input.destinationId === "string") {
      const trimmedDestId = input.destinationId.trim();
      if (!trimmedDestId) {
        nextDestinationId = null;
      } else {
        if (!destinationsMap.has(trimmedDestId)) {
          throw new AppError("Selected destination does not exist", 400);
        }
        nextDestinationId = trimmedDestId;
      }
    } else {
      throw new AppError("Invalid destinationId", 400);
    }
  }

  const nextShowOnHomepage =
    input.showOnHomepage !== undefined
      ? Boolean(input.showOnHomepage)
      : Boolean(existing.showOnHomepage);

  const nextTitle =
    input.homepageTitle !== undefined
      ? normalizeHomepageText(input.homepageTitle, "Homepage title", 120)
      : existing.homepageTitle ?? "";

  const nextDescription =
    input.homepageDescription !== undefined
      ? normalizeHomepageText(input.homepageDescription, "Homepage description", 400)
      : existing.homepageDescription ?? "";

  const nextImage =
    input.homepageImage !== undefined
      ? validateHomepageImageUrl(input.homepageImage)
      : existing.homepageImage ?? "";

  const updated: TourCategoryRecord = {
    ...existing,
    showOnHomepage: nextShowOnHomepage,
    homepageTitle: nextTitle,
    homepageDescription: nextDescription,
    homepageImage: nextImage,
    destinationId: nextDestinationId,
    updatedAt: new Date().toISOString(),
  };

  const nextList = [...current];
  nextList[idx] = updated;
  await saveRegistry(nextList, actorId);

  return {
    ...updated,
    destination: nextDestinationId ? destinationsMap.get(nextDestinationId) ?? null : null,
  };
}

export async function createTourCategory(
  rawName: string,
  actorId?: string
): Promise<{ category: TourCategoryRecord; created: boolean }> {
  const name = normalizeCategoryName(rawName);
  if (!name) {
    throw new AppError("Category name cannot be empty", 400);
  }
  if (name.length > 80) {
    throw new AppError("Category name must be 80 characters or fewer", 400);
  }

  const slug = toCategorySlug(name);
  if (!slug || slug === "all") {
    throw new AppError("Category name must contain valid letters or numbers", 400);
  }

  const current = await listTourCategories();
  const existing = current.find(
    (c) => c.slug === slug || c.name.toLowerCase() === name.toLowerCase()
  );
  if (existing) {
    return { category: existing, created: false };
  }

  const now = new Date().toISOString();
  const created: TourCategoryRecord = {
    id: crypto.randomUUID(),
    slug,
    name,
    createdAt: now,
    updatedAt: now,
  };

  await saveRegistry([...current, created], actorId);
  return { category: created, created: true };
}

export async function renameTourCategory(
  categoryId: string,
  rawName: string,
  actorId?: string
): Promise<TourCategoryRecord> {
  const name = normalizeCategoryName(rawName);
  if (!name) {
    throw new AppError("Category name cannot be empty", 400);
  }
  if (name.length > 80) {
    throw new AppError("Category name must be 80 characters or fewer", 400);
  }

  const current = await listTourCategories();
  const idx = current.findIndex((c) => c.id === categoryId);
  if (idx === -1) {
    throw new AppError("Tour category not found", 404);
  }

  const nextSlug = toCategorySlug(name);
  const conflict = current.find(
    (c, i) => i !== idx && (c.slug === nextSlug || c.name.toLowerCase() === name.toLowerCase())
  );
  if (conflict) {
    throw new AppError(`Category "${conflict.name}" already exists`, 409);
  }

  const updated: TourCategoryRecord = {
    ...current[idx],
    name,
    updatedAt: new Date().toISOString(),
  };

  const nextList = [...current];
  nextList[idx] = updated;
  await saveRegistry(nextList, actorId);
  return updated;
}

/**
 * Deletes a shared Tour Category from the centralized registry and cleanly removes
 * its assignment from all affected tours without touching unrelated tour fields or bookings.
 */
export async function deleteTourCategory(
  categoryId: string,
  actorId?: string
): Promise<{ deleted: TourCategoryRecord; affectedToursCount: number }> {
  const current = await listTourCategories();
  const target = current.find((c) => c.id === categoryId);
  if (!target) {
    throw new AppError("Tour category not found", 404);
  }

  const remainingRegistry = current
    .filter((c) => c.id !== categoryId)
    .map(({ usageCount: _u, ...rest }) => rest);

  const allTours = await prisma.service.findMany({
    where: { type: "TOUR" },
    select: { id: true, metadata: true },
  });

  const updates: Array<{ id: string; metadata: Record<string, any> }> = [];
  for (const svc of allTours) {
    const meta = (svc.metadata || {}) as Record<string, any>;
    const existingCats = Array.isArray(meta.categories) ? meta.categories : null;
    const existingIds = Array.isArray(meta.categoryIds) ? meta.categoryIds : null;
    const tourTypeSlug = typeof meta.tourType === "string" ? toCategorySlug(meta.tourType) : "";
    const legacyCatSlug = typeof meta.category === "string" ? toCategorySlug(meta.category) : "";

    const hasInCats = Boolean(
      existingCats && existingCats.some((c: unknown) => typeof c === "string" && toCategorySlug(c) === target.slug)
    );
    const hasInIds = Boolean(existingIds && existingIds.includes(target.id));
    const hasInTourType = tourTypeSlug === target.slug;
    const hasInLegacyCat = legacyCatSlug === target.slug;

    if (!hasInCats && !hasInIds && !hasInTourType && !hasInLegacyCat) {
      continue;
    }

    const nextMeta: Record<string, any> = { ...meta };
    const nextCats = existingCats
      ? existingCats.filter((c: unknown) => typeof c === "string" && toCategorySlug(c) !== target.slug)
      : [];
    const nextIds = existingIds
      ? existingIds.filter((id: unknown) => id !== target.id)
      : [];

    nextMeta.categories = nextCats;
    nextMeta.categoryIds = nextIds;
    if (hasInTourType || existingCats !== null) {
      nextMeta.tourType = nextCats[0] ?? null;
    }
    if (hasInLegacyCat) {
      nextMeta.category = null;
    }

    updates.push({ id: svc.id, metadata: nextMeta });
  }

  await prisma.$transaction(async (tx) => {
    for (const u of updates) {
      await tx.service.update({
        where: { id: u.id },
        data: { metadata: u.metadata },
      });
    }
    await tx.systemSetting.upsert({
      where: { key: SETTING_KEY },
      create: {
        category: SETTING_CATEGORY,
        key: SETTING_KEY,
        value: JSON.stringify(remainingRegistry),
        description: "Centralized dynamic Tour Categories registry shared across all Package Builders and Tour Listing filters.",
        ...(actorId ? { updatedById: actorId } : {}),
      },
      update: {
        value: JSON.stringify(remainingRegistry),
        ...(actorId ? { updatedById: actorId } : {}),
      },
    });
  });

  return { deleted: target, affectedToursCount: updates.length };
}

/**
 * Extracts normalized category slugs assigned to a service from metadata
 * (supports categoryIds, categories[], and legacy tourType / category).
 */
export function extractServiceCategorySlugs(
  metadata: unknown,
  registryById?: Map<string, TourCategoryRecord>
): string[] {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return [];
  }
  const meta = metadata as Record<string, any>;
  const slugs = new Set<string>();

  if (Array.isArray(meta.categoryIds) && registryById) {
    for (const id of meta.categoryIds) {
      if (typeof id === "string") {
        const rec = registryById.get(id);
        if (rec) slugs.add(rec.slug);
      }
    }
  }

  if (Array.isArray(meta.categories)) {
    for (const c of meta.categories) {
      if (typeof c === "string" && c.trim()) {
        const s = toCategorySlug(c);
        if (s && s !== "all") slugs.add(s);
      }
    }
  } else {
    // Only fall back to legacy single tourType/category when multi-category array is not explicitly set
    if (typeof meta.tourType === "string" && meta.tourType.trim()) {
      const s = toCategorySlug(meta.tourType);
      if (s && s !== "all") slugs.add(s);
    }
    if (typeof meta.category === "string" && meta.category.trim()) {
      const s = toCategorySlug(meta.category);
      if (s && s !== "all") slugs.add(s);
    }
  }

  return Array.from(slugs);
}
