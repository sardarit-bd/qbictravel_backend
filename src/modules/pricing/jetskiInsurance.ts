import AppError from "../../shared/utils/AppError.js";

export type JetskiInsurancePricingBasis = "PER_BOOKING" | "PER_JETSKI";

export interface JetskiInsuranceConfig {
  enabled: boolean;
  price: number;
  maxCoverage: number;
  pricingBasis?: JetskiInsurancePricingBasis;
  currency?: string;
  description?: string;
}

export interface JetskiInsuranceSnapshot {
  selected: boolean;
  unitPrice: number;
  maxCoverage: number;
  pricingBasisUsed: JetskiInsurancePricingBasis;
  unitCount: number;
  insuranceTotal: number;
  currency: string;
  overridePriceApplied: boolean;
  computedAt: string;
}

export interface JetskiInsuranceAmendmentAudit {
  changedBy: string;
  changedAt: string;
  previousSelected: boolean;
  newSelected: boolean;
  previousTotal: number;
  newTotal: number;
  priceDifference: number;
}

export const DEFAULT_JETSKI_INSURANCE_CONFIG: JetskiInsuranceConfig = {
  enabled: false,
  price: 1000,
  maxCoverage: 50000,
  pricingBasis: "PER_JETSKI",
  currency: "THB",
  description: "Optional damage coverage up to THB 50,000 for accidental Jet Ski damage.",
};

export function extractJetskiInsuranceConfig(
  metadata: Record<string, unknown> | null | undefined
): JetskiInsuranceConfig | null {
  const raw = metadata?.jetskiInsuranceConfig;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const price = Number(obj.price ?? 1000);
  const maxCoverage = Number(obj.maxCoverage ?? 50000);
  const rawBasis = String(obj.pricingBasis || "PER_JETSKI").toUpperCase();
  const pricingBasis: JetskiInsurancePricingBasis =
    rawBasis === "PER_BOOKING" ? "PER_BOOKING" : "PER_JETSKI";

  return {
    enabled: Boolean(obj.enabled),
    price: Number.isFinite(price) && price >= 0 ? price : 1000,
    maxCoverage: Number.isFinite(maxCoverage) && maxCoverage >= 0 ? maxCoverage : 50000,
    pricingBasis,
    currency: typeof obj.currency === "string" && obj.currency.trim() ? obj.currency.trim() : "THB",
    description: typeof obj.description === "string" ? obj.description : undefined,
  };
}

export function calculateJetskiInsurance(input: {
  editorType?: string | null;
  config: JetskiInsuranceConfig | null;
  selected: boolean;
  jetskiUnits?: number;
  currency?: string;
  allowWhenDisabledForAmendment?: boolean;
  overrideUnitPrice?: number | null;
}): JetskiInsuranceSnapshot | null {
  const normalizedType = String(input.editorType || "").trim().toUpperCase();
  if (input.selected && normalizedType !== "JETSKI") {
    throw new AppError("Jet Ski Damage Insurance is only available for JETSKI packages", 400);
  }

  if (normalizedType !== "JETSKI") {
    return null;
  }

  const cfg = input.config ?? DEFAULT_JETSKI_INSURANCE_CONFIG;
  const currency = input.currency || cfg.currency || "THB";
  const pricingBasisUsed: JetskiInsurancePricingBasis =
    cfg.pricingBasis === "PER_BOOKING" ? "PER_BOOKING" : "PER_JETSKI";

  if (!input.selected) {
    return {
      selected: false,
      unitPrice: cfg.price,
      maxCoverage: cfg.maxCoverage,
      pricingBasisUsed,
      unitCount: 0,
      insuranceTotal: 0,
      currency,
      overridePriceApplied: false,
      computedAt: new Date().toISOString(),
    };
  }

  if (!cfg.enabled && !input.allowWhenDisabledForAmendment) {
    throw new AppError("Jet Ski Damage Insurance is not enabled for this package", 400);
  }

  const hasOverride =
    input.overrideUnitPrice !== undefined &&
    input.overrideUnitPrice !== null &&
    Number.isFinite(Number(input.overrideUnitPrice)) &&
    Number(input.overrideUnitPrice) >= 0;

  const unitPrice = hasOverride ? Number(input.overrideUnitPrice) : cfg.price;
  const unitCount =
    pricingBasisUsed === "PER_JETSKI" ? Math.max(1, Number(input.jetskiUnits ?? 1)) : 1;
  const insuranceTotal = Math.round(unitPrice * unitCount * 100) / 100;

  return {
    selected: true,
    unitPrice,
    maxCoverage: cfg.maxCoverage,
    pricingBasisUsed,
    unitCount,
    insuranceTotal,
    currency,
    overridePriceApplied: hasOverride,
    computedAt: new Date().toISOString(),
  };
}
