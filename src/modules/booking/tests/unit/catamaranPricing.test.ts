import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  calculateCatamaranPricing,
  validateCatamaranConfig,
  type CatamaranConfig,
} from "../../../pricing/catamaranPricing.js";
import { evaluateBookingPricing } from "../../bookingService.js";
import { prisma } from "../../../../lib/prisma.js";

vi.mock("../../../../lib/prisma.js", () => ({
  prisma: {
    service: {
      findUnique: vi.fn(),
    },
  },
}));

const sampleCatamaranConfig: CatamaranConfig = {
  customerFacingPriceBasis: "RECOMMENDED",
  vatApplicable: true,
  programs: [
    {
      id: "prog-half-day",
      name: "Half Day Coral Island",
      durationLabel: "4 Hours",
      durationHours: 4,
      destinationIds: ["dest-coral"],
      departureSchedules: ["09:00 - 13:00", "14:00 - 18:00"],
      includedGuests: 8,
      maxGuests: 15,
      recommendedSellingPrice: 25000,
      netSellingPrice: 20000,
      additionalGuestPrice: 1500,
      peakRecommendedSellingPrice: 30000,
      peakNetSellingPrice: 24000,
      peakAdditionalGuestPrice: 2000,
      isActive: true,
    },
    {
      id: "prog-full-day",
      name: "Full Day Phi Phi",
      durationLabel: "8 Hours",
      durationHours: 8,
      destinationIds: ["dest-phiphi", "dest-coral"],
      departureSchedules: ["08:30 - 16:30"],
      includedGuests: 10,
      maxGuests: 20,
      recommendedSellingPrice: 45000,
      netSellingPrice: 38000,
      additionalGuestPrice: 2000,
      isActive: true,
    },
  ],
  destinations: [
    {
      id: "dest-coral",
      name: "Coral Island",
      additionalPrice: 0,
      isActive: true,
    },
    {
      id: "dest-phiphi",
      name: "Phi Phi Islands",
      additionalPrice: 5000,
      isActive: true,
    },
  ],
  seasonPeriods: [
    {
      id: "peak-winter",
      name: "Peak Season (Dec 15 - Jan 15)",
      seasonType: "PEAK",
      startDate: "12-15",
      endDate: "01-15",
      isAvailable: true,
    },
    {
      id: "maintenance-closure",
      name: "Annual Maintenance",
      seasonType: "STANDARD",
      startDate: "2026-09-01",
      endDate: "2026-09-10",
      isAvailable: false,
    },
  ],
  foodMenuOptions: [
    {
      id: "food-thai-set",
      name: "Thai Set Lunch",
      pricingMode: "INCLUDED",
      price: 0,
      isActive: true,
    },
    {
      id: "food-bbq",
      name: "Seafood BBQ Upgrade",
      pricingMode: "PER_GUEST",
      price: 800,
      isActive: true,
    },
    {
      id: "food-platter",
      name: "Sushi & Sashimi Platter",
      pricingMode: "PER_BOOKING",
      price: 3500,
      isActive: true,
    },
  ],
  optionalServices: [
    {
      id: "svc-photographer",
      name: "Onboard Photographer",
      pricingMode: "PER_BOOKING",
      price: 4000,
      isActive: true,
    },
    {
      id: "svc-seabob",
      name: "Seabob Rental",
      pricingMode: "PER_HOUR",
      price: 2500,
      isActive: true,
    },
  ],
  facilities: ["Air-conditioned saloon", "Snorkeling gear", "Bluetooth sound system"],
  inclusions: ["Captain & Crew", "Drinking water & soft drinks", "Insurance"],
  exclusions: ["National park fees", "Gratuities"],
  termsAndConditions: ["Free cancellation up to 48 hours before departure"],
};

describe("CATAMARAN Pricing Evaluator & Validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("validates a well-formed CatamaranConfig with zero errors", () => {
    expect(validateCatamaranConfig(sampleCatamaranConfig)).toEqual([]);
  });

  it("rejects invalid CatamaranConfig where maxGuests < includedGuests", () => {
    const errors = validateCatamaranConfig({
      programs: [
        {
          id: "p1",
          name: "Bad Program",
          durationLabel: "4h",
          includedGuests: 10,
          maxGuests: 6,
          recommendedSellingPrice: 10000,
          netSellingPrice: null,
          additionalGuestPrice: 500,
        },
      ],
    });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toContain("maxGuests must be >= includedGuests");
  });

  it("calculates Standard Season pricing with included guests, extra guests, food, and optional services", () => {
    const { snapshot, internalNetPrice } = calculateCatamaranPricing(sampleCatamaranConfig, {
      programId: "prog-half-day",
      destinationId: "dest-coral",
      departureSchedule: "09:00 - 13:00",
      travelDate: "2026-06-15",
      adults: 10,
      children: 0,
      infants: 0,
      foodMenuOptionIds: ["food-thai-set", "food-bbq", "food-platter"],
      optionalServiceSelections: [
        { id: "svc-photographer", quantity: 1 },
        { id: "svc-seabob", quantity: 2 },
      ],
      currency: "THB",
    });

    // Base: 25000, Extra guests: (10 - 8) * 1500 = 3000
    // Food: 0 + (10 * 800 = 8000) + 3500 = 11500
    // Optional: 4000 + (2 * 2500 = 5000) = 9000
    // Subtotal: 25000 + 3000 + 11500 + 9000 = 48500
    expect(snapshot.seasonType).toBe("STANDARD");
    expect(snapshot.appliedBasePrice).toBe(25000);
    expect(snapshot.extraGuests).toBe(2);
    expect(snapshot.additionalGuestTotal).toBe(3000);
    expect(snapshot.foodTotal).toBe(11500);
    expect(snapshot.optionalServicesTotal).toBe(9000);
    expect(snapshot.subtotal).toBe(48500);
    expect(internalNetPrice).toBe(43500); // 20000 net + 3000 + 11500 + 9000
  });

  it("applies Peak Season pricing for cross-year winter peak period (Dec 28)", () => {
    const { snapshot, internalNetPrice } = calculateCatamaranPricing(sampleCatamaranConfig, {
      programId: "prog-half-day",
      destinationId: "dest-coral",
      travelDate: "2026-12-28",
      guests: 10,
    });

    // Peak base: 30000, Peak extra: 2 * 2000 = 4000 -> 34000
    expect(snapshot.seasonType).toBe("PEAK");
    expect(snapshot.appliedBasePrice).toBe(30000);
    expect(snapshot.additionalGuestUnitPrice).toBe(2000);
    expect(snapshot.subtotal).toBe(34000);
    expect(internalNetPrice).toBe(28000);
  });

  it("respects NET customerFacingPriceBasis when configured", () => {
    const netConfig: CatamaranConfig = {
      ...sampleCatamaranConfig,
      customerFacingPriceBasis: "NET",
    };
    const { snapshot } = calculateCatamaranPricing(netConfig, {
      programId: "prog-half-day",
      guests: 8,
      travelDate: "2026-06-15",
    });

    expect(snapshot.priceBasisUsed).toBe("NET");
    expect(snapshot.appliedBasePrice).toBe(20000);
    expect(snapshot.subtotal).toBe(20000);
  });

  it("rejects guest count exceeding maxGuests", () => {
    expect(() =>
      calculateCatamaranPricing(sampleCatamaranConfig, {
        programId: "prog-half-day",
        guests: 16,
      })
    ).toThrow(/exceeds maximum capacity/i);
  });

  it("rejects travel dates in an unavailable seasonal period", () => {
    expect(() =>
      calculateCatamaranPricing(sampleCatamaranConfig, {
        programId: "prog-half-day",
        travelDate: "2026-09-05",
        guests: 6,
      })
    ).toThrow(/unavailable/i);
  });

  it("rejects incompatible destination for a program", () => {
    expect(() =>
      calculateCatamaranPricing(sampleCatamaranConfig, {
        programId: "prog-half-day",
        destinationId: "dest-phiphi",
        guests: 6,
      })
    ).toThrow(/not available for program/i);
  });

  it("evaluates CATAMARAN pricing end-to-end via evaluateBookingPricing with VAT and NO_TRANSFER", async () => {
    vi.mocked(prisma.service.findUnique).mockResolvedValueOnce({
      id: "svc-cat-1",
      archivedAt: null,
      metadata: {
        editorType: "CATAMARAN",
        catamaranConfig: sampleCatamaranConfig,
        transferSettings: {
          allowNoTransferNeeded: true,
          meetingPoint: {
            name: "Chalong Pier",
            address: "Chalong, Phuket",
            googleMapsUrl: "https://maps.google.com/?q=Chalong+Pier",
          },
        },
      },
      pricing: [{ currency: "THB", taxRate: 7, validFrom: null, validTo: null }],
      packages: [],
      timeSlots: [],
      pickupZones: [],
      pickupAssignments: [],
    } as any);

    const result = await evaluateBookingPricing("svc-cat-1", {
      packageId: "prog-full-day",
      destinationId: "dest-phiphi",
      travelDate: "2026-07-10",
      adults: 12,
      transferMode: "NO_TRANSFER",
    });

    // Base: 45000 + Extra (2 * 2000 = 4000) + Dest (5000) = 54000
    // VAT 7% = 3780 -> finalPrice = 57780
    expect(result.basePrice).toBe(54000);
    expect(result.taxAmount).toBe(3780);
    expect(result.finalPrice).toBe(57780);
    expect(result.catamaranPricingSnapshot?.packageType).toBe("CATAMARAN");
    expect(result.catamaranPricingSnapshot?.destinationName).toBe("Phi Phi Islands");
    expect(result.transferSnapshot?.transferMode).toBe("NO_TRANSFER");
  });
});
