import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  calculateJetskiInsurance,
  extractJetskiInsuranceConfig,
  DEFAULT_JETSKI_INSURANCE_CONFIG,
  type JetskiInsuranceConfig,
} from "../../../pricing/jetskiInsurance.js";
import { evaluateBookingPricing } from "../../bookingService.js";
import { prisma } from "../../../../lib/prisma.js";

vi.mock("../../../../lib/prisma.js", () => ({
  prisma: {
    service: {
      findUnique: vi.fn(),
    },
  },
}));

const enabledPerBookingConfig: JetskiInsuranceConfig = {
  enabled: true,
  price: 1000,
  maxCoverage: 50000,
  pricingBasis: "PER_BOOKING",
  currency: "THB",
};

const enabledPerJetskiConfig: JetskiInsuranceConfig = {
  enabled: true,
  price: 1000,
  maxCoverage: 50000,
  pricingBasis: "PER_JETSKI",
  currency: "THB",
};

describe("Jet Ski Damage Insurance — Authoritative Backend Pricing & Validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("charges THB 1,000 when enabled & selected (PER_BOOKING) and 0 when not selected", () => {
    const selected = calculateJetskiInsurance({
      editorType: "JETSKI",
      config: enabledPerBookingConfig,
      selected: true,
      jetskiUnits: 3,
    });
    expect(selected?.selected).toBe(true);
    expect(selected?.insuranceTotal).toBe(1000);
    expect(selected?.maxCoverage).toBe(50000);
    expect(selected?.unitCount).toBe(1);

    const unselected = calculateJetskiInsurance({
      editorType: "JETSKI",
      config: enabledPerBookingConfig,
      selected: false,
      jetskiUnits: 3,
    });
    expect(unselected?.selected).toBe(false);
    expect(unselected?.insuranceTotal).toBe(0);
  });

  it("multiplies by Jet Ski units when pricingBasis is PER_JETSKI", () => {
    const snap = calculateJetskiInsurance({
      editorType: "JETSKI",
      config: enabledPerJetskiConfig,
      selected: true,
      jetskiUnits: 3,
    });
    expect(snap?.unitCount).toBe(3);
    expect(snap?.insuranceTotal).toBe(3000);
  });

  it("defaults pricingBasis to PER_JETSKI and safely normalizes legacy UNCONFIRMED/missing values", () => {
    expect(DEFAULT_JETSKI_INSURANCE_CONFIG.pricingBasis).toBe("PER_JETSKI");
    expect(DEFAULT_JETSKI_INSURANCE_CONFIG.price).toBe(1000);
    expect(DEFAULT_JETSKI_INSURANCE_CONFIG.maxCoverage).toBe(50000);

    const normalizedLegacy = extractJetskiInsuranceConfig({
      jetskiInsuranceConfig: { enabled: true, price: 1000, maxCoverage: 50000, pricingBasis: "UNCONFIRMED" },
    });
    expect(normalizedLegacy?.pricingBasis).toBe("PER_JETSKI");

    const normalizedMissing = extractJetskiInsuranceConfig({
      jetskiInsuranceConfig: { enabled: true, price: 1000, maxCoverage: 50000 },
    });
    expect(normalizedMissing?.pricingBasis).toBe("PER_JETSKI");

    const snap = calculateJetskiInsurance({
      editorType: "JETSKI",
      config: normalizedLegacy,
      selected: true,
      jetskiUnits: 2,
    });
    expect(snap?.pricingBasisUsed).toBe("PER_JETSKI");
    expect(snap?.insuranceTotal).toBe(2000);
  });

  it("rejects Jet Ski Damage Insurance on all non-JETSKI package types", () => {
    for (const otherType of [
      "CATAMARAN",
      "ATV",
      "BUGGY",
      "AQUATHRILL",
      "TOUR_PACKAGE",
      "SIREY_ELEPHANTS",
    ]) {
      expect(() =>
        calculateJetskiInsurance({
          editorType: otherType,
          config: enabledPerBookingConfig,
          selected: true,
        })
      ).toThrow(/only available for JETSKI/i);
    }
  });

  it("rejects customer selection when insurance is disabled, but allows Admin/Staff amendment with override", () => {
    const disabledCfg: JetskiInsuranceConfig = { ...enabledPerBookingConfig, enabled: false };
    expect(() =>
      calculateJetskiInsurance({
        editorType: "JETSKI",
        config: disabledCfg,
        selected: true,
      })
    ).toThrow(/not enabled/i);

    const amended = calculateJetskiInsurance({
      editorType: "JETSKI",
      config: disabledCfg,
      selected: true,
      allowWhenDisabledForAmendment: true,
      overrideUnitPrice: 1500,
    });
    expect(amended?.selected).toBe(true);
    expect(amended?.insuranceTotal).toBe(1500);
    expect(amended?.overridePriceApplied).toBe(true);
  });

  it("evaluates multi-model JETSKI booking with Damage Insurance end-to-end via evaluateBookingPricing", async () => {
    vi.mocked(prisma.service.findUnique).mockResolvedValueOnce({
      id: "svc-jetski-1",
      archivedAt: null,
      pricingType: "PER_PACKAGE",
      metadata: {
        editorType: "JETSKI",
        jetskiInsuranceConfig: enabledPerBookingConfig,
      },
      pricing: [{ currency: "THB", taxRate: 0, validFrom: null, validTo: null }],
      packages: [
        {
          id: "pkg-yamaha-1",
          name: "Yamaha VX Cruiser",
          sellingPrice: 5500,
          netPrice: 4500,
          currency: "THB",
          maxCapacity: 2,
          isActive: true,
        },
      ],
      timeSlots: [],
      pickupZones: [],
      pickupAssignments: [],
    } as any);

    const result = await evaluateBookingPricing("svc-jetski-1", {
      packageItems: [{ packageId: "pkg-yamaha-1", quantity: 2, riders: 2 }],
      includeJetskiInsurance: true,
    });

    // 2 * 5500 = 11000 + 1000 insurance = 12000
    expect(result.basePrice).toBe(12000);
    expect(result.finalPrice).toBe(12000);
    expect(result.jetskiInsuranceSnapshot?.selected).toBe(true);
    expect(result.jetskiInsuranceSnapshot?.insuranceTotal).toBe(1000);
    expect(result.jetskiInsuranceSnapshot?.maxCoverage).toBe(50000);
  });
});
