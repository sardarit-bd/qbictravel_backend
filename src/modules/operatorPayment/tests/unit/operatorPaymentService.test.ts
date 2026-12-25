import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import * as operatorPaymentService from "../../operatorPaymentService.js";
import * as repo from "../../operatorPaymentRepository.js";
import operatorPaymentRoutes from "../../operatorPaymentRoutes.js";
import errorHandler from "../../../../shared/errors/errorHandler.js";
import { prisma } from "../../../../lib/prisma.js";

vi.mock("../../../../lib/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(),
    operator: { findUnique: vi.fn() },
    service: { findUnique: vi.fn(), update: vi.fn() },
    booking: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    operatorPayment: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn() },
    operatorPaymentAllocation: { aggregate: vi.fn(), count: vi.fn() },
  },
}));

vi.mock("../../../../shared/logger/logger.js", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("../../../../shared/middleware/authMiddleware.js", () => ({
  default: (req: any, _res: any, next: any) => {
    const role = req.headers["x-test-role"];
    if (role) {
      req.user = { id: "user-1", role, email: `${role}@test.com` };
    }
    next();
  },
}));

const adminActor = { id: "admin-1", role: "admin", email: "admin@test.com" };

const makeTx = (overrides: Record<string, any> = {}) => {
  const tx: any = {
    operator: {
      findUnique: vi.fn().mockResolvedValue({ id: "op-1", name: "Sea Star", isActive: true }),
    },
    booking: {
      findMany: vi.fn().mockResolvedValue([
        { id: "bk-1", operatorId: "op-1", currency: "THB", netPriceSnapshot: 2000, operatorPaymentStatus: "UNPAID" },
      ]),
      findUnique: vi.fn().mockResolvedValue({ id: "bk-1", netPriceSnapshot: 2000 }),
      update: vi.fn().mockResolvedValue({ id: "bk-1", operatorPaymentStatus: "PAID" }),
    },
    operatorPaymentAllocation: {
      aggregate: vi.fn().mockResolvedValue({ _sum: { amount: 0 } }),
      count: vi.fn().mockResolvedValue(0),
    },
    operatorPayment: {
      create: vi.fn().mockResolvedValue({ id: "op-pay-1", status: "COMPLETED" }),
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn().mockResolvedValue({ id: "op-pay-1", status: "COMPLETED", allocations: [] }),
      update: vi.fn().mockResolvedValue({ id: "op-pay-1", status: "VOIDED" }),
    },
    bookingHistory: {
      create: vi.fn().mockResolvedValue({}),
    },
    ...overrides,
  };
  return tx;
};

describe("operatorPaymentService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. records a full single booking payment and updates status to PAID", async () => {
    const tx = makeTx();
    // 1st aggregate = check remaining (0 paid); 2nd aggregate = recalculate after create (2000 paid)
    tx.operatorPaymentAllocation.aggregate
      .mockResolvedValueOnce({ _sum: { amount: 0 } })
      .mockResolvedValueOnce({ _sum: { amount: 2000 } });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any, opts: any) => {
      expect(opts?.isolationLevel).toBe("Serializable");
      return cb(tx);
    });

    await operatorPaymentService.recordOperatorPayment(
      {
        operatorId: "op-1",
        amount: 2000,
        currency: "THB",
        method: "BANK_TRANSFER",
        paymentDate: "2026-12-25",
        allocations: [{ bookingId: "bk-1", amount: 2000 }],
      },
      adminActor
    );

    expect(tx.operatorPayment.create).toHaveBeenCalledTimes(1);
    expect(tx.booking.update).toHaveBeenCalledWith({
      where: { id: "bk-1" },
      data: { operatorPaymentStatus: "PAID" },
    });
  });

  it("2. records partial payment and updates status to PARTIALLY_PAID", async () => {
    const tx = makeTx();
    tx.operatorPaymentAllocation.aggregate
      .mockResolvedValueOnce({ _sum: { amount: 0 } })
      .mockResolvedValueOnce({ _sum: { amount: 800 } });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    await operatorPaymentService.recordOperatorPayment(
      {
        operatorId: "op-1",
        amount: 800,
        currency: "THB",
        method: "CASH",
        paymentDate: "2026-12-25",
        allocations: [{ bookingId: "bk-1", amount: 800 }],
      },
      adminActor
    );

    expect(tx.booking.update).toHaveBeenCalledWith({
      where: { id: "bk-1" },
      data: { operatorPaymentStatus: "PARTIALLY_PAID" },
    });
  });

  it("3. records second partial payment completing balance and updates status to PAID", async () => {
    const tx = makeTx();
    tx.operatorPaymentAllocation.aggregate
      .mockResolvedValueOnce({ _sum: { amount: 800 } })
      .mockResolvedValueOnce({ _sum: { amount: 2000 } });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    await operatorPaymentService.recordOperatorPayment(
      {
        operatorId: "op-1",
        amount: 1200,
        currency: "THB",
        method: "BANK_TRANSFER",
        paymentDate: "2026-12-26",
        allocations: [{ bookingId: "bk-1", amount: 1200 }],
      },
      adminActor
    );

    expect(tx.booking.update).toHaveBeenCalledWith({
      where: { id: "bk-1" },
      data: { operatorPaymentStatus: "PAID" },
    });
  });

  it("4. records a batch payment across multiple bookings of the same operator", async () => {
    const tx = makeTx({
      booking: {
        findMany: vi.fn().mockResolvedValue([
          { id: "bk-1", operatorId: "op-1", currency: "THB", netPriceSnapshot: 2000, operatorPaymentStatus: "UNPAID" },
          { id: "bk-2", operatorId: "op-1", currency: "THB", netPriceSnapshot: 1500, operatorPaymentStatus: "UNPAID" },
        ]),
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ id: "bk-1", netPriceSnapshot: 2000 })
          .mockResolvedValueOnce({ id: "bk-2", netPriceSnapshot: 1500 }),
        update: vi.fn().mockResolvedValue({}),
      },
    });
    tx.operatorPaymentAllocation.aggregate
      .mockResolvedValueOnce({ _sum: { amount: 0 } })
      .mockResolvedValueOnce({ _sum: { amount: 0 } })
      .mockResolvedValueOnce({ _sum: { amount: 2000 } })
      .mockResolvedValueOnce({ _sum: { amount: 1000 } });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    await operatorPaymentService.recordOperatorPayment(
      {
        operatorId: "op-1",
        amount: 3000,
        currency: "THB",
        method: "BANK_TRANSFER",
        paymentDate: "2026-12-25",
        allocations: [
          { bookingId: "bk-1", amount: 2000 },
          { bookingId: "bk-2", amount: 1000 },
        ],
      },
      adminActor
    );

    expect(tx.booking.update).toHaveBeenCalledWith({
      where: { id: "bk-1" },
      data: { operatorPaymentStatus: "PAID" },
    });
    expect(tx.booking.update).toHaveBeenCalledWith({
      where: { id: "bk-2" },
      data: { operatorPaymentStatus: "PARTIALLY_PAID" },
    });
  });

  it("5. rejects allocation total mismatch", async () => {
    await expect(
      operatorPaymentService.recordOperatorPayment(
        {
          operatorId: "op-1",
          amount: 2000,
          method: "CASH",
          paymentDate: "2026-12-25",
          allocations: [{ bookingId: "bk-1", amount: 1500 }],
        },
        adminActor
      )
    ).rejects.toThrow(/must equal payment amount/i);
  });

  it("6. rejects cross-operator batch allocations", async () => {
    const tx = makeTx({
      booking: {
        findMany: vi.fn().mockResolvedValue([
          { id: "bk-1", operatorId: "op-1", currency: "THB", netPriceSnapshot: 2000 },
          { id: "bk-2", operatorId: "op-2", currency: "THB", netPriceSnapshot: 1500 },
        ]),
      },
    });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    await expect(
      operatorPaymentService.recordOperatorPayment(
        {
          operatorId: "op-1",
          amount: 3000,
          method: "BANK_TRANSFER",
          paymentDate: "2026-12-25",
          allocations: [
            { bookingId: "bk-1", amount: 1500 },
            { bookingId: "bk-2", amount: 1500 },
          ],
        },
        adminActor
      )
    ).rejects.toThrow(/Cross-operator/i);
  });

  it("7. rejects overpayment exceeding remaining payable balance", async () => {
    const tx = makeTx();
    tx.operatorPaymentAllocation.aggregate.mockResolvedValueOnce({ _sum: { amount: 1500 } });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    await expect(
      operatorPaymentService.recordOperatorPayment(
        {
          operatorId: "op-1",
          amount: 600,
          method: "CASH",
          paymentDate: "2026-12-25",
          allocations: [{ bookingId: "bk-1", amount: 600 }],
        },
        adminActor
      )
    ).rejects.toThrow(/Overpayment rejected/i);
  });

  it("8. rejects booking with missing netPriceSnapshot", async () => {
    const tx = makeTx({
      booking: {
        findMany: vi.fn().mockResolvedValue([
          { id: "bk-1", operatorId: "op-1", currency: "THB", netPriceSnapshot: null },
        ]),
      },
    });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    await expect(
      operatorPaymentService.recordOperatorPayment(
        {
          operatorId: "op-1",
          amount: 500,
          method: "CASH",
          paymentDate: "2026-12-25",
          allocations: [{ bookingId: "bk-1", amount: 500 }],
        },
        adminActor
      )
    ).rejects.toThrow(/no net cost/i);
  });

  it("9. rejects inactive operator", async () => {
    const tx = makeTx({
      operator: {
        findUnique: vi.fn().mockResolvedValue({ id: "op-1", name: "Old Op", isActive: false }),
      },
    });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    await expect(
      operatorPaymentService.recordOperatorPayment(
        {
          operatorId: "op-1",
          amount: 500,
          method: "CASH",
          paymentDate: "2026-12-25",
          allocations: [{ bookingId: "bk-1", amount: 500 }],
        },
        adminActor
      )
    ).rejects.toThrow(/inactive operator/i);
  });

  it("10. rejects invalid/missing booking", async () => {
    const tx = makeTx({
      booking: { findMany: vi.fn().mockResolvedValue([]) },
    });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    await expect(
      operatorPaymentService.recordOperatorPayment(
        {
          operatorId: "op-1",
          amount: 500,
          method: "CASH",
          paymentDate: "2026-12-25",
          allocations: [{ bookingId: "missing-bk", amount: 500 }],
        },
        adminActor
      )
    ).rejects.toThrow(/not found/i);
  });

  it("11. rejects voiding an already VOIDED payment", async () => {
    const tx = makeTx({
      operatorPayment: {
        findUnique: vi.fn().mockResolvedValue({ id: "op-pay-1", status: "VOIDED", allocations: [] }),
      },
    });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    await expect(
      operatorPaymentService.voidOperatorPayment("op-pay-1", "Duplicate entry", adminActor)
    ).rejects.toThrow(/already been voided/i);
  });

  it("12. voids a batch payment and recalculates ALL affected bookings", async () => {
    const tx = makeTx({
      operatorPayment: {
        findUnique: vi.fn().mockResolvedValue({
          id: "op-pay-1",
          status: "COMPLETED",
          allocations: [
            { id: "a1", bookingId: "bk-1", amount: 2000 },
            { id: "a2", bookingId: "bk-2", amount: 1000 },
          ],
        }),
        update: vi.fn().mockResolvedValue({ id: "op-pay-1", status: "VOIDED" }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({ id: "op-pay-1", status: "VOIDED", allocations: [] }),
      },
      booking: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ id: "bk-1", netPriceSnapshot: 2000 })
          .mockResolvedValueOnce({ id: "bk-2", netPriceSnapshot: 1500 }),
        update: vi.fn().mockResolvedValue({}),
      },
    });
    // After void, bk-1 has 0 paid -> UNPAID; bk-2 still has 500 from another payment -> PARTIALLY_PAID
    tx.operatorPaymentAllocation.aggregate
      .mockResolvedValueOnce({ _sum: { amount: 0 } })
      .mockResolvedValueOnce({ _sum: { amount: 500 } });
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    await operatorPaymentService.voidOperatorPayment("op-pay-1", "Entered wrong bank ref", adminActor);

    expect(tx.operatorPayment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "op-pay-1" },
        data: expect.objectContaining({
          status: "VOIDED",
          voidedById: "admin-1",
          voidReason: "Entered wrong bank ref",
        }),
      })
    );
    expect(tx.booking.update).toHaveBeenCalledWith({
      where: { id: "bk-1" },
      data: { operatorPaymentStatus: "UNPAID" },
    });
    expect(tx.booking.update).toHaveBeenCalledWith({
      where: { id: "bk-2" },
      data: { operatorPaymentStatus: "PARTIALLY_PAID" },
    });
  });
});

describe("Operator Payment RBAC (Admin-only enforcement)", () => {
  const app = express();
  app.use(express.json());
  app.use("/api/v1", operatorPaymentRoutes);
  app.use(errorHandler);

  it("blocks public (unauthenticated) access with 401", async () => {
    const res = await request(app).get("/api/v1/admin/operator-payments");
    expect(res.status).toBe(401);
  });

  it.each(["customer", "agent", "staff"])("blocks %s role with 403", async (role) => {
    const res = await request(app)
      .get("/api/v1/admin/operator-payments")
      .set("x-test-role", role);
    expect(res.status).toBe(403);
  });

  it("allows admin role to access operator payment endpoints", async () => {
    vi.mocked(prisma.operatorPayment.findMany).mockResolvedValue([]);
    vi.mocked(prisma.operatorPayment.count).mockResolvedValue(0);

    const res = await request(app)
      .get("/api/v1/admin/operator-payments")
      .set("x-test-role", "admin");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});
