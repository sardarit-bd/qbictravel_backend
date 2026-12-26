import crypto from "node:crypto";
import { prisma } from "../../lib/prisma.js";
import AppError from "../../shared/utils/AppError.js";

export interface FaqRecord {
  id: string;
  question: string;
  answer: string;
  category?: string;
  isPublished: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateFaqInput {
  question: string;
  answer: string;
  category?: string;
  isPublished?: boolean;
}

export interface UpdateFaqInput {
  question?: string;
  answer?: string;
  category?: string;
  isPublished?: boolean;
  displayOrder?: number;
}

const SETTING_CATEGORY = "faq";
const SETTING_KEY = "faq_items_registry";

function parseFaqRegistry(raw: string | null | undefined): FaqRecord[] {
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
              typeof (item as Record<string, unknown>).question === "string" &&
              typeof (item as Record<string, unknown>).answer === "string"
          )
      )
      .map((item, idx) => ({
        id: String(item.id),
        question: String(item.question),
        answer: String(item.answer),
        category: typeof item.category === "string" ? item.category : "",
        isPublished: Boolean(item.isPublished),
        displayOrder:
          typeof item.displayOrder === "number" ? item.displayOrder : idx,
        createdAt:
          typeof item.createdAt === "string"
            ? item.createdAt
            : new Date().toISOString(),
        updatedAt:
          typeof item.updatedAt === "string"
            ? item.updatedAt
            : new Date().toISOString(),
      }))
      .sort((a, b) => a.displayOrder - b.displayOrder);
  } catch {
    return [];
  }
}

async function loadRegistry(): Promise<FaqRecord[]> {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: SETTING_KEY },
  });
  return parseFaqRegistry(setting?.value);
}

async function saveRegistry(items: FaqRecord[], actorId?: string): Promise<void> {
  const serialized = JSON.stringify(items);
  await prisma.systemSetting.upsert({
    where: { key: SETTING_KEY },
    create: {
      category: SETTING_CATEGORY,
      key: SETTING_KEY,
      value: serialized,
      description: "Centralized FAQ items managed via Admin FAQ Management.",
      ...(actorId ? { updatedById: actorId } : {}),
    },
    update: {
      value: serialized,
      ...(actorId ? { updatedById: actorId } : {}),
    },
  });
}

function validateText(
  raw: unknown,
  label: string,
  required: boolean,
  maxLength: number
): string {
  if (raw === undefined || raw === null) {
    if (required) throw new AppError(`${label} is required`, 400);
    return "";
  }
  if (typeof raw !== "string") {
    throw new AppError(`${label} must be a string`, 400);
  }
  const trimmed = raw.trim();
  if (required && !trimmed) {
    throw new AppError(`${label} cannot be empty`, 400);
  }
  if (trimmed.length > maxLength) {
    throw new AppError(`${label} must be ${maxLength} characters or fewer`, 400);
  }
  return trimmed;
}

export async function listPublicFaqs(): Promise<FaqRecord[]> {
  const all = await loadRegistry();
  return all
    .filter((item) => item.isPublished)
    .sort((a, b) => a.displayOrder - b.displayOrder);
}

export async function listAdminFaqs(): Promise<FaqRecord[]> {
  return loadRegistry();
}

export async function createFaq(
  input: CreateFaqInput,
  actorId?: string
): Promise<FaqRecord> {
  const question = validateText(input.question, "Question", true, 300);
  const answer = validateText(input.answer, "Answer", true, 4000);
  const category = validateText(input.category, "Category", false, 80);

  const current = await loadRegistry();
  const maxOrder = current.reduce(
    (max, item) => Math.max(max, item.displayOrder),
    -1
  );
  const now = new Date().toISOString();

  const created: FaqRecord = {
    id: crypto.randomUUID(),
    question,
    answer,
    category,
    isPublished: input.isPublished !== undefined ? Boolean(input.isPublished) : true,
    displayOrder: maxOrder + 1,
    createdAt: now,
    updatedAt: now,
  };

  await saveRegistry([...current, created], actorId);
  return created;
}

export async function updateFaq(
  faqId: string,
  input: UpdateFaqInput,
  actorId?: string
): Promise<FaqRecord> {
  const current = await loadRegistry();
  const idx = current.findIndex((item) => item.id === faqId);
  if (idx === -1) {
    throw new AppError("FAQ not found", 404);
  }

  const existing = current[idx];
  const updated: FaqRecord = {
    ...existing,
    question:
      input.question !== undefined
        ? validateText(input.question, "Question", true, 300)
        : existing.question,
    answer:
      input.answer !== undefined
        ? validateText(input.answer, "Answer", true, 4000)
        : existing.answer,
    category:
      input.category !== undefined
        ? validateText(input.category, "Category", false, 80)
        : existing.category,
    isPublished:
      input.isPublished !== undefined
        ? Boolean(input.isPublished)
        : existing.isPublished,
    displayOrder:
      typeof input.displayOrder === "number"
        ? input.displayOrder
        : existing.displayOrder,
    updatedAt: new Date().toISOString(),
  };

  const next = [...current];
  next[idx] = updated;
  await saveRegistry(next, actorId);
  return updated;
}

export async function toggleFaqPublish(
  faqId: string,
  isPublished: boolean,
  actorId?: string
): Promise<FaqRecord> {
  return updateFaq(faqId, { isPublished: Boolean(isPublished) }, actorId);
}

export async function deleteFaq(
  faqId: string,
  actorId?: string
): Promise<{ deleted: FaqRecord }> {
  const current = await loadRegistry();
  const target = current.find((item) => item.id === faqId);
  if (!target) {
    throw new AppError("FAQ not found", 404);
  }

  const remaining = current
    .filter((item) => item.id !== faqId)
    .map((item, idx) => ({ ...item, displayOrder: idx }));

  await saveRegistry(remaining, actorId);
  return { deleted: target };
}

export async function reorderFaqs(
  faqIds: string[],
  actorId?: string
): Promise<FaqRecord[]> {
  if (!Array.isArray(faqIds)) {
    throw new AppError("faqIds must be an array", 400);
  }

  const current = await loadRegistry();
  const orderMap = new Map<string, number>();
  faqIds.forEach((id, idx) => {
    if (typeof id === "string" && id.trim() && !orderMap.has(id.trim())) {
      orderMap.set(id.trim(), idx);
    }
  });

  const now = new Date().toISOString();
  const next = current
    .map((item) => {
      const nextOrder = orderMap.get(item.id);
      if (nextOrder === undefined) return item;
      return { ...item, displayOrder: nextOrder, updatedAt: now };
    })
    .sort((a, b) => a.displayOrder - b.displayOrder);

  await saveRegistry(next, actorId);
  return next;
}
