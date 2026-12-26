import { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import type { AccountingQueryFilters } from "./accountingTypes.js";

export interface BookingSummaryRow {
  currency: string;
  booking_revenue: string | number;
  costed_booking_revenue: string | number;
  operator_total_cost: string | number;
  eligible_bookings_count: bigint | number;
  costed_bookings_count: bigint | number;
  uncosted_bookings_count: bigint | number;
  unassigned_operator_bookings_count: bigint | number;
}

export interface CustomerCollectionRow {
  currency: string;
  customer_collections: string | number;
}

export interface CustomerRefundRow {
  currency: string;
  customer_refunds: string | number;
  eligible_costed_refunds: string | number;
}

export interface OpeningBalanceRow {
  currency: string;
  opening_balance: string | number;
}

export interface CustomerOutstandingRow {
  currency: string;
  total_outstanding: string | number;
  unpaid_outstanding: string | number;
  partially_paid_outstanding: string | number;
}

export interface OperatorPaidRow {
  currency: string;
  operator_paid: string | number;
}

export interface DailyBookingRow {
  day: string;
  currency: string;
  booking_revenue: string | number;
  costed_booking_revenue: string | number;
  operator_costs: string | number;
  costed_count: bigint | number;
  uncosted_count: bigint | number;
  unassigned_operator_count: bigint | number;
}

export interface DailyAmountRow {
  day: string;
  currency: string;
  total_amount: string | number;
}

export interface OperatorPayableSqlRow {
  operator_id: string | null;
  operator_name: string | null;
  currency: string;
  bookings_count: bigint | number;
  costed_bookings_count: bigint | number;
  uncosted_bookings_count: bigint | number;
  total_operator_cost: string | number;
  operator_paid_amount: string | number;
}

const currencyFilterSql = (alias: string, currency?: string) =>
  currency ? Prisma.sql`AND UPPER(${Prisma.raw(alias)}."currency") = ${currency.toUpperCase()}` : Prisma.empty;

const operatorFilterSql = (alias: string, operatorId?: string) =>
  operatorId ? Prisma.sql`AND ${Prisma.raw(alias)}."operatorId" = ${operatorId}` : Prisma.empty;

/**
 * Fetches currency-grouped booking revenue, operator costs, and data completeness counts
 * for eligible non-cancelled bookings (CONFIRMED, IN_PROGRESS, COMPLETED).
 * Date basis: Booking.createdAt in Asia/Bangkok.
 */
export const getBookingSummaryByCurrency = async (
  filters: AccountingQueryFilters
): Promise<BookingSummaryRow[]> => {
  return prisma.$queryRaw<BookingSummaryRow[]>(Prisma.sql`
    SELECT
      UPPER(b."currency") AS currency,
      COALESCE(SUM(b."finalPrice"), 0) AS booking_revenue,
      COALESCE(SUM(CASE WHEN b."netPriceSnapshot" IS NOT NULL THEN b."finalPrice" ELSE 0 END), 0) AS costed_booking_revenue,
      COALESCE(SUM(CASE WHEN b."netPriceSnapshot" IS NOT NULL THEN b."netPriceSnapshot" ELSE 0 END), 0) AS operator_total_cost,
      COUNT(*) AS eligible_bookings_count,
      COUNT(*) FILTER (WHERE b."netPriceSnapshot" IS NOT NULL) AS costed_bookings_count,
      COUNT(*) FILTER (WHERE b."netPriceSnapshot" IS NULL) AS uncosted_bookings_count,
      COUNT(*) FILTER (WHERE b."operatorId" IS NULL) AS unassigned_operator_bookings_count
    FROM "Booking" b
    WHERE b."status" IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED')
      AND b."createdAt" >= ${filters.range.from}
      AND b."createdAt" <= ${filters.range.to}
      ${currencyFilterSql("b", filters.currency)}
      ${operatorFilterSql("b", filters.operatorId)}
    GROUP BY UPPER(b."currency")
    ORDER BY UPPER(b."currency") ASC
  `);
};

/**
 * Fetches currency-grouped VERIFIED customer collections.
 * Date basis: COALESCE(Payment.receivedAt, Payment.paymentDate, Payment.createdAt) in Asia/Bangkok.
 */
export const getCustomerCollectionsByCurrency = async (
  filters: AccountingQueryFilters
): Promise<CustomerCollectionRow[]> => {
  return prisma.$queryRaw<CustomerCollectionRow[]>(Prisma.sql`
    SELECT
      UPPER(p."currency") AS currency,
      COALESCE(SUM(p."amount"), 0) AS customer_collections
    FROM "Payment" p
    INNER JOIN "Booking" b ON b."id" = p."bookingId"
    WHERE p."status" = 'VERIFIED'
      AND COALESCE(p."receivedAt", p."paymentDate", p."createdAt") >= ${filters.range.from}
      AND COALESCE(p."receivedAt", p."paymentDate", p."createdAt") <= ${filters.range.to}
      ${currencyFilterSql("p", filters.currency)}
      ${operatorFilterSql("b", filters.operatorId)}
    GROUP BY UPPER(p."currency")
    ORDER BY UPPER(p."currency") ASC
  `);
};

/**
 * Fetches currency-grouped SUCCEEDED customer refunds, capped cumulatively per payment
 * using a window function so refunds never exceed the verified payment amount.
 * Also validates refund currency matches original payment currency and returns
 * eligible_costed_refunds for Accrual Gross Profit (Option A: credit memo).
 * Date basis: PaymentRefund.createdAt in Asia/Bangkok.
 */
export const getCustomerRefundsByCurrency = async (
  filters: AccountingQueryFilters
): Promise<CustomerRefundRow[]> => {
  return prisma.$queryRaw<CustomerRefundRow[]>(Prisma.sql`
    WITH ordered_refunds AS (
      SELECT
        r."paymentId" AS payment_id,
        r."createdAt" AS refund_created_at,
        r."amount" AS refund_amount,
        p."amount" AS payment_amount,
        UPPER(p."currency") AS currency,
        (b."status" IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED') AND b."netPriceSnapshot" IS NOT NULL) AS is_eligible_costed,
        SUM(r."amount") OVER (PARTITION BY r."paymentId" ORDER BY r."createdAt" ASC, r."id" ASC) AS running_refund_total
      FROM "PaymentRefund" r
      INNER JOIN "Payment" p ON p."id" = r."paymentId"
      INNER JOIN "Booking" b ON b."id" = p."bookingId"
      WHERE r."status" = 'SUCCEEDED'
        AND p."status" = 'VERIFIED'
        AND UPPER(r."currency") = UPPER(p."currency")
        ${currencyFilterSql("p", filters.currency)}
        ${operatorFilterSql("b", filters.operatorId)}
    ),
    capped_refunds AS (
      SELECT
        currency,
        is_eligible_costed,
        refund_created_at,
        GREATEST(
          0,
          LEAST(payment_amount, running_refund_total) - LEAST(payment_amount, running_refund_total - refund_amount)
        ) AS effective_refund
      FROM ordered_refunds
    )
    SELECT
      currency,
      COALESCE(SUM(effective_refund), 0) AS customer_refunds,
      COALESCE(SUM(CASE WHEN is_eligible_costed THEN effective_refund ELSE 0 END), 0) AS eligible_costed_refunds
    FROM capped_refunds
    WHERE refund_created_at >= ${filters.range.from}
      AND refund_created_at <= ${filters.range.to}
    GROUP BY currency
    ORDER BY currency ASC
  `);
};

/**
 * Computes accurate Customer Outstanding Balance (Option A: Credit Memo):
 *   Outstanding = GREATEST(0, Booking.finalPrice - VERIFIED Payments)
 * Successful refunds do NOT increase customer debt.
 * Includes UNPAID and PARTIALLY_PAID eligible non-cancelled bookings.
 */
export const getCustomerOutstandingByCurrency = async (
  filters: AccountingQueryFilters
): Promise<CustomerOutstandingRow[]> => {
  return prisma.$queryRaw<CustomerOutstandingRow[]>(Prisma.sql`
    WITH verified_payments AS (
      SELECT
        p."bookingId" AS booking_id,
        COALESCE(SUM(p."amount"), 0) AS total_verified_paid
      FROM "Payment" p
      WHERE p."status" = 'VERIFIED'
      GROUP BY p."bookingId"
    ),
    booking_balances AS (
      SELECT
        UPPER(b."currency") AS currency,
        b."paymentStatus" AS payment_status,
        GREATEST(0, b."finalPrice" - COALESCE(vp.total_verified_paid, 0)) AS outstanding
      FROM "Booking" b
      LEFT JOIN verified_payments vp ON vp.booking_id = b."id"
      WHERE b."status" IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED')
        AND b."createdAt" >= ${filters.range.from}
        AND b."createdAt" <= ${filters.range.to}
        ${currencyFilterSql("b", filters.currency)}
        ${operatorFilterSql("b", filters.operatorId)}
    )
    SELECT
      currency,
      COALESCE(SUM(outstanding), 0) AS total_outstanding,
      COALESCE(SUM(CASE WHEN payment_status = 'UNPAID' THEN outstanding ELSE 0 END), 0) AS unpaid_outstanding,
      COALESCE(SUM(CASE WHEN payment_status = 'PARTIALLY_PAID' THEN outstanding ELSE 0 END), 0) AS partially_paid_outstanding
    FROM booking_balances
    GROUP BY currency
    ORDER BY currency ASC
  `);
};

/**
 * Opening Customer Receivables strictly before filters.range.from (Option A):
 *   MAX(0, cumulative eligible Booking Revenue before from - cumulative VERIFIED Customer Collections before from)
 */
export const getOpeningCustomerReceivablesByCurrency = async (
  filters: AccountingQueryFilters
): Promise<OpeningBalanceRow[]> => {
  return prisma.$queryRaw<OpeningBalanceRow[]>(Prisma.sql`
    WITH pre_rev AS (
      SELECT UPPER(b."currency") AS currency, COALESCE(SUM(b."finalPrice"), 0) AS rev
      FROM "Booking" b
      WHERE b."status" IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED')
        AND b."createdAt" < ${filters.range.from}
        ${currencyFilterSql("b", filters.currency)}
        ${operatorFilterSql("b", filters.operatorId)}
      GROUP BY UPPER(b."currency")
    ),
    pre_col AS (
      SELECT UPPER(p."currency") AS currency, COALESCE(SUM(p."amount"), 0) AS col
      FROM "Payment" p
      INNER JOIN "Booking" b ON b."id" = p."bookingId"
      WHERE p."status" = 'VERIFIED'
        AND COALESCE(p."receivedAt", p."paymentDate", p."createdAt") < ${filters.range.from}
        ${currencyFilterSql("p", filters.currency)}
        ${operatorFilterSql("b", filters.operatorId)}
      GROUP BY UPPER(p."currency")
    )
    SELECT
      COALESCE(r.currency, c.currency) AS currency,
      GREATEST(0, COALESCE(r.rev, 0) - COALESCE(c.col, 0)) AS opening_balance
    FROM pre_rev r
    FULL OUTER JOIN pre_col c ON c.currency = r.currency
    ORDER BY currency ASC
  `);
};

/**
 * Opening Operator Payables strictly before filters.range.from:
 *   MAX(0, cumulative eligible Operator Costs before from - cumulative COMPLETED Operator Payments before from)
 */
export const getOpeningOperatorPayablesByCurrency = async (
  filters: AccountingQueryFilters
): Promise<OpeningBalanceRow[]> => {
  return prisma.$queryRaw<OpeningBalanceRow[]>(Prisma.sql`
    WITH pre_cost AS (
      SELECT UPPER(b."currency") AS currency, COALESCE(SUM(b."netPriceSnapshot"), 0) AS cost
      FROM "Booking" b
      WHERE b."status" IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED')
        AND b."netPriceSnapshot" IS NOT NULL
        AND b."createdAt" < ${filters.range.from}
        ${currencyFilterSql("b", filters.currency)}
        ${operatorFilterSql("b", filters.operatorId)}
      GROUP BY UPPER(b."currency")
    ),
    pre_paid AS (
      SELECT UPPER(op."currency") AS currency, COALESCE(SUM(op."amount"), 0) AS paid
      FROM "OperatorPayment" op
      WHERE op."status" = 'COMPLETED'
        AND op."paymentDate" < ${filters.range.from}
        ${currencyFilterSql("op", filters.currency)}
        ${operatorFilterSql("op", filters.operatorId)}
      GROUP BY UPPER(op."currency")
    )
    SELECT
      COALESCE(c.currency, p.currency) AS currency,
      GREATEST(0, COALESCE(c.cost, 0) - COALESCE(p.paid, 0)) AS opening_balance
    FROM pre_cost c
    FULL OUTER JOIN pre_paid p ON p.currency = c.currency
    ORDER BY currency ASC
  `);
};

/**
 * Fetches COMPLETED operator payments made in the selected date range.
 * Date basis: OperatorPayment.paymentDate in Asia/Bangkok.
 */
export const getOperatorPaymentsByCurrency = async (
  filters: AccountingQueryFilters
): Promise<OperatorPaidRow[]> => {
  return prisma.$queryRaw<OperatorPaidRow[]>(Prisma.sql`
    SELECT
      UPPER(op."currency") AS currency,
      COALESCE(SUM(op."amount"), 0) AS operator_paid
    FROM "OperatorPayment" op
    WHERE op."status" = 'COMPLETED'
      AND op."paymentDate" >= ${filters.range.from}
      AND op."paymentDate" <= ${filters.range.to}
      ${currencyFilterSql("op", filters.currency)}
      ${operatorFilterSql("op", filters.operatorId)}
    GROUP BY UPPER(op."currency")
    ORDER BY UPPER(op."currency") ASC
  `);
};

/**
 * Daily aggregations grouped by Asia/Bangkok calendar date (YYYY-MM-DD) and currency.
 */
export const getDailyBookingMetrics = async (
  filters: AccountingQueryFilters
): Promise<DailyBookingRow[]> => {
  return prisma.$queryRaw<DailyBookingRow[]>(Prisma.sql`
    SELECT
      TO_CHAR(b."createdAt" AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS day,
      UPPER(b."currency") AS currency,
      COALESCE(SUM(b."finalPrice"), 0) AS booking_revenue,
      COALESCE(SUM(CASE WHEN b."netPriceSnapshot" IS NOT NULL THEN b."finalPrice" ELSE 0 END), 0) AS costed_booking_revenue,
      COALESCE(SUM(CASE WHEN b."netPriceSnapshot" IS NOT NULL THEN b."netPriceSnapshot" ELSE 0 END), 0) AS operator_costs,
      COUNT(*) FILTER (WHERE b."netPriceSnapshot" IS NOT NULL) AS costed_count,
      COUNT(*) FILTER (WHERE b."netPriceSnapshot" IS NULL) AS uncosted_count,
      COUNT(*) FILTER (WHERE b."operatorId" IS NULL) AS unassigned_operator_count
    FROM "Booking" b
    WHERE b."status" IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED')
      AND b."createdAt" >= ${filters.range.from}
      AND b."createdAt" <= ${filters.range.to}
      ${currencyFilterSql("b", filters.currency)}
      ${operatorFilterSql("b", filters.operatorId)}
    GROUP BY day, UPPER(b."currency")
    ORDER BY day ASC, UPPER(b."currency") ASC
  `);
};

export const getDailyCustomerCollections = async (
  filters: AccountingQueryFilters
): Promise<DailyAmountRow[]> => {
  return prisma.$queryRaw<DailyAmountRow[]>(Prisma.sql`
    SELECT
      TO_CHAR(COALESCE(p."receivedAt", p."paymentDate", p."createdAt") AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS day,
      UPPER(p."currency") AS currency,
      COALESCE(SUM(p."amount"), 0) AS total_amount
    FROM "Payment" p
    INNER JOIN "Booking" b ON b."id" = p."bookingId"
    WHERE p."status" = 'VERIFIED'
      AND COALESCE(p."receivedAt", p."paymentDate", p."createdAt") >= ${filters.range.from}
      AND COALESCE(p."receivedAt", p."paymentDate", p."createdAt") <= ${filters.range.to}
      ${currencyFilterSql("p", filters.currency)}
      ${operatorFilterSql("b", filters.operatorId)}
    GROUP BY day, UPPER(p."currency")
    ORDER BY day ASC, UPPER(p."currency") ASC
  `);
};

export interface DailyRefundRow {
  day: string;
  currency: string;
  total_amount: string | number;
  eligible_costed_amount: string | number;
}

/**
 * Daily SUCCEEDED customer refunds capped cumulatively per paymentId via window function
 * and validated for refund/payment currency match. Guarantees daily sum === summary sum.
 */
export const getDailyCustomerRefunds = async (
  filters: AccountingQueryFilters
): Promise<DailyRefundRow[]> => {
  return prisma.$queryRaw<DailyRefundRow[]>(Prisma.sql`
    WITH ordered_refunds AS (
      SELECT
        r."paymentId" AS payment_id,
        r."createdAt" AS refund_created_at,
        r."amount" AS refund_amount,
        p."amount" AS payment_amount,
        UPPER(p."currency") AS currency,
        (b."status" IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED') AND b."netPriceSnapshot" IS NOT NULL) AS is_eligible_costed,
        SUM(r."amount") OVER (PARTITION BY r."paymentId" ORDER BY r."createdAt" ASC, r."id" ASC) AS running_refund_total
      FROM "PaymentRefund" r
      INNER JOIN "Payment" p ON p."id" = r."paymentId"
      INNER JOIN "Booking" b ON b."id" = p."bookingId"
      WHERE r."status" = 'SUCCEEDED'
        AND p."status" = 'VERIFIED'
        AND UPPER(r."currency") = UPPER(p."currency")
        ${currencyFilterSql("p", filters.currency)}
        ${operatorFilterSql("b", filters.operatorId)}
    ),
    capped_refunds AS (
      SELECT
        TO_CHAR(refund_created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS day,
        currency,
        is_eligible_costed,
        refund_created_at,
        GREATEST(
          0,
          LEAST(payment_amount, running_refund_total) - LEAST(payment_amount, running_refund_total - refund_amount)
        ) AS effective_refund
      FROM ordered_refunds
    )
    SELECT
      day,
      currency,
      COALESCE(SUM(effective_refund), 0) AS total_amount,
      COALESCE(SUM(CASE WHEN is_eligible_costed THEN effective_refund ELSE 0 END), 0) AS eligible_costed_amount
    FROM capped_refunds
    WHERE refund_created_at >= ${filters.range.from}
      AND refund_created_at <= ${filters.range.to}
    GROUP BY day, currency
    ORDER BY day ASC, currency ASC
  `);
};

export const getDailyOperatorPayments = async (
  filters: AccountingQueryFilters
): Promise<DailyAmountRow[]> => {
  return prisma.$queryRaw<DailyAmountRow[]>(Prisma.sql`
    SELECT
      TO_CHAR(op."paymentDate" AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS day,
      UPPER(op."currency") AS currency,
      COALESCE(SUM(op."amount"), 0) AS total_amount
    FROM "OperatorPayment" op
    WHERE op."status" = 'COMPLETED'
      AND op."paymentDate" >= ${filters.range.from}
      AND op."paymentDate" <= ${filters.range.to}
      ${currencyFilterSql("op", filters.currency)}
      ${operatorFilterSql("op", filters.operatorId)}
    GROUP BY day, UPPER(op."currency")
    ORDER BY day ASC, UPPER(op."currency") ASC
  `);
};

/**
 * Operator payables aggregated per Operator and Currency using COMPLETED allocations.
 */
export const getOperatorPayablesSummary = async (
  filters: AccountingQueryFilters
): Promise<OperatorPayableSqlRow[]> => {
  return prisma.$queryRaw<OperatorPayableSqlRow[]>(Prisma.sql`
    WITH completed_allocs AS (
      SELECT
        a."bookingId" AS booking_id,
        COALESCE(SUM(a."amount"), 0) AS allocated_paid
      FROM "OperatorPaymentAllocation" a
      INNER JOIN "OperatorPayment" op ON op."id" = a."operatorPaymentId"
      WHERE op."status" = 'COMPLETED'
      GROUP BY a."bookingId"
    )
    SELECT
      b."operatorId" AS operator_id,
      COALESCE(o."name", 'Unassigned Operator') AS operator_name,
      UPPER(b."currency") AS currency,
      COUNT(*) AS bookings_count,
      COUNT(*) FILTER (WHERE b."netPriceSnapshot" IS NOT NULL) AS costed_bookings_count,
      COUNT(*) FILTER (WHERE b."netPriceSnapshot" IS NULL) AS uncosted_bookings_count,
      COALESCE(SUM(CASE WHEN b."netPriceSnapshot" IS NOT NULL THEN b."netPriceSnapshot" ELSE 0 END), 0) AS total_operator_cost,
      COALESCE(SUM(COALESCE(ca.allocated_paid, 0)), 0) AS operator_paid_amount
    FROM "Booking" b
    LEFT JOIN "Operator" o ON o."id" = b."operatorId"
    LEFT JOIN completed_allocs ca ON ca.booking_id = b."id"
    WHERE b."status" IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED')
      AND b."createdAt" >= ${filters.range.from}
      AND b."createdAt" <= ${filters.range.to}
      ${currencyFilterSql("b", filters.currency)}
      ${operatorFilterSql("b", filters.operatorId)}
    GROUP BY b."operatorId", COALESCE(o."name", 'Unassigned Operator'), UPPER(b."currency")
    ORDER BY operator_name ASC, UPPER(b."currency") ASC
  `);
};
