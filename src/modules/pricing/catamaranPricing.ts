import AppError from "../../shared/utils/AppError.js";

export type CatamaranSeasonType = "STANDARD" | "PEAK";
export type CatamaranPriceBasis = "RECOMMENDED" | "NET" | "UNCONFIRMED";
export type CatamaranAddonPricingMode = "INCLUDED" | "PER_BOOKING" | "PER_GUEST" | "PER_HOUR";

export interface CatamaranProgramConfig {
  id: string;
  name: string;
  durationLabel: string;
  durationHours?: number | null;
  destinationIds?: string[];
  departureSchedules?: string[];
  includedGuests: number;
  maxGuests: number;
  recommendedSellingPrice: number | null;
  netSellingPrice: number | null;
  additionalGuestPrice: number;
  additionalGuestNetPrice?: number | null;
  peakRecommendedSellingPrice?: number | null;
  peakNetSellingPrice?: number | null;
  peakAdditionalGuestPrice?: number | null;
  peakAdditionalGuestNetPrice?: number | null;
  peakAvailable?: boolean;
  isActive?: boolean;
  notes?: string;
}

export interface CatamaranDestinationConfig {
  id: string;
  name: string;
  description?: string;
  departureSchedules?: string[];
  additionalPrice?: number;
  isActive?: boolean;
}

export interface CatamaranSeasonPeriodConfig {
  id: string;
  name: string;
  seasonType: CatamaranSeasonType;
  /** Supports YYYY-MM-DD or MM-DD (recurring yearly) */
  startDate: string;
  /** Supports YYYY-MM-DD or MM-DD (recurring yearly) */
  endDate: string;
  isAvailable?: boolean;
  notes?: string;
}

export interface CatamaranFoodMenuOptionConfig {
  id: string;
  name: string;
  description?: string;
  pricingMode: "INCLUDED" | "PER_GUEST" | "PER_BOOKING";
  price: number;
  minPax?: number;
  isActive?: boolean;
}

export interface CatamaranOptionalServiceConfig {
  id: string;
  name: string;
  description?: string;
  pricingMode: "PER_BOOKING" | "PER_GUEST" | "PER_HOUR";
  price: number;
  isActive?: boolean;
}

export interface CatamaranConfig {
  customerFacingPriceBasis?: CatamaranPriceBasis;
  departurePier?: string;
  oneFoodSetPerTrip?: boolean;
  foodMinPax?: number;
  programs: CatamaranProgramConfig[];
  destinations?: CatamaranDestinationConfig[];
  seasonPeriods?: CatamaranSeasonPeriodConfig[];
  foodMenuOptions?: CatamaranFoodMenuOptionConfig[];
  optionalServices?: CatamaranOptionalServiceConfig[];
  facilities?: string[];
  inclusions?: string[];
  exclusions?: string[];
  termsAndConditions?: string[];
  vatApplicable?: boolean;
}

export interface CatamaranSelectionInput {
  programId?: string | null;
  destinationId?: string | null;
  departureSchedule?: string | null;
  travelDate?: string | null;
  guests?: number;
  adults?: number;
  children?: number;
  infants?: number;
  foodMenuOptionIds?: string[];
  optionalServiceSelections?: Array<{ id: string; quantity?: number }>;
  currency?: string;
}

export interface CatamaranSelectedItemSnapshot {
  id: string;
  name: string;
  pricingMode: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
}

export interface CatamaranPricingSnapshot {
  packageType: "CATAMARAN";
  programId: string;
  programName: string;
  durationLabel: string;
  durationHours: number | null;
  destinationId: string | null;
  destinationName: string | null;
  destinationSurcharge: number;
  departureSchedule: string | null;
  travelDate: string | null;
  seasonType: CatamaranSeasonType;
  seasonPeriodName: string | null;
  priceBasisUsed: CatamaranPriceBasis;
  recommendedSellingPrice: number | null;
  netSellingPrice: number | null;
  appliedBasePrice: number;
  includedGuests: number;
  maxGuests: number;
  totalGuests: number;
  extraGuests: number;
  additionalGuestUnitPrice: number;
  additionalGuestTotal: number;
  selectedFoodOptions: CatamaranSelectedItemSnapshot[];
  foodTotal: number;
  selectedOptionalServices: CatamaranSelectedItemSnapshot[];
  optionalServicesTotal: number;
  subtotal: number;
  vatApplicable: boolean;
  currency: string;
  computedAt: string;
}

export function isCatamaranConfig(raw: unknown): raw is CatamaranConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  return Array.isArray(obj.programs) && obj.programs.length > 0;
}

export function validateCatamaranConfig(config: CatamaranConfig): string[] {
  const errors: string[] = [];
  if (!Array.isArray(config.programs) || config.programs.length === 0) {
    errors.push("At least one Catamaran program is required.");
    return errors;
  }

  for (const [idx, prog] of config.programs.entries()) {
    const label = prog.name?.trim() || `Program #${idx + 1}`;
    if (!prog.id?.trim()) errors.push(`${label}: id is required.`);
    if (!prog.name?.trim()) errors.push(`${label}: name is required.`);
    if (!prog.durationLabel?.trim()) errors.push(`${label}: durationLabel is required.`);
    if (!Number.isFinite(prog.includedGuests) || prog.includedGuests < 1) {
      errors.push(`${label}: includedGuests must be at least 1.`);
    }
    if (!Number.isFinite(prog.maxGuests) || prog.maxGuests < prog.includedGuests) {
      errors.push(`${label}: maxGuests must be >= includedGuests.`);
    }
    if (prog.recommendedSellingPrice !== null && prog.recommendedSellingPrice < 0) {
      errors.push(`${label}: recommendedSellingPrice cannot be negative.`);
    }
    if (prog.netSellingPrice !== null && prog.netSellingPrice < 0) {
      errors.push(`${label}: netSellingPrice cannot be negative.`);
    }
    if (prog.recommendedSellingPrice === null && prog.netSellingPrice === null) {
      errors.push(`${label}: at least one of recommendedSellingPrice or netSellingPrice must be set.`);
    }
    if (!Number.isFinite(prog.additionalGuestPrice) || prog.additionalGuestPrice < 0) {
      errors.push(`${label}: additionalGuestPrice cannot be negative.`);
    }
  }

  return errors;
}

function normalizeDateToMmDd(dateStr: string): string | null {
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(5, 10);
  }
  if (/^\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function isDateInPeriod(travelDate: string, startDate: string, endDate: string): boolean {
  const travelIso = travelDate.trim().slice(0, 10);
  const startTrim = startDate.trim();
  const endTrim = endDate.trim();

  // Exact YYYY-MM-DD range
  if (/^\d{4}-\d{2}-\d{2}$/.test(startTrim) && /^\d{4}-\d{2}-\d{2}$/.test(endTrim)) {
    return travelIso >= startTrim && travelIso <= endTrim;
  }

  // Recurring MM-DD range (handles wrap-around like 12-15 to 01-15)
  const travelMmDd = normalizeDateToMmDd(travelIso);
  const startMmDd = normalizeDateToMmDd(startTrim);
  const endMmDd = normalizeDateToMmDd(endTrim);
  if (!travelMmDd || !startMmDd || !endMmDd) return false;

  if (startMmDd <= endMmDd) {
    return travelMmDd >= startMmDd && travelMmDd <= endMmDd;
  }
  // Wraps across year boundary (e.g., Dec 15 -> Jan 15)
  return travelMmDd >= startMmDd || travelMmDd <= endMmDd;
}

export function resolveCatamaranSeason(
  config: CatamaranConfig,
  travelDate?: string | null
): { seasonType: CatamaranSeasonType; periodName: string | null; isAvailable: boolean } {
  const periods = Array.isArray(config.seasonPeriods) ? config.seasonPeriods : [];
  if (!travelDate || periods.length === 0) {
    return { seasonType: "STANDARD", periodName: null, isAvailable: true };
  }

  for (const period of periods) {
    if (isDateInPeriod(travelDate, period.startDate, period.endDate)) {
      return {
        seasonType: period.seasonType,
        periodName: period.name,
        isAvailable: period.isAvailable !== false,
      };
    }
  }

  return { seasonType: "STANDARD", periodName: null, isAvailable: true };
}

export function calculateCatamaranPricing(
  config: CatamaranConfig,
  input: CatamaranSelectionInput
): { snapshot: CatamaranPricingSnapshot; internalNetPrice: number | null } {
  const activePrograms = config.programs.filter((p) => p.isActive !== false);
  if (activePrograms.length === 0) {
    throw new AppError("No active Catamaran programs are configured for this service", 400);
  }

  const program = input.programId
    ? activePrograms.find((p) => p.id === input.programId)
    : activePrograms[0];

  if (!program) {
    throw new AppError("Selected Catamaran program does not exist or is inactive", 400);
  }

  // Validate seasonal availability
  const season = resolveCatamaranSeason(config, input.travelDate);
  if (!season.isAvailable) {
    throw new AppError(
      `Selected travel date is unavailable (${season.periodName || "seasonal closure"})`,
      400
    );
  }
  if (season.seasonType === "PEAK" && program.peakAvailable === false) {
    throw new AppError(
      `Program "${program.name}" is unavailable during Peak Season (${season.periodName || "Dec 15 – Feb 28"})`,
      400
    );
  }

  // Validate guest capacity
  const totalGuests =
    input.guests !== undefined && input.guests !== null
      ? Number(input.guests)
      : Math.max(1, Number(input.adults ?? 1)) +
        Math.max(0, Number(input.children ?? 0)) +
        Math.max(0, Number(input.infants ?? 0));

  if (!Number.isFinite(totalGuests) || totalGuests < 1) {
    throw new AppError("At least 1 guest is required for a Catamaran booking", 400);
  }
  if (totalGuests > program.maxGuests) {
    throw new AppError(
      `Guest count (${totalGuests}) exceeds maximum capacity (${program.maxGuests}) for ${program.name}`,
      400
    );
  }

  // Validate destination if provided or required
  const activeDestinations = (config.destinations || []).filter((d) => d.isActive !== false);
  let selectedDestination: CatamaranDestinationConfig | null = null;
  if (input.destinationId) {
    selectedDestination = activeDestinations.find((d) => d.id === input.destinationId) || null;
    if (!selectedDestination) {
      throw new AppError("Selected Catamaran destination does not exist or is inactive", 400);
    }
    if (
      Array.isArray(program.destinationIds) &&
      program.destinationIds.length > 0 &&
      !program.destinationIds.includes(selectedDestination.id)
    ) {
      throw new AppError(
        `Destination "${selectedDestination.name}" is not available for program "${program.name}"`,
        400
      );
    }
  }

  // Resolve base price & net price according to season + price basis
  const isPeak = season.seasonType === "PEAK";
  const recPrice =
    isPeak && program.peakRecommendedSellingPrice !== undefined && program.peakRecommendedSellingPrice !== null
      ? Number(program.peakRecommendedSellingPrice)
      : program.recommendedSellingPrice !== null
        ? Number(program.recommendedSellingPrice)
        : null;

  const netPrice =
    isPeak && program.peakNetSellingPrice !== undefined && program.peakNetSellingPrice !== null
      ? Number(program.peakNetSellingPrice)
      : program.netSellingPrice !== null
        ? Number(program.netSellingPrice)
        : null;

  const priceBasisUsed: CatamaranPriceBasis = config.customerFacingPriceBasis ?? "UNCONFIRMED";
  let appliedBasePrice: number;
  if (priceBasisUsed === "NET") {
    appliedBasePrice = netPrice ?? recPrice ?? 0;
  } else {
    appliedBasePrice = recPrice ?? netPrice ?? 0;
  }

  if (!Number.isFinite(appliedBasePrice) || appliedBasePrice < 0) {
    throw new AppError(`Invalid base price configured for program "${program.name}"`, 400);
  }

  // Additional guest calculation (respects season + priceBasisUsed)
  const extraGuests = Math.max(0, totalGuests - program.includedGuests);
  const extraRec =
    isPeak && program.peakAdditionalGuestPrice !== undefined && program.peakAdditionalGuestPrice !== null
      ? Number(program.peakAdditionalGuestPrice)
      : Number(program.additionalGuestPrice ?? 0);
  const extraNet =
    isPeak &&
    program.peakAdditionalGuestNetPrice !== undefined &&
    program.peakAdditionalGuestNetPrice !== null
      ? Number(program.peakAdditionalGuestNetPrice)
      : program.additionalGuestNetPrice !== undefined && program.additionalGuestNetPrice !== null
        ? Number(program.additionalGuestNetPrice)
        : extraRec;
  const additionalGuestUnitPrice = priceBasisUsed === "NET" ? extraNet : extraRec;
  const additionalGuestTotal = Math.round(extraGuests * additionalGuestUnitPrice * 100) / 100;
  const additionalGuestNetTotal = Math.round(extraGuests * extraNet * 100) / 100;

  // Destination surcharge
  const destinationSurcharge = Math.round(Number(selectedDestination?.additionalPrice ?? 0) * 100) / 100;

  // Food menu options (enforces oneSetPerTrip & minPax when configured)
  const requestedFoodIds = input.foodMenuOptionIds || [];
  if (config.oneFoodSetPerTrip && requestedFoodIds.length > 1) {
    throw new AppError("Only one food menu set may be selected per trip", 400);
  }
  const activeFoodOptions = (config.foodMenuOptions || []).filter((f) => f.isActive !== false);
  const selectedFoodOptions: CatamaranSelectedItemSnapshot[] = [];
  for (const foodId of requestedFoodIds) {
    const food = activeFoodOptions.find((f) => f.id === foodId);
    if (!food) {
      throw new AppError(`Selected food menu option "${foodId}" is not available`, 400);
    }
    const minPax = food.minPax ?? config.foodMinPax ?? 0;
    if (minPax > 0 && totalGuests < minPax) {
      throw new AppError(
        `Food menu "${food.name}" requires a minimum of ${minPax} guests (currently ${totalGuests})`,
        400
      );
    }
    const unitPrice = food.pricingMode === "INCLUDED" ? 0 : Number(food.price ?? 0);
    const quantity = food.pricingMode === "PER_GUEST" ? totalGuests : 1;
    const subtotal = Math.round(unitPrice * quantity * 100) / 100;
    selectedFoodOptions.push({
      id: food.id,
      name: food.name,
      pricingMode: food.pricingMode,
      unitPrice,
      quantity,
      subtotal,
    });
  }
  const foodTotal = Math.round(
    selectedFoodOptions.reduce((sum, item) => sum + item.subtotal, 0) * 100
  ) / 100;

  // Optional onboard services
  const activeOptionalServices = (config.optionalServices || []).filter((s) => s.isActive !== false);
  const selectedOptionalServices: CatamaranSelectedItemSnapshot[] = [];
  for (const sel of input.optionalServiceSelections || []) {
    const svc = activeOptionalServices.find((s) => s.id === sel.id);
    if (!svc) {
      throw new AppError(`Selected optional onboard service "${sel.id}" is not available`, 400);
    }
    const unitPrice = Number(svc.price ?? 0);
    const quantity =
      svc.pricingMode === "PER_GUEST"
        ? totalGuests
        : Math.max(1, Number(sel.quantity ?? 1));
    const subtotal = Math.round(unitPrice * quantity * 100) / 100;
    selectedOptionalServices.push({
      id: svc.id,
      name: svc.name,
      pricingMode: svc.pricingMode,
      unitPrice,
      quantity,
      subtotal,
    });
  }
  const optionalServicesTotal = Math.round(
    selectedOptionalServices.reduce((sum, item) => sum + item.subtotal, 0) * 100
  ) / 100;

  const subtotal =
    Math.round(
      (appliedBasePrice + additionalGuestTotal + destinationSurcharge + foodTotal + optionalServicesTotal) *
        100
    ) / 100;

  const snapshot: CatamaranPricingSnapshot = {
    packageType: "CATAMARAN",
    programId: program.id,
    programName: program.name,
    durationLabel: program.durationLabel,
    durationHours: program.durationHours ?? null,
    destinationId: selectedDestination?.id ?? null,
    destinationName: selectedDestination?.name ?? null,
    destinationSurcharge,
    departureSchedule: input.departureSchedule?.trim() || null,
    travelDate: input.travelDate?.trim() || null,
    seasonType: season.seasonType,
    seasonPeriodName: season.periodName,
    priceBasisUsed,
    recommendedSellingPrice: recPrice,
    netSellingPrice: netPrice,
    appliedBasePrice,
    includedGuests: program.includedGuests,
    maxGuests: program.maxGuests,
    totalGuests,
    extraGuests,
    additionalGuestUnitPrice,
    additionalGuestTotal,
    selectedFoodOptions,
    foodTotal,
    selectedOptionalServices,
    optionalServicesTotal,
    subtotal,
    vatApplicable: config.vatApplicable !== false,
    currency: input.currency || "THB",
    computedAt: new Date().toISOString(),
  };

  const internalNetPrice =
    netPrice !== null
      ? Math.round((netPrice + additionalGuestNetTotal + destinationSurcharge + foodTotal + optionalServicesTotal) * 100) / 100
      : null;

  return { snapshot, internalNetPrice };
}
