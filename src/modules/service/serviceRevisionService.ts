import { prisma } from "../../lib/prisma.js";
import AppError from "../../shared/utils/AppError.js";
import { seedGlobalPickupZones } from "../../scripts/seedGlobalPickupZones.js";
import { sanitizeServiceRichTextPayload } from "../../shared/utils/richTextSanitizer.js";
import { validatePickupAndTransferConfig } from "../../shared/utils/pickupTransferConfig.js";
import { updateServiceRecord } from "./serviceRepository.js";

export interface DraftRevisionValidationResult {
  isValid: boolean;
  errors: string[];
}

export const validateDraftRevisionData = (draftData: Record<string, any>): DraftRevisionValidationResult => {
  const errors: string[] = [];

  if (!draftData || typeof draftData !== "object") {
    return { isValid: false, errors: ["Draft data must be an object"] };
  }

  const name = typeof draftData.name === "string" ? draftData.name.trim() : "";
  if (name.length < 3) {
    errors.push("Tour name must be at least 3 characters");
  }

  if (Array.isArray(draftData.packages) && draftData.packages.length > 0) {
    for (let i = 0; i < draftData.packages.length; i++) {
      const pkg = draftData.packages[i];
      if (!pkg?.name || String(pkg.name).trim().length === 0) {
        errors.push(`Option #${i + 1} is missing a name`);
      }
      const price = Number(pkg?.sellingPrice);
      if (!Number.isFinite(price) || price < 0) {
        errors.push(`Option #${i + 1} has an invalid base price`);
      }
    }
  }

  const pickupErrors = validatePickupAndTransferConfig(draftData, { strictForPublish: true });
  errors.push(...pickupErrors);

  return { isValid: errors.length === 0, errors };
};

export const getOrCreateActiveRevision = async (serviceId: string, actorId?: string) => {
  const serviceIncludeBase = {
    packages: { orderBy: { sortOrder: "asc" as const } },
    timeSlots: { orderBy: { sortOrder: "asc" as const } },
    pickupZones: { orderBy: { sortOrder: "asc" as const } },
    pickupAssignments: { include: { pickupZone: true }, orderBy: { sortOrder: "asc" as const } },
    availability: { orderBy: { date: "asc" as const } },
  };

  let service: any;
  try {
    service = await prisma.service.findUnique({
      where: { id: serviceId },
      include: {
        pricing: true,
        ...serviceIncludeBase,
      },
    });
  } catch (err: any) {
    // Graceful fallback when ServicePricing.netPrice migration has not yet been applied
    if (err?.code === "P2022") {
      service = await prisma.service.findUnique({
        where: { id: serviceId },
        include: {
          pricing: {
            select: {
              id: true,
              serviceId: true,
              currency: true,
              basePrice: true,
              discountedPrice: true,
              taxRate: true,
              validFrom: true,
              validTo: true,
            },
          },
          ...serviceIncludeBase,
        },
      });
    } else {
      throw err;
    }
  }

  if (!service) {
    throw new AppError("Service not found", 404);
  }

  const existingActive = await prisma.serviceDraftRevision.findFirst({
    where: { serviceId, status: "ACTIVE" },
    orderBy: { updatedAt: "desc" },
  });

  if (existingActive) {
    if (existingActive.baseServiceVersion === service.version) {
      return existingActive;
    }
    // Live service advanced past this stale draft's baseServiceVersion;
    // mark the stale draft DISCARDED so reloading/opening initializes from the live version
    // without breaking optimistic concurrency checks on in-flight editors.
    await prisma.serviceDraftRevision.update({
      where: { id: existingActive.id },
      data: {
        status: "DISCARDED",
        updatedById: actorId ?? null,
      },
    });
  }

  const initialSnapshot = {
    name: service.name,
    description: service.description,
    type: service.type,
    pricingType: service.pricingType,
    providerName: service.providerName,
    providerId: service.providerId,
    metadata: service.metadata ?? {},
    pricing: service.pricing[0]
      ? {
          currency: service.pricing[0].currency,
          basePrice: Number(service.pricing[0].basePrice),
          discountedPrice:
            service.pricing[0].discountedPrice != null
              ? Number(service.pricing[0].discountedPrice)
              : null,
          netPrice:
            service.pricing[0].netPrice != null
              ? Number(service.pricing[0].netPrice)
              : null,
          netPriceChild:
            service.pricing[0].netPriceChild != null
              ? Number(service.pricing[0].netPriceChild)
              : null,
          taxRate: Number(service.pricing[0].taxRate),
        }
      : undefined,
    availability: service.availability.map((a: any) => ({
      date: a.date.toISOString().slice(0, 10),
      isAvailable: a.isAvailable,
      capacity: a.capacity,
    })),
    packages: service.packages.map((p: any) => {
      const weights =
        service.metadata && typeof service.metadata === "object" && !Array.isArray(service.metadata)
          ? (service.metadata as Record<string, any>).jetskiModelWeights
          : undefined;
      const weightVal = weights && typeof weights === "object" ? Number(weights[p.id]) : NaN;
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        durationMinutes: p.durationMinutes,
        boatSize: p.boatSize,
        minPax: p.minPax,
        maxCapacity: p.maxCapacity,
        ...(Number.isFinite(weightVal) && weightVal > 0 ? { maxWeightKg: weightVal } : {}),
        sellingPrice: Number(p.sellingPrice),
        netPrice: p.netPrice != null ? Number(p.netPrice) : null,
        netPriceChild: p.netPriceChild != null ? Number(p.netPriceChild) : null,
        currency: p.currency,
        isActive: p.isActive,
        sortOrder: p.sortOrder,
      };
    }),
    timeSlots: service.timeSlots.map((s: any) => ({
      id: s.id,
      name: s.name,
      departureTime: s.departureTime,
      capacity: s.capacity,
      isActive: s.isActive,
      sortOrder: s.sortOrder,
    })),
    pickupZones: service.pickupZones.map((z: any) => ({
      id: z.id,
      zoneName: z.zoneName,
      description: z.description,
      morningPickupTime: z.morningPickupTime,
      afternoonPickupTime: z.afternoonPickupTime,
      hasPrivateTransfer: z.hasPrivateTransfer,
      privateTransferCharge: z.privateTransferCharge != null ? Number(z.privateTransferCharge) : null,
      surchargeAmount: Number(z.surchargeAmount),
      surchargeUnit: z.surchargeUnit,
      currency: z.currency,
      isActive: z.isActive,
      sortOrder: z.sortOrder,
    })),
    pickupAssignments: service.pickupAssignments.map((a: any) => ({
      pickupZoneId: a.pickupZoneId,
      morningPickupTimeOverride: a.morningPickupTimeOverride,
      afternoonPickupTimeOverride: a.afternoonPickupTimeOverride,
      surchargeOverride: a.surchargeOverride != null ? Number(a.surchargeOverride) : null,
      privateTransferChargeOverride:
        a.privateTransferChargeOverride != null ? Number(a.privateTransferChargeOverride) : null,
      isActive: a.isActive,
      sortOrder: a.sortOrder,
    })),
  };

  return prisma.serviceDraftRevision.create({
    data: {
      serviceId,
      draftData: initialSnapshot as any,
      version: 1,
      baseServiceVersion: service.version,
      status: "ACTIVE",
      createdById: actorId ?? null,
      updatedById: actorId ?? null,
    },
  });
};

export const saveDraftRevision = async (
  serviceId: string,
  revisionId: string,
  input: {
    draftData: Record<string, any>;
    expectedVersion: number;
    actorId?: string;
  }
) => {
  const revision = await prisma.serviceDraftRevision.findFirst({
    where: { id: revisionId, serviceId },
  });

  if (!revision) {
    throw new AppError("Draft revision not found", 404);
  }

  if (revision.status !== "ACTIVE") {
    throw new AppError(`Draft revision is ${revision.status} and cannot be edited`, 409);
  }

  if (revision.version !== input.expectedVersion) {
    const err = new AppError(
      `Revision version conflict: expected ${input.expectedVersion}, current is ${revision.version}`,
      409
    );
    (err as any).latestRevision = revision;
    throw err;
  }

  const sanitizedDraftData = sanitizeServiceRichTextPayload(input.draftData || {});
  const draftPickupErrors = validatePickupAndTransferConfig(sanitizedDraftData, {
    strictForPublish: false,
  });
  if (draftPickupErrors.length > 0) {
    throw new AppError(`Invalid pickup/transfer configuration: ${draftPickupErrors.join("; ")}`, 400);
  }

  return prisma.serviceDraftRevision.update({
    where: { id: revisionId },
    data: {
      draftData: sanitizedDraftData as any,
      version: { increment: 1 },
      updatedById: input.actorId ?? null,
    },
  });
};

export const discardDraftRevision = async (
  serviceId: string,
  revisionId: string,
  actorId?: string
) => {
  const revision = await prisma.serviceDraftRevision.findFirst({
    where: { id: revisionId, serviceId },
  });

  if (!revision) {
    throw new AppError("Draft revision not found", 404);
  }

  return prisma.serviceDraftRevision.update({
    where: { id: revisionId },
    data: {
      status: "DISCARDED",
      updatedById: actorId ?? null,
    },
  });
};

export const publishDraftRevision = async (
  serviceId: string,
  revisionId: string,
  input: {
    expectedVersion?: number;
    expectedServiceVersion?: number;
    actorId?: string;
  }
) => {
  const revision = await prisma.serviceDraftRevision.findFirst({
    where: { id: revisionId, serviceId },
  });

  if (!revision) {
    throw new AppError("Draft revision not found", 404);
  }

  if (revision.status !== "ACTIVE") {
    throw new AppError(`Draft revision is ${revision.status} and cannot be published`, 409);
  }

  if (input.expectedVersion !== undefined && revision.version !== input.expectedVersion) {
    throw new AppError(
      `Revision version conflict: expected ${input.expectedVersion}, current is ${revision.version}`,
      409
    );
  }

  const draftData = sanitizeServiceRichTextPayload(
    (revision.draftData || {}) as Record<string, any>
  );
  const validation = validateDraftRevisionData(draftData);
  if (!validation.isValid) {
    throw new AppError(`Draft revision failed validation: ${validation.errors.join("; ")}`, 400);
  }

  const updatedService = await updateServiceRecord(serviceId, {
    name: draftData.name,
    description: draftData.description,
    type: draftData.type,
    status: "PUBLISHED",
    pricingType: draftData.pricingType,
    providerName: draftData.providerName,
    providerId: draftData.providerId,
    metadata: draftData.metadata,
    pricing: draftData.pricing,
    availability: draftData.availability,
    packages: draftData.packages,
    timeSlots: draftData.timeSlots,
    pickupZones: draftData.pickupZones,
    expectedVersion: input.expectedServiceVersion ?? revision.baseServiceVersion,
    updatedById: input.actorId,
  });

  if (Array.isArray(draftData.pickupAssignments)) {
    await setServicePickupAssignments(serviceId, draftData.pickupAssignments);
  }

  await prisma.serviceDraftRevision.update({
    where: { id: revisionId },
    data: {
      status: "APPLIED",
      updatedById: input.actorId ?? null,
    },
  });

  return updatedService;
};

export const archiveService = async (serviceId: string, actorId?: string) => {
  const existing = await prisma.service.findUnique({ where: { id: serviceId } });
  if (!existing) {
    throw new AppError("Service not found", 404);
  }

  return prisma.service.update({
    where: { id: serviceId },
    data: {
      archivedAt: new Date(),
      updatedById: actorId ?? null,
    },
  });
};

export const restoreService = async (serviceId: string, actorId?: string) => {
  const existing = await prisma.service.findUnique({ where: { id: serviceId } });
  if (!existing) {
    throw new AppError("Service not found", 404);
  }

  return prisma.service.update({
    where: { id: serviceId },
    data: {
      archivedAt: null,
      updatedById: actorId ?? null,
    },
  });
};

export interface PickupAssignmentInput {
  pickupZoneId: string;
  morningPickupTimeOverride?: string | null;
  afternoonPickupTimeOverride?: string | null;
  surchargeOverride?: number | null;
  privateTransferChargeOverride?: number | null;
  isActive?: boolean;
  sortOrder?: number;
}

export interface GlobalPickupZoneInput {
  zoneName: string;
  description?: string | null;
  operatorName?: string | null;
  morningPickupTime?: string | null;
  afternoonPickupTime?: string | null;
  morningPierArrival?: string | null;
  afternoonPierArrival?: string | null;
  hasPrivateTransfer?: boolean;
  privateTransferCharge?: number | null;
  surchargeAmount?: number;
  surchargeUnit?: "PER_BOOKING" | "PER_VEHICLE" | "PER_PERSON";
  currency?: string;
  isActive?: boolean;
  sortOrder?: number;
}

export const listGlobalPickupZones = async (includeInactive = false) => {
  return prisma.pickupZone.findMany({
    where: {
      serviceId: null,
      ...(includeInactive ? {} : { isActive: true }),
    },
    orderBy: [{ sortOrder: "asc" }, { zoneName: "asc" }],
  });
};

export const createGlobalPickupZone = async (input: GlobalPickupZoneInput) => {
  const zoneName = input.zoneName?.trim();
  if (!zoneName) {
    throw new AppError("zoneName is required", 400);
  }

  let nextSortOrder = input.sortOrder;
  if (nextSortOrder === undefined) {
    const existingCount = await prisma.pickupZone.count({ where: { serviceId: null } });
    nextSortOrder = existingCount;
  }

  return prisma.pickupZone.create({
    data: {
      serviceId: null,
      zoneName,
      description: input.description ?? null,
      operatorName: input.operatorName ?? "Sunrise Jetski Safari",
      morningPickupTime: input.morningPickupTime ?? null,
      afternoonPickupTime: input.afternoonPickupTime ?? null,
      morningPierArrival: input.morningPierArrival ?? "09:00 AM",
      afternoonPierArrival: input.afternoonPierArrival ?? "01:00 PM",
      hasPrivateTransfer: Boolean(input.hasPrivateTransfer),
      privateTransferCharge: input.privateTransferCharge ?? null,
      surchargeAmount: input.surchargeAmount ?? 0,
      surchargeUnit: input.surchargeUnit ?? "PER_BOOKING",
      currency: input.currency ?? "THB",
      isActive: input.isActive ?? true,
      sortOrder: nextSortOrder,
    },
  });
};

export const updateGlobalPickupZone = async (
  zoneId: string,
  input: Partial<GlobalPickupZoneInput>
) => {
  const existing = await prisma.pickupZone.findFirst({
    where: { id: zoneId, serviceId: null },
  });
  if (!existing) {
    throw new AppError("Global pickup zone not found", 404);
  }

  const data: Record<string, unknown> = {};
  if (input.zoneName !== undefined) {
    const trimmed = input.zoneName.trim();
    if (!trimmed) throw new AppError("zoneName cannot be empty", 400);
    data.zoneName = trimmed;
  }
  if (input.description !== undefined) data.description = input.description;
  if (input.operatorName !== undefined) data.operatorName = input.operatorName;
  if (input.morningPickupTime !== undefined) data.morningPickupTime = input.morningPickupTime;
  if (input.afternoonPickupTime !== undefined) data.afternoonPickupTime = input.afternoonPickupTime;
  if (input.morningPierArrival !== undefined) data.morningPierArrival = input.morningPierArrival;
  if (input.afternoonPierArrival !== undefined) data.afternoonPierArrival = input.afternoonPierArrival;
  if (input.hasPrivateTransfer !== undefined) data.hasPrivateTransfer = Boolean(input.hasPrivateTransfer);
  if (input.privateTransferCharge !== undefined) data.privateTransferCharge = input.privateTransferCharge;
  if (input.surchargeAmount !== undefined) data.surchargeAmount = input.surchargeAmount;
  if (input.surchargeUnit !== undefined) data.surchargeUnit = input.surchargeUnit;
  if (input.currency !== undefined) data.currency = input.currency;
  if (input.isActive !== undefined) data.isActive = Boolean(input.isActive);
  if (input.sortOrder !== undefined) data.sortOrder = input.sortOrder;

  return prisma.pickupZone.update({
    where: { id: zoneId },
    data: data as any,
  });
};

export const reorderGlobalPickupZones = async (orderedIds: string[]) => {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    throw new AppError("orderedIds must be a non-empty array", 400);
  }

  return prisma.$transaction(async (tx) => {
    for (let i = 0; i < orderedIds.length; i++) {
      await tx.pickupZone.updateMany({
        where: { id: orderedIds[i], serviceId: null },
        data: { sortOrder: i },
      });
    }
    return tx.pickupZone.findMany({
      where: { serviceId: null },
      orderBy: [{ sortOrder: "asc" }, { zoneName: "asc" }],
    });
  });
};

export const restoreDefaultGlobalPickupZones = async () => {
  const summary = await seedGlobalPickupZones();
  const zones = await listGlobalPickupZones(true);
  return { summary, zones };
};

export const setServicePickupAssignments = async (
  serviceId: string,
  assignments: PickupAssignmentInput[]
) => {
  const service = await prisma.service.findUnique({ where: { id: serviceId }, select: { id: true } });
  if (!service) {
    throw new AppError("Service not found", 404);
  }

  return prisma.$transaction(async (tx) => {
    const incomingZoneIds = new Set(assignments.map((a) => a.pickupZoneId));

    // Remove assignments no longer in list
    await tx.servicePickupZoneAssignment.deleteMany({
      where: {
        serviceId,
        pickupZoneId: { notIn: Array.from(incomingZoneIds) },
      },
    });

    const results = [];
    for (let i = 0; i < assignments.length; i++) {
      const a = assignments[i];
      const upserted = await tx.servicePickupZoneAssignment.upsert({
        where: {
          serviceId_pickupZoneId: {
            serviceId,
            pickupZoneId: a.pickupZoneId,
          },
        },
        update: {
          morningPickupTimeOverride: a.morningPickupTimeOverride ?? null,
          afternoonPickupTimeOverride: a.afternoonPickupTimeOverride ?? null,
          surchargeOverride: a.surchargeOverride ?? null,
          privateTransferChargeOverride: a.privateTransferChargeOverride ?? null,
          isActive: a.isActive ?? true,
          sortOrder: a.sortOrder ?? i,
        },
        create: {
          serviceId,
          pickupZoneId: a.pickupZoneId,
          morningPickupTimeOverride: a.morningPickupTimeOverride ?? null,
          afternoonPickupTimeOverride: a.afternoonPickupTimeOverride ?? null,
          surchargeOverride: a.surchargeOverride ?? null,
          privateTransferChargeOverride: a.privateTransferChargeOverride ?? null,
          isActive: a.isActive ?? true,
          sortOrder: a.sortOrder ?? i,
        },
        include: { pickupZone: true },
      });
      results.push(upserted);
    }

    return results;
  });
};
