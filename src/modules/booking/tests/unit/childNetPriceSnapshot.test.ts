import { describe, it, expect } from "vitest";
import { computePerPersonNetPriceSnapshot } from "../../bookingService.js";

describe("computePerPersonNetPriceSnapshot", () => {
  it("computes (Adults * Adult Net) + (Children * Child Net) accurately", () => {
    expect(
      computePerPersonNetPriceSnapshot({
        adults: 2,
        children: 3,
        adultNetPrice: 1200,
        childNetPrice: 700,
      })
    ).toBe(4500);
  });

  it("preserves configured zero Child Net Cost (0) as distinct from missing (null)", () => {
    expect(
      computePerPersonNetPriceSnapshot({
        adults: 2,
        children: 2,
        adultNetPrice: 1500,
        childNetPrice: 0,
      })
    ).toBe(3000);
  });

  it("returns null when children > 0 and Child Net Cost is missing (null/undefined)", () => {
    expect(
      computePerPersonNetPriceSnapshot({
        adults: 2,
        children: 1,
        adultNetPrice: 1500,
        childNetPrice: null,
      })
    ).toBeNull();

    expect(
      computePerPersonNetPriceSnapshot({
        adults: 2,
        children: 1,
        adultNetPrice: 1500,
        childNetPrice: undefined,
      })
    ).toBeNull();
  });

  it("computes adult-only booking even when Child Net Cost is null", () => {
    expect(
      computePerPersonNetPriceSnapshot({
        adults: 2,
        children: 0,
        adultNetPrice: 1500,
        childNetPrice: null,
      })
    ).toBe(3000);
  });

  it("returns null when adults > 0 and Adult Net Cost is missing", () => {
    expect(
      computePerPersonNetPriceSnapshot({
        adults: 1,
        children: 1,
        adultNetPrice: null,
        childNetPrice: 700,
      })
    ).toBeNull();
  });
});
