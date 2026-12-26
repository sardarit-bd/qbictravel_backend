import { describe, it, expect } from "vitest";
import {
  isAdminRole,
  stripInternalNetPrice,
  stripUnauthorizedNetPriceInput,
} from "../../../../shared/utils/netPriceSanitizer.js";

describe("Net Price Admin-Only Sanitizer Security", () => {
  it("identifies ADMIN role case-insensitively and rejects STAFF, AGENT, CUSTOMER, GUEST", () => {
    expect(isAdminRole("admin")).toBe(true);
    expect(isAdminRole("ADMIN")).toBe(true);
    expect(isAdminRole("staff")).toBe(false);
    expect(isAdminRole("STAFF")).toBe(false);
    expect(isAdminRole("agent")).toBe(false);
    expect(isAdminRole("customer")).toBe(false);
    expect(isAdminRole(undefined)).toBe(false);
    expect(isAdminRole(null)).toBe(false);
  });

  it("preserves netPriceSnapshot and netPrice for ADMIN", () => {
    const booking = {
      id: "b-1",
      bookingNumber: "DTP1000",
      finalPrice: 2500,
      netPriceSnapshot: 1800,
      createdAt: new Date("2026-12-26T00:00:00Z"),
      packages: [{ id: "p-1", sellingPrice: 2500, netPrice: 1800 }],
    };

    const result = stripInternalNetPrice(booking, isAdminRole("admin"));
    expect(result.netPriceSnapshot).toBe(1800);
    expect(result.packages[0].netPrice).toBe(1800);
  });

  it.each(["staff", "agent", "customer", undefined])(
    "strips netPriceSnapshot and nested netPrice for role=%s while keeping selling prices and Dates",
    (role) => {
      const createdAt = new Date("2026-12-26T00:00:00Z");
      const payload = {
        items: [
          {
            id: "b-1",
            bookingNumber: "DTP1000",
            finalPrice: 2500,
            netPriceSnapshot: 1800,
            createdAt,
            pricingSummary: { basePrice: 2500, netPrice: 1800 },
            packages: [{ id: "p-1", sellingPrice: 2500, netPrice: 1800 }],
            metadata: {
              sireyPrograms: [{ name: "Half Day", netPriceAdult: 1200, netPriceChild: 800 }],
              netSellingPrice: 1800,
            },
          },
        ],
      };

      const sanitized = stripInternalNetPrice(payload, isAdminRole(role));
      const item = sanitized.items[0] as any;

      expect(item.finalPrice).toBe(2500);
      expect(item.createdAt).toBeInstanceOf(Date);
      expect("netPriceSnapshot" in item).toBe(false);
      expect("netPrice" in item.pricingSummary).toBe(false);
      expect("netPrice" in item.packages[0]).toBe(false);
      expect("netPriceAdult" in item.metadata.sireyPrograms[0]).toBe(false);
      expect("netPriceChild" in item.metadata.sireyPrograms[0]).toBe(false);
      expect("netSellingPrice" in item.metadata).toBe(false);
    }
  );

  it("strips unauthorized netPrice write fields from non-ADMIN mutations", () => {
    const body = {
      name: "Phi Phi Tour",
      pricing: { basePrice: 2500, netPrice: 1500 },
      packages: [{ name: "Standard", sellingPrice: 2500, netPrice: 1500 }],
    };

    const staffSanitized = stripUnauthorizedNetPriceInput(body, isAdminRole("staff")) as any;
    expect(staffSanitized.pricing.basePrice).toBe(2500);
    expect("netPrice" in staffSanitized.pricing).toBe(false);
    expect("netPrice" in staffSanitized.packages[0]).toBe(false);

    const adminSanitized = stripUnauthorizedNetPriceInput(body, isAdminRole("admin"));
    expect(adminSanitized.pricing.netPrice).toBe(1500);
    expect(adminSanitized.packages[0].netPrice).toBe(1500);
  });
});
