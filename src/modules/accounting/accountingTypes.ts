export const BUSINESS_TIMEZONE = "Asia/Bangkok";

export const ELIGIBLE_BOOKING_STATUSES = ["CONFIRMED", "IN_PROGRESS", "COMPLETED"] as const;

export type DateRangePreset = "today" | "7d" | "30d" | "month" | "quarter";

export interface AccountingDateRange {
  from: Date;
  to: Date;
  fromDate: string; // YYYY-MM-DD in Asia/Bangkok
  toDate: string;   // YYYY-MM-DD in Asia/Bangkok
  timezone: typeof BUSINESS_TIMEZONE;
}

export interface AccountingQueryFilters {
  range: AccountingDateRange;
  currency?: string;
  operatorId?: string;
}

export interface CurrencyAccountingSummary {
  currency: string;
  bookingRevenue: number;
  costedBookingRevenue: number;
  eligibleCostedRefunds: number;
  customerCollections: number;
  customerRefunds: number;
  netCustomerCollections: number;
  customerOutstandingBalance: number;
  unpaidBookingsBalance: number;
  partiallyPaidBookingsBalance: number;
  operatorTotalCost: number;
  /** Completed operator payments made within the selected paymentDate range (cash basis). */
  periodOperatorPayments: number;
  /** @deprecated Alias for periodOperatorPayments kept for backward compatibility. */
  operatorPaidAmount: number;
  operatorOutstandingBalance: number;
  accrualGrossProfit: number | null;
  cashGrossProfit: number;
  eligibleBookingsCount: number;
  costedBookingsCount: number;
  uncostedBookingsCount: number;
  unassignedOperatorBookingsCount: number;
}

export interface DailyAccountingRow {
  date: string; // YYYY-MM-DD in Asia/Bangkok
  currency: string;
  openingCustomerReceivables: number;
  bookingRevenue: number;
  customerCollections: number;
  successfulRefunds: number;
  netCustomerCollections: number;
  closingCustomerReceivables: number;
  openingOperatorPayables: number;
  operatorCosts: number;
  operatorPayments: number;
  closingOperatorPayables: number;
  accrualGrossProfit: number | null;
  cashGrossProfit: number;
  uncostedBookingCount: number;
  unassignedOperatorBookingCount: number;
}

export interface OperatorPayableRow {
  operatorId: string | null;
  operatorName: string;
  currency: string;
  bookingsCount: number;
  costedBookingsCount: number;
  uncostedBookingsCount: number;
  totalOperatorCost: number;
  /** Completed allocations associated with bookings in the selected booking cohort. */
  allocatedOperatorPaid: number;
  /** @deprecated Alias for allocatedOperatorPaid kept for backward compatibility. */
  operatorPaidAmount: number;
  operatorOutstandingBalance: number;
}
