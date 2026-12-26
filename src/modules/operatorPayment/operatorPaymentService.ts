import { prisma } from "../../lib/prisma.js";
import AppError from "../../shared/utils/AppError.js";
import logger from "../../shared/logger/logger.js";
import { parseEnumQuery, parsePagination, parseUuidQuery } from "../../shared/utils/pagination.js";
import * as repo from "./operatorPaymentRepository.js";
import type {
  CreateOperatorPaymentInput,
  OperatorPaymentActor,
} from "./operatorPaymentTypes.js";

const round2 = (value: number): number => Math.round(value * 100) / 100;

const OPERATOR_PAYMENT_STATUSES = ["COMPLETED", "VOIDED"] as const;

export const assignOperatorToBooking = async (
  bookingId: string,
  operatorId: string | null,
  actor: OperatorPaymentActor
) => {
  return prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        operatorId: true,
        netPriceSnapshot: true,
        operatorPaymentStatus: true,
      },
    });

    if (!booking) {
      throw new AppError("Booking not found", 404);
    }

    // Prevent changing/removing operator if COMPLETED payments already exist for a different operator
    if (booking.operatorId && booking.operatorId !== operatorId) {
      const completedPaymentsCount = await tx.operatorPaymentAllocation.count({
        where: {
          bookingId,
          operatorPayment: { status: "COMPLETED" },
        },
      });
      if (completedPaymentsCount > 0) {
        throw new AppError(
          "Cannot change or remove operator while completed operator payments exist for this booking. Void existing payments first.",
          409
        );
      }
    }

    let targetOperator: { id: string; name: string; isActive: boolean } | null = null;
    if (operatorId !== null) {
      targetOperator = await tx.operator.findUnique({
        where: { id: operatorId },
        select: { id: true, name: true, isActive: true },
      });
      if (!targetOperator) {
        throw new AppError("Operator not found", 404);
      }
      if (!targetOperator.isActive) {
        throw new AppError("Cannot assign an inactive operator to a booking", 400);
      }
    }

    const updated = await tx.booking.update({
      where: { id: bookingId },
      data: { operatorId },
      select: {
        id: true,
        operatorId: true,
        netPriceSnapshot: true,
        operatorPaymentStatus: true,
        operator: { select: { id: true, name: true, isActive: true } },
      },
    });

    const action =
      operatorId === null
        ? "OPERATOR_REMOVED"
        : booking.operatorId === null
          ? "OPERATOR_ASSIGNED"
          : "OPERATOR_CHANGED";

    await tx.bookingHistory.create({
      data: {
        bookingId,
        actorId: actor.id,
        actorRole: actor.role,
        action,
        changes: {
          operatorId: { from: booking.operatorId, to: operatorId },
        },
      },
    });

    logger.info(
      { bookingId, action, fromOperatorId: booking.operatorId, toOperatorId: operatorId, actorId: actor.id },
      "Booking operator assignment updated"
    );

    return updated;
  });
};

export const assignOperatorToService = async (
  serviceId: string,
  operatorId: string | null,
  actor: OperatorPaymentActor
) => {
  const service = await prisma.service.findUnique({
    where: { id: serviceId },
    select: { id: true, name: true, operatorId: true },
  });

  if (!service) {
    throw new AppError("Service not found", 404);
  }

  if (operatorId !== null) {
    const operator = await prisma.operator.findUnique({
      where: { id: operatorId },
      select: { id: true, isActive: true },
    });
    if (!operator) {
      throw new AppError("Operator not found", 404);
    }
    if (!operator.isActive) {
      throw new AppError("Cannot assign an inactive operator to a service", 400);
    }
  }

  const updated = await prisma.service.update({
    where: { id: serviceId },
    data: { operatorId },
    select: {
      id: true,
      name: true,
      operatorId: true,
      providerId: true,
      providerName: true,
      operator: { select: { id: true, name: true, isActive: true } },
    },
  });

  logger.info(
    { serviceId, fromOperatorId: service.operatorId, toOperatorId: operatorId, actorId: actor.id },
    "Service operator assignment updated"
  );

  return updated;
};

export const recordOperatorPayment = async (
  input: CreateOperatorPaymentInput,
  actor: OperatorPaymentActor
) => {
  const paymentAmount = round2(Number(input.amount));
  if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
    throw new AppError("Payment amount must be greater than zero", 400);
  }

  if (!Array.isArray(input.allocations) || input.allocations.length === 0) {
    throw new AppError("At least one booking allocation is required", 400);
  }

  // Check duplicate bookingIds & positive amounts
  const seenBookingIds = new Set<string>();
  let allocationSum = 0;
  const normalizedAllocations = input.allocations.map((alloc) => {
    const amt = round2(Number(alloc.amount));
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new AppError(`Allocation amount for booking ${alloc.bookingId} must be greater than zero`, 400);
    }
    if (seenBookingIds.has(alloc.bookingId)) {
      throw new AppError(`Duplicate allocation for booking ${alloc.bookingId}`, 400);
    }
    seenBookingIds.add(alloc.bookingId);
    allocationSum = round2(allocationSum + amt);
    return { bookingId: alloc.bookingId, amount: amt };
  });

  if (allocationSum !== paymentAmount) {
    throw new AppError(
      `Total allocations (${allocationSum.toFixed(2)}) must equal payment amount (${paymentAmount.toFixed(2)})`,
      400
    );
  }

  const paymentDate = new Date(input.paymentDate);
  if (Number.isNaN(paymentDate.getTime())) {
    throw new AppError("Invalid paymentDate", 400);
  }

  // Serializable transaction prevents concurrent overpayment race conditions
  return prisma.$transaction(
    async (tx) => {
      const operator = await tx.operator.findUnique({
        where: { id: input.operatorId },
        select: { id: true, name: true, isActive: true },
      });

      if (!operator) {
        throw new AppError("Operator not found", 404);
      }
      if (!operator.isActive) {
        throw new AppError("Cannot record payment for an inactive operator", 400);
      }

      const bookingIds = normalizedAllocations.map((a) => a.bookingId);
      const bookings = await tx.booking.findMany({
        where: { id: { in: bookingIds } },
        select: {
          id: true,
          operatorId: true,
          currency: true,
          netPriceSnapshot: true,
          operatorPaymentStatus: true,
        },
      });

      const bookingMap = new Map(bookings.map((b) => [b.id, b]));
      const expectedCurrency = (input.currency || bookings[0]?.currency || "THB").toUpperCase();

      for (const alloc of normalizedAllocations) {
        const booking = bookingMap.get(alloc.bookingId);
        if (!booking) {
          throw new AppError(`Booking ${alloc.bookingId} not found`, 404);
        }
        if (!booking.operatorId) {
          throw new AppError(
            `Booking ${booking.id} does not have an assigned operator. Assign an operator before recording payment.`,
            400
          );
        }
        if (booking.operatorId !== input.operatorId) {
          throw new AppError(
            `Booking ${booking.id} belongs to a different operator. Cross-operator batch allocations are not allowed.`,
            400
          );
        }
        if ((booking.currency || "THB").toUpperCase() !== expectedCurrency) {
          throw new AppError(
            `Currency mismatch for booking ${booking.id}: expected ${expectedCurrency}, got ${booking.currency}`,
            400
          );
        }
        if (booking.netPriceSnapshot === null || booking.netPriceSnapshot === undefined) {
          throw new AppError(
            `Booking ${booking.id} has no net cost (netPriceSnapshot). Cannot allocate operator payment.`,
            400
          );
        }

        const netCost = round2(Number(booking.netPriceSnapshot));
        if (netCost <= 0) {
          throw new AppError(
            `Booking ${booking.id} has an invalid net cost (${netCost}). Cannot allocate operator payment.`,
            400
          );
        }

        const existingAgg = await tx.operatorPaymentAllocation.aggregate({
          where: {
            bookingId: booking.id,
            operatorPayment: { status: "COMPLETED" },
          },
          _sum: { amount: true },
        });

        const alreadyPaid = round2(Number(existingAgg._sum.amount ?? 0));
        const remaining = round2(netCost - alreadyPaid);

        if (alloc.amount > remaining) {
          throw new AppError(
            `Overpayment rejected for booking ${booking.id}: allocation (${alloc.amount.toFixed(2)}) exceeds remaining payable balance (${Math.max(0, remaining).toFixed(2)})`,
            400
          );
        }
      }

      const createdPayment = await tx.operatorPayment.create({
        data: {
          operatorId: input.operatorId,
          amount: paymentAmount,
          currency: expectedCurrency,
          method: input.method.trim(),
          reference: input.reference?.trim() || null,
          paymentDate,
          status: "COMPLETED",
          notes: input.notes?.trim() || null,
          paidById: actor.id,
          allocations: {
            create: normalizedAllocations.map((a) => ({
              bookingId: a.bookingId,
              amount: a.amount,
            })),
          },
        },
        include: repo.operatorPaymentInclude,
      });

      for (const alloc of normalizedAllocations) {
        const recalculated = await repo.recalculateBookingOperatorPaymentStatus(tx, alloc.bookingId);
        await tx.bookingHistory.create({
          data: {
            bookingId: alloc.bookingId,
            actorId: actor.id,
            actorRole: actor.role,
            action: "OPERATOR_PAYMENT_RECORDED",
            changes: {
              operatorPaymentId: createdPayment.id,
              allocatedAmount: alloc.amount,
              currency: expectedCurrency,
              operatorPaymentStatus: recalculated.operatorPaymentStatus,
            },
          },
        });
      }

      logger.info(
        {
          operatorPaymentId: createdPayment.id,
          operatorId: input.operatorId,
          amount: paymentAmount,
          currency: expectedCurrency,
          allocationCount: normalizedAllocations.length,
          actorId: actor.id,
        },
        "Operator payment recorded"
      );

      // Re-fetch with updated booking statuses
      return tx.operatorPayment.findUniqueOrThrow({
        where: { id: createdPayment.id },
        include: repo.operatorPaymentInclude,
      });
    },
    { isolationLevel: "Serializable" }
  );
};

export const voidOperatorPayment = async (
  paymentId: string,
  reason: string,
  actor: OperatorPaymentActor
) => {
  const trimmedReason = reason.trim();
  if (trimmedReason.length < 3) {
    throw new AppError("Void reason must be at least 3 characters", 400);
  }

  return prisma.$transaction(
    async (tx) => {
      const payment = await tx.operatorPayment.findUnique({
        where: { id: paymentId },
        include: {
          allocations: { select: { id: true, bookingId: true, amount: true } },
        },
      });

      if (!payment) {
        throw new AppError("Operator payment not found", 404);
      }

      if (payment.status === "VOIDED") {
        throw new AppError("Operator payment has already been voided", 409);
      }

      await tx.operatorPayment.update({
        where: { id: paymentId },
        data: {
          status: "VOIDED",
          voidedById: actor.id,
          voidReason: trimmedReason,
          voidedAt: new Date(),
        },
      });

      for (const alloc of payment.allocations) {
        const recalculated = await repo.recalculateBookingOperatorPaymentStatus(tx, alloc.bookingId);
        await tx.bookingHistory.create({
          data: {
            bookingId: alloc.bookingId,
            actorId: actor.id,
            actorRole: actor.role,
            action: "OPERATOR_PAYMENT_VOIDED",
            changes: {
              operatorPaymentId: paymentId,
              voidedAmount: Number(alloc.amount),
              reason: trimmedReason,
              operatorPaymentStatus: recalculated.operatorPaymentStatus,
            },
          },
        });
      }

      logger.info(
        {
          operatorPaymentId: paymentId,
          affectedBookings: payment.allocations.length,
          actorId: actor.id,
        },
        "Operator payment voided"
      );

      return tx.operatorPayment.findUniqueOrThrow({
        where: { id: paymentId },
        include: repo.operatorPaymentInclude,
      });
    },
    { isolationLevel: "Serializable" }
  );
};

export const listOperatorPayments = async (query: Record<string, unknown>) => {
  const { page, limit, skip } = parsePagination(query);
  const operatorId = parseUuidQuery(query.operatorId, "operatorId");
  const status = parseEnumQuery(query.status, OPERATOR_PAYMENT_STATUSES, "status");
  const method = typeof query.method === "string" && query.method.trim() ? query.method.trim() : undefined;

  let from: Date | undefined;
  let to: Date | undefined;
  if (typeof query.from === "string" && query.from.trim()) {
    from = new Date(query.from);
    if (Number.isNaN(from.getTime())) throw new AppError("Invalid from date", 400);
  }
  if (typeof query.to === "string" && query.to.trim()) {
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(query.to.trim());
    to = new Date(dateOnly ? `${query.to.trim()}T23:59:59.999Z` : query.to);
    if (Number.isNaN(to.getTime())) throw new AppError("Invalid to date", 400);
  }
  if (from && to && from.getTime() > to.getTime()) {
    throw new AppError("from date must not be after to date", 400);
  }

  const { items, total } = await repo.listOperatorPayments({
    operatorId,
    status,
    method,
    from,
    to,
    page,
    limit,
    skip,
  });

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const getOperatorPaymentById = async (id: string) => {
  const payment = await repo.findOperatorPaymentById(id);
  if (!payment) {
    throw new AppError("Operator payment not found", 404);
  }
  return payment;
};

export const getBookingOperatorPaymentHistory = async (bookingId: string) => {
  const booking = await repo.findBookingOperatorPaymentDetails(bookingId);
  if (!booking) {
    throw new AppError("Booking not found", 404);
  }

  const netCost = booking.netPriceSnapshot !== null ? round2(Number(booking.netPriceSnapshot)) : null;
  const paidAmount = round2(
    booking.operatorPaymentAllocations
      .filter((a) => a.operatorPayment.status === "COMPLETED")
      .reduce((sum, a) => sum + Number(a.amount), 0)
  );
  const remainingAmount =
    netCost !== null ? Math.max(0, round2(netCost - paidAmount)) : null;

  return {
    bookingId: booking.id,
    service: booking.service,
    operator: booking.operator,
    currency: booking.currency,
    netCost,
    paidAmount,
    remainingAmount,
    operatorPaymentStatus: booking.operatorPaymentStatus,
    allocations: booking.operatorPaymentAllocations,
  };
};
