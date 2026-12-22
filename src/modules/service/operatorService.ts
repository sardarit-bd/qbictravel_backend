import { prisma } from "../../lib/prisma.js";
import AppError from "../../shared/utils/AppError.js";

export interface OperatorRecord {
  id: string;
  name: string;
  contactEmail: string | null;
  contactPhone: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateOperatorInput {
  name: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  notes?: string | null;
  isActive?: boolean;
}

export interface UpdateOperatorInput {
  name?: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  notes?: string | null;
  isActive?: boolean;
}

export async function listOperators(includeInactive = true): Promise<OperatorRecord[]> {
  try {
    return await prisma.operator.findMany({
      where: includeInactive ? undefined : { isActive: true },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    });
  } catch (err: any) {
    if (err?.code === "P2021") {
      return [];
    }
    throw err;
  }
}

export async function createOperator(input: CreateOperatorInput): Promise<OperatorRecord> {
  const name = String(input.name || "").trim();
  if (!name) {
    throw new AppError("Operator name is required", 400);
  }

  const existing = await prisma.operator.findFirst({
    where: { name: { equals: name, mode: "insensitive" } },
  });
  if (existing) {
    throw new AppError("An operator with this name already exists", 409);
  }

  return prisma.operator.create({
    data: {
      name,
      contactEmail: input.contactEmail?.trim() || null,
      contactPhone: input.contactPhone?.trim() || null,
      notes: input.notes?.trim() || null,
      isActive: input.isActive ?? true,
    },
  });
}

export async function updateOperator(
  id: string,
  input: UpdateOperatorInput
): Promise<OperatorRecord> {
  const existing = await prisma.operator.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError("Operator not found", 404);
  }

  const nextName = input.name !== undefined ? String(input.name).trim() : undefined;
  if (nextName !== undefined && !nextName) {
    throw new AppError("Operator name cannot be empty", 400);
  }

  if (nextName && nextName.toLowerCase() !== existing.name.toLowerCase()) {
    const duplicate = await prisma.operator.findFirst({
      where: {
        name: { equals: nextName, mode: "insensitive" },
        NOT: { id },
      },
    });
    if (duplicate) {
      throw new AppError("An operator with this name already exists", 409);
    }
  }

  return prisma.operator.update({
    where: { id },
    data: {
      ...(nextName !== undefined ? { name: nextName } : {}),
      ...(input.contactEmail !== undefined
        ? { contactEmail: input.contactEmail?.trim() || null }
        : {}),
      ...(input.contactPhone !== undefined
        ? { contactPhone: input.contactPhone?.trim() || null }
        : {}),
      ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
      ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {}),
    },
  });
}

export async function deleteOperator(id: string): Promise<{ id: string; deleted: boolean }> {
  const existing = await prisma.operator.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError("Operator not found", 404);
  }

  await prisma.operator.delete({ where: { id } });
  return { id, deleted: true };
}
