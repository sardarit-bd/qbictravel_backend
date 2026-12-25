import { prisma } from "../../lib/prisma.js";
import type { Prisma } from "../../../generated/prisma/client.js";
import type { ListOperatorPaymentsFilters } from "./operatorPaymentTypes.js";

export type PrismaTx = Prisma.TransactionClient;

const round2 = (value: number): number => Math.round(value * 100) / 100;

export const operatorPaymentInclude = {
  operator: {
    select: { id: true, name: true, isActive: true },
  },
  paidBy: {
    select: { id: true, name: true, email: true },
  },
  voidedBy: {
    select: { id: true, name: true, email: true },
  },
  allocations: {
    orderBy: { createdAt: "asc" as const },
    include: {
      booking: {
        select: {
          id: true,
          bookingNumber: true,
          status: true,
          currency: true,
          netPriceSnapshot: true,
          operatorPaymentStatus: true,
          service: { select: { id: true, name: true } },
        },
      },
    },
  },
} satisfies Prisma.OperatorPaymentInclude;

/**
 * Recomputes and persists Booking.operatorPaymentStatus from COMPLETED
 * OperatorPaymentAllocation records inside the active transaction.
 */
export const recalculateBookingOperatorPaymentStatus = async (
  tx: PrismaTx,
  bookingId: string
): Promise<{
  operatorPaymentStatus: "UNPAID" | "PARTIALLY_PAID" | "PAID";
  paidAmount: number;
  netCost: number | null;
  remainingAmount: number | null;
}> => {
  const booking = await tx.booking.findUnique({
    where: { id: bookingId },
    select: { id: true, netPriceSnapshot: true },
  });

  if (!booking) {
    throw new Error(`Booking ${bookingId} not found during status recalculation`);
  }

  const agg = await tx.operatorPaymentAllocation.aggregate({
    where: {
      bookingId,
      operatorPayment: { status: "COMPLETED" },
    },
    _sum: { amount: true },
  });

  const paidAmount = round2(Number(agg._sum.amount ?? 0));
  const netCost = booking.netPriceSnapshot !== null ? round2(Number(booking.netPriceSnapshot)) : null;

  let nextStatus: "UNPAID" | "PARTIALLY_PAID" | "PAID" = "UNPAID";
  if (paidAmount > 0) {
    if (netCost !== null && paidAmount >= netCost) {
      nextStatus = "PAID";
    } else {
      nextStatus = "PARTIALLY_PAID";
    }
  }

  await tx.booking.update({
    where: { id: bookingId },
    data: { operatorPaymentStatus: nextStatus },
  });

  const remainingAmount =
    netCost !== null ? Math.max(0, round2(netCost - paidAmount)) : null;

  return {
    operatorPaymentStatus: nextStatus,
    paidAmount,
    netCost,
    remainingAmount,
  };
};

export const listOperatorPayments = async (filters: ListOperatorPaymentsFilters) => {
  const where: Prisma.OperatorPaymentWhereInput = {
    ...(filters.operatorId ? { operatorId: filters.operatorId } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.method ? { method: { equals: filters.method, mode: "insensitive" } } : {}),
    ...(filters.from || filters.to
      ? {
          paymentDate: {
            ...(filters.from ? { gte: filters.from } : {}),
            ...(filters.to ? { lte: filters.to } : {}),
          },
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.operatorPayment.findMany({
      where,
      include: operatorPaymentInclude,
      orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
      skip: filters.skip,
      take: filters.limit,
    }),
    prisma.operatorPayment.count({ where }),
  ]);

  return { items, total };
};

export const findOperatorPaymentById = async (id: string) => {
  return prisma.operatorPayment.findUnique({
    where: { id },
    include: operatorPaymentInclude,
  });
};

export const findBookingOperatorPaymentDetails = async (bookingId: string) => {
  return prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      status: true,
      currency: true,
      netPriceSnapshot: true,
      operatorId: true,
      operatorPaymentStatus: true,
      service: { select: { id: true, name: true } },
      operator: { select: { id: true, name: true, isActive: true } },
      operatorPaymentAllocations: {
        orderBy: { createdAt: "desc" },
        include: {
          operatorPayment: {
            include: {
              operator: { select: { id: true, name: true } },
              paidBy: { select: { id: true, name: true, email: true } },
              voidedBy: { select: { id: true, name: true, email: true } },
            },
          },
        },
      },
    },
  });
};
