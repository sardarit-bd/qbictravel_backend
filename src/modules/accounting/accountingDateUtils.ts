import AppError from "../../shared/utils/AppError.js";
import { BUSINESS_TIMEZONE, type AccountingDateRange, type DateRangePreset } from "./accountingTypes.js";

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const BANGKOK_OFFSET = "+07:00";

/**
 * Formats any Date into a YYYY-MM-DD calendar date in Asia/Bangkok (UTC+7).
 */
export const toBangkokDateString = (date: Date): string => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
};

/**
 * Converts a YYYY-MM-DD calendar date in Asia/Bangkok to its exact UTC start/end Date.
 */
export const bangkokStartOfDay = (ymd: string): Date => new Date(`${ymd}T00:00:00.000${BANGKOK_OFFSET}`);
export const bangkokEndOfDay = (ymd: string): Date => new Date(`${ymd}T23:59:59.999${BANGKOK_OFFSET}`);

const shiftYmd = (ymd: string, deltaDays: number): string => {
  const base = bangkokStartOfDay(ymd);
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return toBangkokDateString(base);
};

export const resolveAccountingDateRange = (
  query: Record<string, unknown>,
  now: Date = new Date()
): AccountingDateRange => {
  const todayYmd = toBangkokDateString(now);
  const preset = typeof query.preset === "string" ? (query.preset.trim().toLowerCase() as DateRangePreset) : undefined;
  const rawFrom = typeof query.from === "string" && query.from.trim() ? query.from.trim() : undefined;
  const rawTo = typeof query.to === "string" && query.to.trim() ? query.to.trim() : undefined;

  let fromDate: string;
  let toDate: string;

  if (rawFrom || rawTo) {
    if (rawFrom && !DATE_ONLY_REGEX.test(rawFrom)) {
      throw new AppError("Invalid from date. Expected YYYY-MM-DD.", 400);
    }
    if (rawTo && !DATE_ONLY_REGEX.test(rawTo)) {
      throw new AppError("Invalid to date. Expected YYYY-MM-DD.", 400);
    }
    fromDate = rawFrom ?? rawTo ?? todayYmd;
    toDate = rawTo ?? todayYmd;
  } else if (preset) {
    toDate = todayYmd;
    const [yearStr, monthStr] = todayYmd.split("-");
    const year = Number(yearStr);
    const month = Number(monthStr);

    if (preset === "today") {
      fromDate = todayYmd;
    } else if (preset === "7d") {
      fromDate = shiftYmd(todayYmd, -6);
    } else if (preset === "30d") {
      fromDate = shiftYmd(todayYmd, -29);
    } else if (preset === "month") {
      fromDate = `${yearStr}-${monthStr}-01`;
    } else if (preset === "quarter") {
      const quarterStartMonth = Math.floor((month - 1) / 3) * 3 + 1;
      fromDate = `${year}-${String(quarterStartMonth).padStart(2, "0")}-01`;
    } else {
      throw new AppError("Invalid preset. Supported presets: today, 7d, 30d, month, quarter.", 400);
    }
  } else {
    // Default: last 30 days in Asia/Bangkok
    toDate = todayYmd;
    fromDate = shiftYmd(todayYmd, -29);
  }

  const from = bangkokStartOfDay(fromDate);
  const to = bangkokEndOfDay(toDate);

  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw new AppError("Invalid date range.", 400);
  }
  if (from.getTime() > to.getTime()) {
    throw new AppError("The from date must not be after the to date.", 400);
  }

  return {
    from,
    to,
    fromDate,
    toDate,
    timezone: BUSINESS_TIMEZONE,
  };
};
