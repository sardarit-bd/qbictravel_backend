import AppError from "../../shared/utils/AppError.js";

export interface BuggyDurationOption {
  id: string;
  durationValue: number;
  durationUnit: "MINUTES" | "HOURS";
  label?: string;
  driverPrice: number;
  passengerPrice: number;
  routeDescription?: string;
  isActive: boolean;
}

export interface BuggyPricingConfig {
  riderPrice: number;
  adultPassengerPrice: number;
  childPassengerPrice: number;
  currency?: string;
  durationOptions?: BuggyDurationOption[];
}

export interface BuggyPricingInput {
  buggyQuantity?: number;
  riders?: number;
  riderQuantity?: number;
  passengerQuantity?: number;
  adultPassengers?: number;
  childPassengers?: number;
  durationOptionId?: string;
  maxCapacityPerBuggy?: number;
  currency?: string;
}

export interface BuggyPricingSnapshot {
  currency: string;
  packageId?: string;
  optionName?: string;
  model?: string | null;
  durationMinutes?: number;
  unitPrice?: number;
  buggyQuantity: number;
  buggySubtotal?: number;
  maxCapacityPerBuggy: number;
  riderQuantity: number;
  riderPrice: number;
  adultPassengerQuantity: number;
  adultPassengerPrice: number;
  childPassengerQuantity: number;
  childPassengerPrice: number;
  riderSubtotal: number;
  adultPassengerSubtotal: number;
  childPassengerSubtotal: number;
  totalOccupants: number;
  subtotal: number;
  driverQuantity?: number;
  driverUnitPrice?: number;
  passengerQuantity?: number;
  passengerUnitPrice?: number;
  passengerSubtotal?: number;
  durationOptionId?: string;
  durationLabel?: string;
  routeDescription?: string;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function isBuggyPricingConfig(value: unknown): value is BuggyPricingConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.riderPrice === "number" ||
    typeof v.adultPassengerPrice === "number" ||
    typeof v.childPassengerPrice === "number" ||
    (Array.isArray(v.durationOptions) && v.durationOptions.length > 0)
  );
}

/**
 * Shared backend Buggy pricing & occupancy calculation engine.
 *
 * Duration-based mode (when `config.durationOptions` is non-empty):
 *   Validates `durationOptionId` against active options and calculates:
 *   Total = (Driver/Rider Quantity × option.driverPrice)
 *         + (Passenger Quantity × option.passengerPrice)
 *
 * Legacy mode (when `config.durationOptions` is empty/absent):
 *   Total = (Rider Quantity × Rider Price)
 *         + (Adult Passenger Quantity × Adult Passenger Price)
 *         + (Child Passenger Quantity × Child Passenger Price)
 */
export function calculateBuggyPricing(
  config: BuggyPricingConfig,
  input: BuggyPricingInput
): BuggyPricingSnapshot {
  const currency = config.currency || input.currency || "THB";
  const maxCapacityPerBuggy = Math.max(1, Math.floor(Number(input.maxCapacityPerBuggy ?? 2)));

  let selectedOption: BuggyDurationOption | undefined;
  const durationOptions = Array.isArray(config.durationOptions) ? config.durationOptions : [];
  if (durationOptions.length > 0) {
    const activeOptions = durationOptions.filter((o) => o && o.isActive);
    if (activeOptions.length === 0) {
      throw new AppError("No active Buggy duration options are configured", 400);
    }
    if (!input.durationOptionId) {
      throw new AppError("Please select a Buggy duration option", 400);
    }
    selectedOption = durationOptions.find((o) => o && o.id === input.durationOptionId);
    if (!selectedOption || !selectedOption.isActive) {
      throw new AppError("Selected Buggy duration option is invalid or inactive", 400);
    }
  } else if (input.durationOptionId) {
    throw new AppError("Selected Buggy duration option is invalid or inactive", 400);
  }

  if (selectedOption) {
    const rawDrivers =
      input.riderQuantity !== undefined
        ? Number(input.riderQuantity)
        : input.riders !== undefined && Number(input.riders) > 0
          ? Number(input.riders)
          : Number(input.buggyQuantity ?? 1);
    if (!Number.isFinite(rawDrivers) || !Number.isInteger(rawDrivers) || rawDrivers < 1) {
      throw new AppError("Driver/Rider quantity must be at least 1", 400);
    }

    const rawPassengers =
      input.passengerQuantity !== undefined
        ? Number(input.passengerQuantity)
        : Number(input.adultPassengers ?? 0);
    if (!Number.isFinite(rawPassengers) || !Number.isInteger(rawPassengers) || rawPassengers < 0) {
      throw new AppError("Passenger quantity cannot be negative", 400);
    }

    const driverUnitPrice = Number(selectedOption.driverPrice ?? 0);
    const passengerUnitPrice = Number(selectedOption.passengerPrice ?? 0);
    if (!Number.isFinite(driverUnitPrice) || driverUnitPrice <= 0) {
      throw new AppError("Selected Buggy duration option has an invalid driver price", 400);
    }
    if (!Number.isFinite(passengerUnitPrice) || passengerUnitPrice < 0) {
      throw new AppError("Selected Buggy duration option has an invalid passenger price", 400);
    }

    const maxAllowedPassengers = rawDrivers * maxCapacityPerBuggy;
    if (rawPassengers > maxAllowedPassengers) {
      throw new AppError(
        `Selected ${rawDrivers} Buggy driver(s) accommodate a maximum of ${maxAllowedPassengers} passenger(s) (${rawPassengers} requested)`,
        400
      );
    }

    const riderSubtotal = round2(rawDrivers * driverUnitPrice);
    const passengerSubtotal = round2(rawPassengers * passengerUnitPrice);
    const subtotal = round2(riderSubtotal + passengerSubtotal);

    const durationLabel =
      selectedOption.label?.trim() ||
      `${selectedOption.durationValue} ${
        selectedOption.durationUnit === "HOURS"
          ? selectedOption.durationValue === 1
            ? "Hour"
            : "Hours"
          : "Minutes"
      }`;

    return {
      currency,
      buggyQuantity: rawDrivers,
      maxCapacityPerBuggy,
      riderQuantity: rawDrivers,
      riderPrice: driverUnitPrice,
      adultPassengerQuantity: rawPassengers,
      adultPassengerPrice: passengerUnitPrice,
      childPassengerQuantity: 0,
      childPassengerPrice: 0,
      riderSubtotal,
      adultPassengerSubtotal: passengerSubtotal,
      childPassengerSubtotal: 0,
      totalOccupants: rawDrivers + rawPassengers,
      subtotal,
      driverQuantity: rawDrivers,
      driverUnitPrice,
      passengerQuantity: rawPassengers,
      passengerUnitPrice,
      passengerSubtotal,
      durationOptionId: selectedOption.id,
      durationLabel,
      ...(selectedOption.routeDescription ? { routeDescription: selectedOption.routeDescription } : {}),
    };
  }

  // Legacy Buggy pricing (when no durationOptions are configured)
  const riderPrice = Number(config.riderPrice ?? 0);
  const adultPassengerPrice = Number(config.adultPassengerPrice ?? 0);
  const childPassengerPrice = Number(config.childPassengerPrice ?? 0);

  if (!Number.isFinite(riderPrice) || riderPrice < 0) {
    throw new AppError("Rider Price cannot be negative", 400);
  }
  if (!Number.isFinite(adultPassengerPrice) || adultPassengerPrice < 0) {
    throw new AppError("Adult Passenger Price cannot be negative", 400);
  }
  if (!Number.isFinite(childPassengerPrice) || childPassengerPrice < 0) {
    throw new AppError("Child Passenger Price cannot be negative", 400);
  }

  const buggyQuantity = Math.max(1, Math.floor(Number(input.buggyQuantity ?? 1)));
  const riderQuantity = Math.max(0, Math.floor(Number(input.riders ?? 0)));
  const adultPassengerQuantity = Math.max(0, Math.floor(Number(input.adultPassengers ?? 0)));
  const childPassengerQuantity = Math.max(0, Math.floor(Number(input.childPassengers ?? 0)));

  const totalOccupants = riderQuantity + adultPassengerQuantity + childPassengerQuantity;
  if (totalOccupants < 1) {
    throw new AppError("At least 1 occupant (rider or passenger) is required", 400);
  }

  const maxAllowedOccupants = buggyQuantity * maxCapacityPerBuggy;
  if (totalOccupants > maxAllowedOccupants) {
    throw new AppError(
      `Selected ${buggyQuantity} buggy unit(s) accommodate a maximum of ${maxAllowedOccupants} occupants (${totalOccupants} requested)`,
      400
    );
  }

  const riderSubtotal = round2(riderQuantity * riderPrice);
  const adultPassengerSubtotal = round2(adultPassengerQuantity * adultPassengerPrice);
  const childPassengerSubtotal = round2(childPassengerQuantity * childPassengerPrice);
  const subtotal = round2(riderSubtotal + adultPassengerSubtotal + childPassengerSubtotal);

  return {
    currency,
    buggyQuantity,
    maxCapacityPerBuggy,
    riderQuantity,
    riderPrice,
    adultPassengerQuantity,
    adultPassengerPrice,
    childPassengerQuantity,
    childPassengerPrice,
    riderSubtotal,
    adultPassengerSubtotal,
    childPassengerSubtotal,
    totalOccupants,
    subtotal,
  };
}
