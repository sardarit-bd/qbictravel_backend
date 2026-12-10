import { describe, it, expect } from "vitest";
import { calculateBuggyPricing, isBuggyPricingConfig } from "../buggyPricing.js";

describe("Buggy Pricing & Occupancy Engine (calculateBuggyPricing)", () => {
  const sampleConfig = {
    riderPrice: 1300,
    adultPassengerPrice: 1200,
    childPassengerPrice: 1000,
    currency: "THB",
  };

  it("recognizes valid Buggy pricing configs", () => {
    expect(isBuggyPricingConfig(sampleConfig)).toBe(true);
    expect(isBuggyPricingConfig(null)).toBe(false);
    expect(isBuggyPricingConfig({})).toBe(false);
  });

  it("supports Rider-only booking (0 passengers)", () => {
    const res = calculateBuggyPricing(sampleConfig, {
      buggyQuantity: 1,
      riders: 1,
      adultPassengers: 0,
      childPassengers: 0,
      maxCapacityPerBuggy: 2,
    });
    expect(res.riderSubtotal).toBe(1300);
    expect(res.adultPassengerSubtotal).toBe(0);
    expect(res.childPassengerSubtotal).toBe(0);
    expect(res.subtotal).toBe(1300);
  });

  it("supports Adult Passenger-only booking (0 riders — rider not mandatory)", () => {
    const res = calculateBuggyPricing(sampleConfig, {
      buggyQuantity: 1,
      riders: 0,
      adultPassengers: 2,
      childPassengers: 0,
      maxCapacityPerBuggy: 2,
    });
    expect(res.riderQuantity).toBe(0);
    expect(res.adultPassengerSubtotal).toBe(2400);
    expect(res.subtotal).toBe(2400);
  });

  it("supports Child Passenger booking (0 riders)", () => {
    const res = calculateBuggyPricing(sampleConfig, {
      buggyQuantity: 1,
      riders: 0,
      adultPassengers: 0,
      childPassengers: 1,
      maxCapacityPerBuggy: 2,
    });
    expect(res.childPassengerSubtotal).toBe(1000);
    expect(res.subtotal).toBe(1000);
  });

  it("supports Rider + Adult Passenger + Child Passenger across multiple Buggies", () => {
    const res = calculateBuggyPricing(sampleConfig, {
      buggyQuantity: 2,
      riders: 1,
      adultPassengers: 2,
      childPassengers: 1,
      maxCapacityPerBuggy: 2,
    });
    // (1 × 1300) + (2 × 1200) + (1 × 1000) = 4,700
    expect(res.totalOccupants).toBe(4);
    expect(res.subtotal).toBe(4700);
  });

  it("rejects over-capacity bookings and zero-occupant bookings", () => {
    expect(() =>
      calculateBuggyPricing(sampleConfig, {
        buggyQuantity: 1,
        riders: 1,
        adultPassengers: 2,
        childPassengers: 0,
        maxCapacityPerBuggy: 2,
      })
    ).toThrow(/maximum of 2 occupants/i);

    expect(() =>
      calculateBuggyPricing(sampleConfig, {
        buggyQuantity: 1,
        riders: 0,
        adultPassengers: 0,
        childPassengers: 0,
      })
    ).toThrow(/at least 1 occupant/i);
  });

  describe("Duration-based Buggy pricing", () => {
    const durationConfig = {
      riderPrice: 0,
      adultPassengerPrice: 0,
      childPassengerPrice: 0,
      currency: "THB",
      durationOptions: [
        {
          id: "buggy-30m",
          durationValue: 30,
          durationUnit: "MINUTES" as const,
          label: "30 Minutes",
          driverPrice: 1500,
          passengerPrice: 900,
          routeDescription: "Jungle Trail",
          isActive: true,
        },
        {
          id: "buggy-60m",
          durationValue: 60,
          durationUnit: "MINUTES" as const,
          label: "60 Minutes",
          driverPrice: 2400,
          passengerPrice: 1200,
          routeDescription: "Big Buddha + Jungle",
          isActive: true,
        },
        {
          id: "buggy-90m-inactive",
          durationValue: 90,
          durationUnit: "MINUTES" as const,
          label: "90 Minutes",
          driverPrice: 3000,
          passengerPrice: 1500,
          isActive: false,
        },
      ],
    };

    it("detects duration-only Buggy config via isBuggyPricingConfig", () => {
      expect(isBuggyPricingConfig({ durationOptions: durationConfig.durationOptions })).toBe(true);
    });

    it("calculates authoritative price and immutable snapshot for an active duration option", () => {
      const snap = calculateBuggyPricing(durationConfig, {
        durationOptionId: "buggy-60m",
        riderQuantity: 2,
        passengerQuantity: 1,
        maxCapacityPerBuggy: 2,
      });

      expect(snap.durationOptionId).toBe("buggy-60m");
      expect(snap.durationLabel).toBe("60 Minutes");
      expect(snap.routeDescription).toBe("Big Buddha + Jungle");
      expect(snap.driverQuantity).toBe(2);
      expect(snap.driverUnitPrice).toBe(2400);
      expect(snap.passengerQuantity).toBe(1);
      expect(snap.passengerUnitPrice).toBe(1200);
      expect(snap.riderSubtotal).toBe(4800);
      expect(snap.passengerSubtotal).toBe(1200);
      expect(snap.subtotal).toBe(6000);
      expect(snap.totalOccupants).toBe(3);
    });

    it("rejects missing, unknown, or inactive durationOptionId", () => {
      expect(() =>
        calculateBuggyPricing(durationConfig, { riderQuantity: 1, passengerQuantity: 0 })
      ).toThrow(/select a Buggy duration option/i);

      expect(() =>
        calculateBuggyPricing(durationConfig, { durationOptionId: "unknown-id", riderQuantity: 1 })
      ).toThrow(/invalid or inactive/i);

      expect(() =>
        calculateBuggyPricing(durationConfig, { durationOptionId: "buggy-90m-inactive", riderQuantity: 1 })
      ).toThrow(/invalid or inactive/i);
    });
  });
});
