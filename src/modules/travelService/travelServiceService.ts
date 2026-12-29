import crypto from "node:crypto";
import { prisma } from "../../lib/prisma.js";
import AppError from "../../shared/utils/AppError.js";

export const ALLOWED_TRAVEL_SERVICE_ICONS = [
  "hotel",
  "car",
  "plane",
  "ship",
  "train",
  "compass",
  "briefcase",
  "globe",
  "map-pin",
  "ticket",
] as const;

export type TravelServiceIconKey = (typeof ALLOWED_TRAVEL_SERVICE_ICONS)[number];

const ALLOWED_ICON_SET = new Set<string>(ALLOWED_TRAVEL_SERVICE_ICONS);

export interface TravelServiceRecord {
  id: string;
  title: string;
  provider: string;
  description: string;
  href: string;
  icon: TravelServiceIconKey;
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTravelServiceInput {
  title: string;
  provider: string;
  description?: string;
  href: string;
  icon?: string;
  displayOrder?: number;
  isActive?: boolean;
}

export interface UpdateTravelServiceInput {
  title?: string;
  provider?: string;
  description?: string;
  href?: string;
  icon?: string;
  displayOrder?: number;
  isActive?: boolean;
}

export const TRAVEL_SERVICES_CATEGORY = "travel_services";
export const TRAVEL_SERVICES_KEY = "travel_services_registry";

const normalizeIcon = (raw?: string | null): TravelServiceIconKey => {
  const cleaned = String(raw || "").trim().toLowerCase();
  if (ALLOWED_ICON_SET.has(cleaned)) {
    return cleaned as TravelServiceIconKey;
  }
  return "globe";
};

export const validateExternalUrl = (rawUrl: string): string => {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    throw new AppError("External URL is required", 400);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError("External URL must be a valid HTTP or HTTPS URL", 400);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError("External URL must use http:// or https://", 400);
  }
  return trimmed;
};

const buildDefaultTravelServices = (): TravelServiceRecord[] => {
  const now = new Date().toISOString();
  return [
    {
      id: "default-hotels-flights",
      title: "Hotels & Flights",
      provider: "Trip.com",
      description: "Book hotels, flights & stays worldwide",
      href: "https://www.trip.com/t/vKM1Lhak6X2",
      icon: "hotel",
      displayOrder: 1,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "default-ferries-transfers",
      title: "Ferries & Transfers",
      provider: "12Go",
      description: "Taxis, ferries & seamless airport transit",
      href: "https://qblc-travel.12go.asia/en",
      icon: "car",
      displayOrder: 2,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
};

function parseRegistry(raw: string | null | undefined): TravelServiceRecord[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(
            item &&
              typeof item === "object" &&
              typeof (item as Record<string, unknown>).id === "string" &&
              typeof (item as Record<string, unknown>).title === "string" &&
              typeof (item as Record<string, unknown>).href === "string",
          ),
      )
      .map((item, idx) => ({
        id: String(item.id),
        title: String(item.title),
        provider: typeof item.provider === "string" ? item.provider : "",
        description: typeof item.description === "string" ? item.description : "",
        href: String(item.href),
        icon: normalizeIcon(typeof item.icon === "string" ? item.icon : "globe"),
        displayOrder:
          typeof item.displayOrder === "number" && Number.isFinite(item.displayOrder)
            ? item.displayOrder
            : idx + 1,
        isActive: typeof item.isActive === "boolean" ? item.isActive : true,
        createdAt:
          typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
        updatedAt:
          typeof item.updatedAt === "string" ? item.updatedAt : new Date().toISOString(),
      }))
      .sort((a, b) => a.displayOrder - b.displayOrder);
  } catch {
    return [];
  }
}

async function persistRegistry(
  items: TravelServiceRecord[],
  updatedById?: string,
): Promise<void> {
  const sorted = [...items].sort((a, b) => a.displayOrder - b.displayOrder);
  await prisma.systemSetting.upsert({
    where: {
      key: TRAVEL_SERVICES_KEY,
    },
    create: {
      category: TRAVEL_SERVICES_CATEGORY,
      key: TRAVEL_SERVICES_KEY,
      value: JSON.stringify(sorted),
      isSecret: false,
      updatedById: updatedById ?? null,
    },
    update: {
      value: JSON.stringify(sorted),
      updatedById: updatedById ?? null,
    },
  });
}

/**
 * Loads the Travel Services registry.
 * Initializes with the 2 existing default services ONLY when the SystemSetting row
 * does not exist yet. An existing empty registry ("[]") remains empty.
 */
async function loadOrInitializeRegistry(): Promise<TravelServiceRecord[]> {
  const existing = await prisma.systemSetting.findUnique({
    where: {
      key: TRAVEL_SERVICES_KEY,
    },
  });

  if (!existing) {
    const defaults = buildDefaultTravelServices();
    await persistRegistry(defaults);
    return defaults;
  }

  return parseRegistry(existing.value);
}

export const listPublicTravelServices = async (): Promise<TravelServiceRecord[]> => {
  const items = await loadOrInitializeRegistry();
  return items
    .filter((item) => item.isActive)
    .sort((a, b) => a.displayOrder - b.displayOrder);
};

export const listAdminTravelServices = async (): Promise<TravelServiceRecord[]> => {
  return loadOrInitializeRegistry();
};

export const createTravelService = async (
  input: CreateTravelServiceInput,
  adminUserId?: string,
): Promise<TravelServiceRecord> => {
  const title = String(input.title || "").trim();
  const provider = String(input.provider || "").trim();
  const description = String(input.description || "").trim();

  if (!title) throw new AppError("Service name is required", 400);
  if (title.length > 100) throw new AppError("Service name cannot exceed 100 characters", 400);
  if (!provider) throw new AppError("Provider name is required", 400);
  if (provider.length > 80) throw new AppError("Provider name cannot exceed 80 characters", 400);
  if (description.length > 240) {
    throw new AppError("Short description cannot exceed 240 characters", 400);
  }

  const href = validateExternalUrl(input.href);
  const icon = normalizeIcon(input.icon);
  const items = await loadOrInitializeRegistry();

  const maxOrder = items.reduce((max, item) => Math.max(max, item.displayOrder), 0);
  const displayOrder =
    typeof input.displayOrder === "number" && Number.isFinite(input.displayOrder)
      ? Math.max(1, Math.floor(input.displayOrder))
      : maxOrder + 1;

  const now = new Date().toISOString();
  const created: TravelServiceRecord = {
    id: crypto.randomUUID(),
    title,
    provider,
    description,
    href,
    icon,
    displayOrder,
    isActive: typeof input.isActive === "boolean" ? input.isActive : true,
    createdAt: now,
    updatedAt: now,
  };

  const next = [...items, created];
  await persistRegistry(next, adminUserId);
  return created;
};

export const updateTravelService = async (
  id: string,
  input: UpdateTravelServiceInput,
  adminUserId?: string,
): Promise<TravelServiceRecord> => {
  const items = await loadOrInitializeRegistry();
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) {
    throw new AppError("Travel service not found", 404);
  }

  const current = items[index]!;
  const nextTitle =
    input.title !== undefined ? String(input.title).trim() : current.title;
  const nextProvider =
    input.provider !== undefined ? String(input.provider).trim() : current.provider;
  const nextDescription =
    input.description !== undefined ? String(input.description).trim() : current.description;

  if (!nextTitle) throw new AppError("Service name is required", 400);
  if (nextTitle.length > 100) throw new AppError("Service name cannot exceed 100 characters", 400);
  if (!nextProvider) throw new AppError("Provider name is required", 400);
  if (nextProvider.length > 80) {
    throw new AppError("Provider name cannot exceed 80 characters", 400);
  }
  if (nextDescription.length > 240) {
    throw new AppError("Short description cannot exceed 240 characters", 400);
  }

  const nextHref = input.href !== undefined ? validateExternalUrl(input.href) : current.href;
  const nextIcon = input.icon !== undefined ? normalizeIcon(input.icon) : current.icon;
  const nextOrder =
    input.displayOrder !== undefined && Number.isFinite(input.displayOrder)
      ? Math.max(1, Math.floor(input.displayOrder))
      : current.displayOrder;
  const nextActive =
    typeof input.isActive === "boolean" ? input.isActive : current.isActive;

  const updated: TravelServiceRecord = {
    ...current,
    title: nextTitle,
    provider: nextProvider,
    description: nextDescription,
    href: nextHref,
    icon: nextIcon,
    displayOrder: nextOrder,
    isActive: nextActive,
    updatedAt: new Date().toISOString(),
  };

  const next = [...items];
  next[index] = updated;
  await persistRegistry(next, adminUserId);
  return updated;
};

export const deleteTravelService = async (
  id: string,
  adminUserId?: string,
): Promise<{ id: string }> => {
  const items = await loadOrInitializeRegistry();
  const exists = items.some((item) => item.id === id);
  if (!exists) {
    throw new AppError("Travel service not found", 404);
  }

  const remaining = items.filter((item) => item.id !== id);
  await persistRegistry(remaining, adminUserId);
  return { id };
};
