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
  customerCollections: number;
  customerRefunds: number;
  netCustomerCollections: number;
  customerOutstandingBalance: number;
  unpaidBookingsBalance: number;
  partiallyPaidBookingsBalance: number;
  operatorTotalCost: number;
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
  bookingRevenue: number;
  customerCollections: number;
  successfulRefunds: number;
  netCustomerCollections: number;
  customerOutstandingBalance: number;
  operatorCosts: number;
  operatorPayments: number;
  operatorOutstandingBalance: number;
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
  operatorPaidAmount: number;
  operatorOutstandingBalance: number;
}
