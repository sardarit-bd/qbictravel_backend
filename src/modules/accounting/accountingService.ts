import AppError from "../../shared/utils/AppError.js";
import { parsePagination, parseUuidQuery } from "../../shared/utils/pagination.js";
import { resolveAccountingDateRange } from "./accountingDateUtils.js";
import * as repo from "./accountingRepository.js";
import {
  ELIGIBLE_BOOKING_STATUSES,
  type AccountingQueryFilters,
  type CurrencyAccountingSummary,
  type DailyAccountingRow,
  type OperatorPayableRow,
} from "./accountingTypes.js";

const money = (value: unknown): number => Math.round(Number(value ?? 0) * 100) / 100;

export const parseAccountingFilters = (query: Record<string, unknown>): AccountingQueryFilters => {
  const range = resolveAccountingDateRange(query);

  let currency: string | undefined;
  if (query.currency !== undefined && query.currency !== "") {
    if (typeof query.currency !== "string" || !/^[A-Za-z]{3}$/.test(query.currency.trim())) {
      throw new AppError("Invalid currency. Expected a 3-letter ISO currency code (e.g. THB, USD).", 400);
    }
    currency = query.currency.trim().toUpperCase();
  }

  const operatorId = parseUuidQuery(query.operatorId, "operatorId");

  return { range, currency, operatorId };
};

export const getAccountingSummary = async (query: Record<string, unknown>) => {
  const filters = parseAccountingFilters(query);

  const [bookings, collections, refunds, outstanding, operatorPaid] = await Promise.all([
    repo.getBookingSummaryByCurrency(filters),
    repo.getCustomerCollectionsByCurrency(filters),
    repo.getCustomerRefundsByCurrency(filters),
    repo.getCustomerOutstandingByCurrency(filters),
    repo.getOperatorPaymentsByCurrency(filters),
  ]);

  const currencies = new Set<string>([
    ...bookings.map((r) => r.currency),
    ...collections.map((r) => r.currency),
    ...refunds.map((r) => r.currency),
    ...outstanding.map((r) => r.currency),
    ...operatorPaid.map((r) => r.currency),
  ]);

  const bookingMap = new Map(bookings.map((r) => [r.currency, r]));
  const collectionMap = new Map(collections.map((r) => [r.currency, r]));
  const refundMap = new Map(refunds.map((r) => [r.currency, r]));
  const outstandingMap = new Map(outstanding.map((r) => [r.currency, r]));
  const opPaidMap = new Map(operatorPaid.map((r) => [r.currency, r]));

  const byCurrency: CurrencyAccountingSummary[] = [...currencies].sort().map((currency) => {
    const b = bookingMap.get(currency);
    const c = collectionMap.get(currency);
    const r = refundMap.get(currency);
    const o = outstandingMap.get(currency);
    const op = opPaidMap.get(currency);

    const bookingRevenue = money(b?.booking_revenue);
    const costedBookingRevenue = money(b?.costed_booking_revenue);
    const customerCollections = money(c?.customer_collections);
    const customerRefunds = money(r?.customer_refunds);
    const eligibleCostedRefunds = money(r?.eligible_costed_refunds);
    const netCustomerCollections = Math.max(0, money(customerCollections - customerRefunds));

    const customerOutstandingBalance = money(o?.total_outstanding);
    const unpaidBookingsBalance = money(o?.unpaid_outstanding);
    const partiallyPaidBookingsBalance = money(o?.partially_paid_outstanding);

    const operatorTotalCost = money(b?.operator_total_cost);
    const periodOperatorPayments = money(op?.operator_paid);
    const operatorOutstandingBalance = Math.max(0, money(operatorTotalCost - periodOperatorPayments));

    const eligibleBookingsCount = Number(b?.eligible_bookings_count ?? 0);
    const costedBookingsCount = Number(b?.costed_bookings_count ?? 0);
    const uncostedBookingsCount = Number(b?.uncosted_bookings_count ?? 0);
    const unassignedOperatorBookingsCount = Number(b?.unassigned_operator_bookings_count ?? 0);

    // Option A: Eligible successful refunds reduce Accrual Gross Profit (credit memo)
    const accrualGrossProfit =
      costedBookingsCount > 0
        ? money(costedBookingRevenue - eligibleCostedRefunds - operatorTotalCost)
        : null;
    const cashGrossProfit = money(netCustomerCollections - periodOperatorPayments);

    return {
      currency,
      bookingRevenue,
      costedBookingRevenue,
      eligibleCostedRefunds,
      customerCollections,
      customerRefunds,
      netCustomerCollections,
      customerOutstandingBalance,
      unpaidBookingsBalance,
      partiallyPaidBookingsBalance,
      operatorTotalCost,
      periodOperatorPayments,
      operatorPaidAmount: periodOperatorPayments,
      operatorOutstandingBalance,
      accrualGrossProfit,
      cashGrossProfit,
      eligibleBookingsCount,
      costedBookingsCount,
      uncostedBookingsCount,
      unassignedOperatorBookingsCount,
    };
  });

  return {
    filters: {
      fromDate: filters.range.fromDate,
      toDate: filters.range.toDate,
      timezone: filters.range.timezone,
      currency: filters.currency ?? null,
      operatorId: filters.operatorId ?? null,
    },
    accountingBasis: {
      eligibleBookingStatuses: ELIGIBLE_BOOKING_STATUSES,
      bookingRevenueDateBasis: "Booking.createdAt (Asia/Bangkok)",
      customerCollectionsDateBasis: "COALESCE(Payment.receivedAt, Payment.paymentDate, Payment.createdAt) (Asia/Bangkok)",
      customerRefundsDateBasis: "PaymentRefund.createdAt (Asia/Bangkok)",
      operatorPaymentsDateBasis: "OperatorPayment.paymentDate (Asia/Bangkok)",
    },
    byCurrency,
  };
};

export const getDailyAccountingReport = async (query: Record<string, unknown>) => {
  const filters = parseAccountingFilters(query);

  const [
    openingCustRows,
    openingOpRows,
    dailyBookings,
    dailyCollections,
    dailyRefunds,
    dailyOpPayments,
  ] = await Promise.all([
    repo.getOpeningCustomerReceivablesByCurrency(filters),
    repo.getOpeningOperatorPayablesByCurrency(filters),
    repo.getDailyBookingMetrics(filters),
    repo.getDailyCustomerCollections(filters),
    repo.getDailyCustomerRefunds(filters),
    repo.getDailyOperatorPayments(filters),
  ]);

  const runningCustomerBalance = new Map<string, number>(
    openingCustRows.map((r) => [r.currency, money(r.opening_balance)])
  );
  const runningOperatorBalance = new Map<string, number>(
    openingOpRows.map((r) => [r.currency, money(r.opening_balance)])
  );

  const keys = new Set<string>();
  const makeKey = (day: string, currency: string) => `${day}::${currency}`;

  const bookingMap = new Map(dailyBookings.map((r) => {
    const k = makeKey(r.day, r.currency);
    keys.add(k);
    return [k, r];
  }));
  const collectionMap = new Map(dailyCollections.map((r) => {
    const k = makeKey(r.day, r.currency);
    keys.add(k);
    return [k, r];
  }));
  const refundMap = new Map(dailyRefunds.map((r) => {
    const k = makeKey(r.day, r.currency);
    keys.add(k);
    return [k, r];
  }));
  const opPayMap = new Map(dailyOpPayments.map((r) => {
    const k = makeKey(r.day, r.currency);
    keys.add(k);
    return [k, r];
  }));

  // Sort chronologically by date then currency so running balances carry forward accurately
  const rows: DailyAccountingRow[] = [...keys].sort().map((key) => {
    const [date, currency] = key.split("::") as [string, string];
    const b = bookingMap.get(key);
    const c = collectionMap.get(key);
    const r = refundMap.get(key);
    const op = opPayMap.get(key);

    const bookingRevenue = money(b?.booking_revenue);
    const costedBookingRevenue = money(b?.costed_booking_revenue);
    const customerCollections = money(c?.total_amount);
    const successfulRefunds = money(r?.total_amount);
    const eligibleCostedRefunds = money(r?.eligible_costed_amount);
    const netCustomerCollections = Math.max(0, money(customerCollections - successfulRefunds));

    // Running Customer Receivables (Option A: refunds are credit memos, not added back as customer debt)
    const openingCustomerReceivables = runningCustomerBalance.get(currency) ?? 0;
    const closingCustomerReceivables = Math.max(
      0,
      money(openingCustomerReceivables + bookingRevenue - customerCollections)
    );
    runningCustomerBalance.set(currency, closingCustomerReceivables);

    // Running Operator Payables
    const operatorCosts = money(b?.operator_costs);
    const operatorPayments = money(op?.total_amount);
    const openingOperatorPayables = runningOperatorBalance.get(currency) ?? 0;
    const closingOperatorPayables = Math.max(
      0,
      money(openingOperatorPayables + operatorCosts - operatorPayments)
    );
    runningOperatorBalance.set(currency, closingOperatorPayables);

    const costedCount = Number(b?.costed_count ?? 0);
    const uncostedBookingCount = Number(b?.uncosted_count ?? 0);
    const unassignedOperatorBookingCount = Number(b?.unassigned_operator_count ?? 0);

    const accrualGrossProfit =
      costedCount > 0
        ? money(costedBookingRevenue - eligibleCostedRefunds - operatorCosts)
        : null;
    const cashGrossProfit = money(netCustomerCollections - operatorPayments);

    return {
      date,
      currency,
      openingCustomerReceivables,
      bookingRevenue,
      customerCollections,
      successfulRefunds,
      netCustomerCollections,
      closingCustomerReceivables,
      openingOperatorPayables,
      operatorCosts,
      operatorPayments,
      closingOperatorPayables,
      accrualGrossProfit,
      cashGrossProfit,
      uncostedBookingCount,
      unassignedOperatorBookingCount,
    };
  });

  return {
    filters: {
      fromDate: filters.range.fromDate,
      toDate: filters.range.toDate,
      timezone: filters.range.timezone,
      currency: filters.currency ?? null,
      operatorId: filters.operatorId ?? null,
    },
    rows,
  };
};

export const getOperatorPayablesReport = async (query: Record<string, unknown>) => {
  const filters = parseAccountingFilters(query);
  const { page, limit, skip } = parsePagination(query);

  const rawRows = await repo.getOperatorPayablesSummary(filters);
  const items: OperatorPayableRow[] = rawRows.map((row) => {
    const totalOperatorCost = money(row.total_operator_cost);
    const allocatedOperatorPaid = money(row.operator_paid_amount);
    return {
      operatorId: row.operator_id,
      operatorName: row.operator_name || "Unassigned Operator",
      currency: row.currency,
      bookingsCount: Number(row.bookings_count ?? 0),
      costedBookingsCount: Number(row.costed_bookings_count ?? 0),
      uncostedBookingsCount: Number(row.uncosted_bookings_count ?? 0),
      totalOperatorCost,
      allocatedOperatorPaid,
      operatorPaidAmount: allocatedOperatorPaid,
      operatorOutstandingBalance: Math.max(0, money(totalOperatorCost - allocatedOperatorPaid)),
    };
  });

  return {
    filters: {
      fromDate: filters.range.fromDate,
      toDate: filters.range.toDate,
      timezone: filters.range.timezone,
      currency: filters.currency ?? null,
      operatorId: filters.operatorId ?? null,
    },
    items: items.slice(skip, skip + limit),
    pagination: {
      page,
      limit,
      total: items.length,
      totalPages: Math.ceil(items.length / limit),
    },
  };
};

export const getAccountingReconciliation = async (query: Record<string, unknown>) => {
  const summary = await getAccountingSummary(query);
  const byCurrency = summary.byCurrency.map((row) => ({
    currency: row.currency,
    bookingRevenue: row.bookingRevenue,
    customerCollections: row.customerCollections,
    customerRefunds: row.customerRefunds,
    netCustomerCollections: row.netCustomerCollections,
    customerOutstandingBalance: row.customerOutstandingBalance,
    operatorTotalCost: row.operatorTotalCost,
    periodOperatorPayments: row.periodOperatorPayments,
    operatorPaidAmount: row.periodOperatorPayments,
    operatorOutstandingBalance: row.operatorOutstandingBalance,
    netCashPosition: money(row.netCustomerCollections - row.periodOperatorPayments),
    uncostedBookingsCount: row.uncostedBookingsCount,
    unassignedOperatorBookingsCount: row.unassignedOperatorBookingsCount,
  }));

  return {
    filters: summary.filters,
    byCurrency,
  };
};
