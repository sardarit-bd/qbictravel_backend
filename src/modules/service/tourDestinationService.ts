import crypto from "node:crypto";
import { prisma } from "../../lib/prisma.js";
import AppError from "../../shared/utils/AppError.js";

export interface TourDestinationRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  seoTitle: string;
  metaDescription: string;
  heroImage: string;
  isPublished: boolean;
  tourIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TourDestinationWithCounts extends TourDestinationRecord {
  tourCount: number;
  publishedTourCount: number;
}

export interface PublicTourDestinationDetail extends TourDestinationWithCounts {
  tours: unknown[];
}

export interface CreateTourDestinationInput {
  name: string;
  slug?: string;
  description?: string;
  seoTitle?: string;
  metaDescription?: string;
  heroImage?: string;
  isPublished?: boolean;
  tourIds?: string[];
}

export interface UpdateTourDestinationInput {
  name?: string;
  slug?: string;
  description?: string;
  seoTitle?: string;
  metaDescription?: string;
  heroImage?: string;
  isPublished?: boolean;
  tourIds?: string[];
}

const SETTING_CATEGORY = "tour_destinations";
const SETTING_KEY = "tour_destinations_registry";
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function normalizeDestinationName(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ");
}

export function toDestinationSlug(raw: string): string {
  return normalizeDestinationName(raw)
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function validateHeroImage(raw: unknown): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") {
    throw new AppError("Hero image must be a valid URL string", 400);
  }
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.length > 2048) {
    throw new AppError("Hero image URL must be 2048 characters or fewer", 400);
  }
  if (trimmed.startsWith("/")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new AppError("Hero image URL must use http or https", 400);
    }
    return trimmed;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("Hero image must be a valid URL", 400);
  }
}

function normalizeTextField(
  raw: unknown,
  fieldLabel: string,
  maxLength: number
): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") {
    throw new AppError(`${fieldLabel} must be a string`, 400);
  }
  const trimmed = raw.trim();
  if (trimmed.length > maxLength) {
    throw new AppError(
      `${fieldLabel} must be ${maxLength} characters or fewer`,
      400
    );
  }
  return trimmed;
}

function parseRegistryJson(
  value: string | null | undefined
): TourDestinationRecord[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(
            item &&
              typeof item === "object" &&
              typeof (item as Record<string, unknown>).id === "string" &&
              typeof (item as Record<string, unknown>).slug === "string" &&
              typeof (item as Record<string, unknown>).name === "string"
          )
      )
      .map((item) => ({
        id: String(item.id),
        name: String(item.name),
        slug: String(item.slug),
        description: typeof item.description === "string" ? item.description : "",
        seoTitle: typeof item.seoTitle === "string" ? item.seoTitle : "",
        metaDescription:
          typeof item.metaDescription === "string" ? item.metaDescription : "",
        heroImage: typeof item.heroImage === "string" ? item.heroImage : "",
        isPublished: Boolean(item.isPublished),
        tourIds: Array.isArray(item.tourIds)
          ? Array.from(
              new Set(
                item.tourIds.filter(
                  (id): id is string =>
                    typeof id === "string" && id.trim().length > 0
                )
              )
            )
          : [],
        createdAt:
          typeof item.createdAt === "string"
            ? item.createdAt
            : new Date().toISOString(),
        updatedAt:
          typeof item.updatedAt === "string"
            ? item.updatedAt
            : new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

async function loadRegistry(): Promise<TourDestinationRecord[]> {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: SETTING_KEY },
  });
  return parseRegistryJson(setting?.value);
}

async function saveRegistry(
  records: TourDestinationRecord[],
  actorId?: string
): Promise<void> {
  const serialized = JSON.stringify(records);
  await prisma.systemSetting.upsert({
    where: { key: SETTING_KEY },
    create: {
      category: SETTING_CATEGORY,
      key: SETTING_KEY,
      value: serialized,
      description:
        "Centralized SEO Destination Landing Pages registry with manual tour associations.",
      ...(actorId ? { updatedById: actorId } : {}),
    },
    update: {
      value: serialized,
      ...(actorId ? { updatedById: actorId } : {}),
    },
  });
}

async function validateTourIds(rawTourIds: unknown): Promise<string[]> {
  if (rawTourIds === undefined) return [];
  if (!Array.isArray(rawTourIds)) {
    throw new AppError("tourIds must be an array of tour IDs", 400);
  }

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const item of rawTourIds) {
    if (typeof item !== "string" || !item.trim()) {
      throw new AppError("Each tour ID must be a non-empty string", 400);
    }
    const clean = item.trim();
    if (!seen.has(clean)) {
      seen.add(clean);
      deduped.push(clean);
    }
  }

  if (deduped.length === 0) return [];

  const foundTours = await prisma.service.findMany({
    where: {
      id: { in: deduped },
      type: "TOUR",
      archivedAt: null,
    },
    select: { id: true },
  });

  const validIds = new Set(foundTours.map((t) => t.id));
  const invalidIds = deduped.filter((id) => !validIds.has(id));
  if (invalidIds.length > 0) {
    throw new AppError(
      `Invalid or archived tour ID(s): ${invalidIds.join(", ")}`,
      400
    );
  }

  return deduped;
}

async function attachTourCounts(
  records: TourDestinationRecord[]
): Promise<TourDestinationWithCounts[]> {
  if (records.length === 0) return [];

  const allTourIds = Array.from(
    new Set(records.flatMap((rec) => rec.tourIds))
  );

  const tours =
    allTourIds.length > 0
      ? await prisma.service.findMany({
          where: {
            id: { in: allTourIds },
            type: "TOUR",
            archivedAt: null,
          },
          select: { id: true, status: true },
        })
      : [];

  const activeSet = new Set<string>();
  const publishedSet = new Set<string>();
  for (const tour of tours) {
    activeSet.add(tour.id);
    if (tour.status === "PUBLISHED") {
      publishedSet.add(tour.id);
    }
  }

  return records.map((rec) => {
    const validTourIds = rec.tourIds.filter((id) => activeSet.has(id));
    const publishedTourCount = validTourIds.filter((id) =>
      publishedSet.has(id)
    ).length;
    return {
      ...rec,
      tourIds: validTourIds,
      tourCount: validTourIds.length,
      publishedTourCount,
    };
  });
}

export interface MinimalTourItem {
  id: string;
  name: string;
  status: string;
}

export interface MinimalToursPaginatedResult {
  items: MinimalTourItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    nextCursor: string | null;
    hasMore: boolean;
  };
}

/**
 * Lightweight, DB-paginated (cursor or page), server-side searchable tour listing
 * for Share Public Links (infinite scroll) and Destination Tour multi-select.
 * Selects ONLY { id, name, status } with zero relations or metadata.
 */
export async function listMinimalTours(params: {
  page?: number;
  limit?: number;
  cursor?: string;
  search?: string;
  status?: "PUBLISHED" | "DRAFT" | "UNPUBLISHED" | "ALL";
  ids?: string[];
}): Promise<MinimalToursPaginatedResult> {
  const page = Math.max(1, Number.isFinite(params.page) ? Number(params.page) : 1);
  const rawLimit = Number.isFinite(params.limit) ? Number(params.limit) : 20;
  const limit = Math.min(50, Math.max(1, rawLimit));
  const cursor = typeof params.cursor === "string" ? params.cursor.trim() : "";
  const search = typeof params.search === "string" ? params.search.trim() : "";
  const status = params.status || "PUBLISHED";

  const where: Record<string, unknown> = {
    type: "TOUR",
    archivedAt: null,
  };

  if (status !== "ALL") {
    where.status = status;
  }

  if (Array.isArray(params.ids) && params.ids.length > 0) {
    where.id = { in: params.ids };
  }

  if (search) {
    where.name = { contains: search, mode: "insensitive" };
  }

  // Deterministic composite ordering so cursor pagination never skips or duplicates rows
  const orderBy = [{ name: "asc" as const }, { id: "asc" as const }];

  const findManyArgs: Record<string, unknown> = {
    where: where as any,
    select: {
      id: true,
      name: true,
      status: true,
    },
    orderBy,
    take: limit + 1,
  };

  if (cursor) {
    findManyArgs.cursor = { id: cursor };
    findManyArgs.skip = 1;
  } else if (page > 1) {
    findManyArgs.skip = (page - 1) * limit;
  }

  const [rows, total] = await Promise.all([
    prisma.service.findMany(findManyArgs as any) as unknown as Promise<MinimalTourItem[]>,
    prisma.service.count({ where: where as any }),
  ]);

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor =
    hasMore && items.length > 0 ? items[items.length - 1].id : null;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      nextCursor,
      hasMore,
    },
  };
}

export async function listAdminTourDestinations(): Promise<
  TourDestinationWithCounts[]
> {
  const records = await loadRegistry();
  const withCounts = await attachTourCounts(records);
  return withCounts.sort(
    (a, b) =>
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export async function listPublicTourDestinations(): Promise<
  TourDestinationWithCounts[]
> {
  const records = await loadRegistry();
  const publishedOnly = records.filter((rec) => rec.isPublished);
  const withCounts = await attachTourCounts(publishedOnly);
  return withCounts.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getPublicTourDestinationBySlug(
  rawSlug: string
): Promise<PublicTourDestinationDetail> {
  const normalizedSlug = toDestinationSlug(rawSlug);
  if (!normalizedSlug) {
    throw new AppError("Tour destination not found", 404);
  }

  const records = await loadRegistry();
  const target = records.find(
    (rec) => rec.slug === normalizedSlug && rec.isPublished
  );
  if (!target) {
    throw new AppError("Tour destination not found", 404);
  }

  const publishedTours =
    target.tourIds.length > 0
      ? await prisma.service.findMany({
          where: {
            id: { in: target.tourIds },
            type: "TOUR",
            status: "PUBLISHED",
            archivedAt: null,
          },
          include: {
            pricing: { orderBy: { validFrom: "desc" } },
            packages: { orderBy: { sortOrder: "asc" } },
            timeSlots: { orderBy: { sortOrder: "asc" } },
            pickupZones: { orderBy: { sortOrder: "asc" } },
            pickupAssignments: {
              include: { pickupZone: true },
              orderBy: { sortOrder: "asc" },
            },
            media: true,
          },
        })
      : [];

  // Preserve admin-defined order from target.tourIds
  const byId = new Map(publishedTours.map((t) => [t.id, t]));
  const orderedTours = target.tourIds
    .map((id) => byId.get(id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  return {
    ...target,
    tourIds: orderedTours.map((t) => t.id),
    tourCount: orderedTours.length,
    publishedTourCount: orderedTours.length,
    tours: orderedTours,
  };
}

export async function createTourDestination(
  input: CreateTourDestinationInput,
  actorId?: string
): Promise<TourDestinationWithCounts> {
  const name = normalizeDestinationName(input?.name);
  if (!name) {
    throw new AppError("Destination name is required", 400);
  }
  if (name.length > 120) {
    throw new AppError("Destination name must be 120 characters or fewer", 400);
  }

  const rawSlug =
    typeof input?.slug === "string" && input.slug.trim()
      ? input.slug.trim().toLowerCase()
      : toDestinationSlug(name);

  if (!rawSlug || !SLUG_REGEX.test(rawSlug)) {
    throw new AppError(
      "Destination slug must contain only lowercase letters, numbers, and hyphens",
      400
    );
  }
  if (rawSlug.length > 120) {
    throw new AppError("Destination slug must be 120 characters or fewer", 400);
  }

  const description = normalizeTextField(input?.description, "Description", 5000);
  const seoTitle = normalizeTextField(input?.seoTitle, "SEO title", 160);
  const metaDescription = normalizeTextField(
    input?.metaDescription,
    "Meta description",
    320
  );
  const heroImage = validateHeroImage(input?.heroImage);
  const isPublished =
    typeof input?.isPublished === "boolean" ? input.isPublished : false;
  const tourIds = await validateTourIds(input?.tourIds);

  const current = await loadRegistry();
  const conflict = current.find((rec) => rec.slug === rawSlug);
  if (conflict) {
    throw new AppError(
      `Destination slug "${rawSlug}" is already in use`,
      409
    );
  }

  const now = new Date().toISOString();
  const created: TourDestinationRecord = {
    id: crypto.randomUUID(),
    name,
    slug: rawSlug,
    description,
    seoTitle,
    metaDescription,
    heroImage,
    isPublished,
    tourIds,
    createdAt: now,
    updatedAt: now,
  };

  await saveRegistry([...current, created], actorId);
  const [withCounts] = await attachTourCounts([created]);
  return withCounts;
}

export async function updateTourDestination(
  destinationId: string,
  input: UpdateTourDestinationInput,
  actorId?: string
): Promise<TourDestinationWithCounts> {
  const current = await loadRegistry();
  const idx = current.findIndex((rec) => rec.id === destinationId);
  if (idx === -1) {
    throw new AppError("Tour destination not found", 404);
  }

  const existing = current[idx];

  const name =
    input.name !== undefined
      ? normalizeDestinationName(input.name)
      : existing.name;
  if (!name) {
    throw new AppError("Destination name is required", 400);
  }
  if (name.length > 120) {
    throw new AppError("Destination name must be 120 characters or fewer", 400);
  }

  const slug =
    input.slug !== undefined
      ? String(input.slug || "")
          .trim()
          .toLowerCase()
      : existing.slug;
  if (!slug || !SLUG_REGEX.test(slug)) {
    throw new AppError(
      "Destination slug must contain only lowercase letters, numbers, and hyphens",
      400
    );
  }
  if (slug.length > 120) {
    throw new AppError("Destination slug must be 120 characters or fewer", 400);
  }

  const conflict = current.find((rec, i) => i !== idx && rec.slug === slug);
  if (conflict) {
    throw new AppError(`Destination slug "${slug}" is already in use`, 409);
  }

  const description =
    input.description !== undefined
      ? normalizeTextField(input.description, "Description", 5000)
      : existing.description;
  const seoTitle =
    input.seoTitle !== undefined
      ? normalizeTextField(input.seoTitle, "SEO title", 160)
      : existing.seoTitle;
  const metaDescription =
    input.metaDescription !== undefined
      ? normalizeTextField(input.metaDescription, "Meta description", 320)
      : existing.metaDescription;
  const heroImage =
    input.heroImage !== undefined
      ? validateHeroImage(input.heroImage)
      : existing.heroImage;
  const isPublished =
    input.isPublished !== undefined
      ? Boolean(input.isPublished)
      : existing.isPublished;
  const tourIds =
    input.tourIds !== undefined
      ? await validateTourIds(input.tourIds)
      : existing.tourIds;

  const updated: TourDestinationRecord = {
    ...existing,
    name,
    slug,
    description,
    seoTitle,
    metaDescription,
    heroImage,
    isPublished,
    tourIds,
    updatedAt: new Date().toISOString(),
  };

  const nextList = [...current];
  nextList[idx] = updated;
  await saveRegistry(nextList, actorId);
  const [withCounts] = await attachTourCounts([updated]);
  return withCounts;
}

export async function deleteTourDestination(
  destinationId: string,
  actorId?: string
): Promise<{ deleted: TourDestinationRecord }> {
  const current = await loadRegistry();
  const target = current.find((rec) => rec.id === destinationId);
  if (!target) {
    throw new AppError("Tour destination not found", 404);
  }

  const remaining = current.filter((rec) => rec.id !== destinationId);
  await saveRegistry(remaining, actorId);
  return { deleted: target };
}
