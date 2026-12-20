import { describe, it, expect } from "vitest";
import {
  computePublicServiceFacets,
  type PublicFacetProjectionRow,
} from "../serviceRepository.js";
import type { TourCategoryRecord } from "../tourCategoryService.js";

describe("computePublicServiceFacets (JSONB projection optimization)", () => {
  const registry: TourCategoryRecord[] = [
    {
      id: "cat-1",
      slug: "island-tours",
      name: "Island Tours",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "cat-2",
      slug: "water-activities",
      name: "Water Activities",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ];
  const registryById = new Map(registry.map((c) => [c.id, c]));
  const registryBySlug = new Map(registry.map((c) => [c.slug, c]));

  it("produces identical destinations, categories, and priceRange across mixed package types and handles null/malformed metadata", () => {
    const projectedRows: PublicFacetProjectionRow[] = [
      // Standard tour with destination + multi-categories
      {
        destination: "Phi Phi Islands",
        destinationCategory: "phi-phi-islands",
        categories: ["Island Tours", "Water Activities"],
        categoryIds: ["cat-1", "cat-2"],
        tourType: "island-tours",
        category: null,
      },
      // Jet Ski tour with legacy tourType
      {
        destination: "Phuket",
        destinationCategory: null,
        categories: null,
        categoryIds: null,
        tourType: "water-activities",
        category: null,
      },
      // Catamaran / tour with null/empty metadata
      {
        destination: null,
        destinationCategory: null,
        categories: null,
        categoryIds: null,
        tourType: null,
        category: null,
      },
      // Duplicate destination to verify count sorting
      {
        destination: "Phi Phi Islands",
        destinationCategory: "phi-phi-islands",
        categories: ["Island Tours"],
        categoryIds: ["cat-1"],
        tourType: null,
        category: null,
      },
    ];

    const result = computePublicServiceFacets(
      projectedRows,
      { _min: { basePrice: 1200 }, _max: { basePrice: 28500 } },
      registryById,
      registryBySlug
    );

    expect(result.destinationFacets).toEqual([
      { id: "phi-phi-islands", label: "Phi Phi Islands", count: 2 },
      { id: "phuket", label: "Phuket", count: 1 },
    ]);
    expect(result.categoryFacets).toEqual([
      { id: "island-tours", label: "Island Tours", count: 2 },
      { id: "water-activities", label: "Water Activities", count: 2 },
    ]);
    expect(result.overallMinPrice).toBe(1200);
    expect(result.overallMaxPrice).toBe(28500);
  });

  it("falls back to default priceRange (0..500) when no pricing rows exist", () => {
    const result = computePublicServiceFacets(
      [],
      { _min: { basePrice: null }, _max: { basePrice: null } },
      registryById,
      registryBySlug
    );

    expect(result.destinationFacets).toEqual([]);
    expect(result.categoryFacets).toEqual([]);
    expect(result.overallMinPrice).toBe(0);
    expect(result.overallMaxPrice).toBe(500);
  });
});
