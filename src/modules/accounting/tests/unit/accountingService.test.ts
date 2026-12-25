import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import * as accountingRepository from "../../accountingRepository.js";
import * as accountingService from "../../accountingService.js";
import {
  resolveAccountingDateRange,
  toBangkokDateString,
} from "../../accountingDateUtils.js";
import accountingRoutes from "../../accountingRoutes.js";
import errorHandler from "../../../../shared/errors/errorHandler.js";

vi.mock("../../accountingRepository.js");

vi.mock("../../../../shared/middleware/authMiddleware.js", () => ({
  default: (req: any, _res: any, next: any) => {
    const role = req.headers["x-test-role"];
    if (role) {
      req.user = { id: "user-1", role, email: `${role}@test.com` };
    }
    next();
  },
}));

const repo = vi.mocked(accountingRepository);

describe("accountingDateUtils (Asia/Bangkok timezone)", () => {
  it("converts UTC timestamps accurately to Asia/Bangkok calendar dates", () => {
    // 2026-12-24 18:30:00Z is 2026-12-25 01:30:00 in Asia/Bangkok (+07:00)
    expect(toBangkokDateString(new Date("2026-12-24T18:30:00.000Z"))).toBe("2026-12-25");
    // 2026-12-24 16:59:59Z is 2026-12-24 23:59:59 in Asia/Bangkok
    expect(toBangkokDateString(new Date("2026-12-24T16:59:59.000Z"))).toBe("2026-12-24");
  });

  it("resolves month, quarter, and custom date ranges with +07:00 boundaries", () => {
    const now = new Date("2026-11-15T10:00:00.000Z"); // 2026-11-15 in Bangkok

    const monthRange = resolveAccountingDateRange({ preset: "month" }, now);
    expect(monthRange.fromDate).toBe("2026-11-01");
    expect(monthRange.toDate).toBe("2026-11-15");
    expect(monthRange.from.toISOString()).toBe("2026-10-31T17:00:00.000Z");

    const quarterRange = resolveAccountingDateRange({ preset: "quarter" }, now);
    expect(quarterRange.fromDate).toBe("2026-10-01");
    expect(quarterRange.toDate).toBe("2026-11-15");

    const custom = resolveAccountingDateRange({ from: "2026-12-01", to: "2026-12-25" }, now);
    expect(custom.fromDate).toBe("2026-12-01");
    expect(custom.toDate).toBe("2026-12-25");
    expect(custom.to.toISOString()).toBe("2026-12-25T16:59:59.999Z");
  });

  it("rejects inverted date ranges", () => {
    expect(() =>
      resolveAccountingDateRange({ from: "2026-12-25", to: "2026-12-01" })
    ).toThrow(/must not be after/i);
  });
});

describe("accountingService calculations", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("computes refund-adjusted collections, partially paid outstanding, and separates THB & USD", async () => {
    repo.getBookingSummaryByCurrency.mockResolvedValue([
      {
        currency: "THB",
        booking_revenue: 10000,
        costed_booking_revenue: 8000,
        operator_total_cost: 5000,
        eligible_bookings_count: 3,
        costed_bookings_count: 2,
        uncosted_bookings_count: 1,
        unassigned_operator_bookings_count: 1,
      },
      {
        currency: "USD",
        booking_revenue: 500,
        costed_booking_revenue: 0,
        operator_total_cost: 0,
        eligible_bookings_count: 1,
        costed_bookings_count: 0,
        uncosted_bookings_count: 1,
        unassigned_operator_bookings_count: 0,
      },
    ]);
    repo.getCustomerCollectionsByCurrency.mockResolvedValue([
      { currency: "THB", customer_collections: 7500 },
      { currency: "USD", customer_collections: 500 },
    ]);
    repo.getCustomerRefundsByCurrency.mockResolvedValue([
      { currency: "THB", customer_refunds: 1500, eligible_costed_refunds: 1000 },
    ]);
    repo.getCustomerOutstandingByCurrency.mockResolvedValue([
      {
        currency: "THB",
        total_outstanding: 4000,
        unpaid_outstanding: 2500,
        partially_paid_outstanding: 1500,
      },
    ]);
    repo.getOperatorPaymentsByCurrency.mockResolvedValue([
      { currency: "THB", operator_paid: 3000 },
    ]);

    const res = await accountingService.getAccountingSummary({
      from: "2026-12-01",
      to: "2026-12-25",
    });

    expect(res.byCurrency).toHaveLength(2);

    const thb = res.byCurrency.find((c) => c.currency === "THB")!;
    expect(thb.bookingRevenue).toBe(10000);
    expect(thb.customerCollections).toBe(7500);
    expect(thb.customerRefunds).toBe(1500);
    expect(thb.netCustomerCollections).toBe(6000);
    expect(thb.customerOutstandingBalance).toBe(4000);
    expect(thb.unpaidBookingsBalance).toBe(2500);
    expect(thb.partiallyPaidBookingsBalance).toBe(1500);
    expect(thb.operatorTotalCost).toBe(5000);
    expect(thb.periodOperatorPayments).toBe(3000);
    expect(thb.operatorPaidAmount).toBe(3000);
    expect(thb.operatorOutstandingBalance).toBe(2000);
    expect(thb.eligibleCostedRefunds).toBe(1000);
    // Option A: Accrual Gross Profit = costedBookingRevenue (8000) - eligibleCostedRefunds (1000) - operatorTotalCost (5000) = 2000
    expect(thb.accrualGrossProfit).toBe(2000);
    expect(thb.cashGrossProfit).toBe(3000); // 6000 net collections - 3000 operator paid
    expect(thb.uncostedBookingsCount).toBe(1);
    expect(thb.unassignedOperatorBookingsCount).toBe(1);

    // USD has 0 costed bookings -> accrualGrossProfit MUST be null (not misleading 500)
    const usd = res.byCurrency.find((c) => c.currency === "USD")!;
    expect(usd.accrualGrossProfit).toBeNull();
    expect(usd.uncostedBookingsCount).toBe(1);
    expect(usd.cashGrossProfit).toBe(500);
  });

  it("maintains continuous daily opening and closing balances across cross-day bookings and payments", async () => {
    repo.getOpeningCustomerReceivablesByCurrency.mockResolvedValue([
      { currency: "THB", opening_balance: 1000 },
    ]);
    repo.getOpeningOperatorPayablesByCurrency.mockResolvedValue([
      { currency: "THB", opening_balance: 500 },
    ]);
    repo.getDailyBookingMetrics.mockResolvedValue([
      {
        day: "2026-12-25",
        currency: "THB",
        booking_revenue: 4500,
        costed_booking_revenue: 4500,
        operator_costs: 2750,
        costed_count: 1,
        uncosted_count: 0,
        unassigned_operator_count: 0,
      },
    ]);
    // Customer pays 3000 on Dec 25 and remaining 1500 on Dec 26 (cross-day payment)
    repo.getDailyCustomerCollections.mockResolvedValue([
      { day: "2026-12-25", currency: "THB", total_amount: 3000 },
      { day: "2026-12-26", currency: "THB", total_amount: 1500 },
    ]);
    // 500 goodwill refund on Dec 25 does NOT increase customer receivables (Option A)
    repo.getDailyCustomerRefunds.mockResolvedValue([
      { day: "2026-12-25", currency: "THB", total_amount: 500, eligible_costed_amount: 500 },
    ]);
    // Operator paid 1000 on Dec 25 and 1750 on Dec 26 (cross-day operator payment)
    repo.getDailyOperatorPayments.mockResolvedValue([
      { day: "2026-12-25", currency: "THB", total_amount: 1000 },
      { day: "2026-12-26", currency: "THB", total_amount: 1750 },
    ]);

    const res = await accountingService.getDailyAccountingReport({
      from: "2026-12-25",
      to: "2026-12-26",
    });

    expect(res.rows).toHaveLength(2);

    const day1 = res.rows[0]!;
    expect(day1.date).toBe("2026-12-25");
    expect(day1.openingCustomerReceivables).toBe(1000);
    // Closing = 1000 + 4500 - 3000 = 2500 (500 refund NOT added back as debt)
    expect(day1.closingCustomerReceivables).toBe(2500);
    expect(day1.openingOperatorPayables).toBe(500);
    // Closing = 500 + 2750 - 1000 = 2250
    expect(day1.closingOperatorPayables).toBe(2250);
    // Accrual profit = 4500 - 500 refund - 2750 cost = 1250
    expect(day1.accrualGrossProfit).toBe(1250);
    // Cash profit = (3000 - 500) - 1000 = 1500
    expect(day1.cashGrossProfit).toBe(1500);

    const day2 = res.rows[1]!;
    expect(day2.date).toBe("2026-12-26");
    // Continuity: Day 2 Opening === Day 1 Closing
    expect(day2.openingCustomerReceivables).toBe(day1.closingCustomerReceivables);
    expect(day2.closingCustomerReceivables).toBe(1000); // 2500 + 0 - 1500
    expect(day2.openingOperatorPayables).toBe(day1.closingOperatorPayables);
    expect(day2.closingOperatorPayables).toBe(500); // 2250 + 0 - 1750
  });

  it("reports operator payables including unassigned operators", async () => {
    repo.getOperatorPayablesSummary.mockResolvedValue([
      {
        operator_id: "op-1",
        operator_name: "Sea Star",
        currency: "THB",
        bookings_count: 4,
        costed_bookings_count: 4,
        uncosted_bookings_count: 0,
        total_operator_cost: 8000,
        operator_paid_amount: 5000,
      },
      {
        operator_id: null,
        operator_name: "Unassigned Operator",
        currency: "THB",
        bookings_count: 2,
        costed_bookings_count: 1,
        uncosted_bookings_count: 1,
        total_operator_cost: 1200,
        operator_paid_amount: 0,
      },
    ]);

    const res = await accountingService.getOperatorPayablesReport({});
    expect(res.items).toHaveLength(2);
    expect(res.items[0]!.allocatedOperatorPaid).toBe(5000);
    expect(res.items[0]!.operatorOutstandingBalance).toBe(3000);
    expect(res.items[1]!.operatorId).toBeNull();
    expect(res.items[1]!.uncostedBookingsCount).toBe(1);
  });
});

describe("Accounting Routes RBAC (Strict Admin-Only)", () => {
  const app = express();
  app.use(express.json());
  app.use("/api/v1", accountingRoutes);
  app.use(errorHandler);

  beforeEach(() => {
    vi.resetAllMocks();
    repo.getBookingSummaryByCurrency.mockResolvedValue([]);
    repo.getCustomerCollectionsByCurrency.mockResolvedValue([]);
    repo.getCustomerRefundsByCurrency.mockResolvedValue([]);
    repo.getCustomerOutstandingByCurrency.mockResolvedValue([]);
    repo.getOperatorPaymentsByCurrency.mockResolvedValue([]);
  });

  it("blocks unauthenticated requests with 401", async () => {
    const res = await request(app).get("/api/v1/admin/accounting/summary");
    expect(res.status).toBe(401);
  });

  it.each(["customer", "agent", "staff"])("blocks %s role with 403", async (role) => {
    const res = await request(app)
      .get("/api/v1/admin/accounting/summary")
      .set("x-test-role", role);
    expect(res.status).toBe(403);
  });

  it("allows admin role with 200", async () => {
    const res = await request(app)
      .get("/api/v1/admin/accounting/summary")
      .set("x-test-role", "admin");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});
