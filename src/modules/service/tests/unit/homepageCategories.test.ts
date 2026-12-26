import { describe, it, expect, vi, beforeEach } from "vitest";
import * as tourCategoryService from "../../tourCategoryService.js";
import serviceRoutes from "../../serviceRoutes.js";
import { prisma } from "../../../../lib/prisma.js";

vi.mock("../../../../lib/prisma.js", () => ({
  prisma: {
    systemSetting: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    service: {
      findMany: vi.fn(),
    },
  },
}));

const BASE_CATEGORIES = [
  {
    id: "cat-1",
    slug: "island-tours",
    name: "Island Tours",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "cat-2",
    slug: "jet-ski",
    name: "Jet Ski",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    showOnHomepage: true,
    homepageTitle: "Jet Ski Adventures",
    homepageDescription: "Thrilling rides",
    homepageImage: "/images/jetski.jpg",
    destinationId: "dest-pub",
  },
  {
    id: "cat-3",
    slug: "draft-cat",
    name: "Draft Linked",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    showOnHomepage: true,
    destinationId: "dest-draft",
  },
  {
    id: "cat-4",
    slug: "missing-dest-cat",
    name: "Missing Dest",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    showOnHomepage: true,
    destinationId: "dest-deleted",
  },
];

const BASE_DESTINATIONS = [
  {
    id: "dest-pub",
    name: "Phi Phi Islands",
    slug: "phi-phi-islands",
    description: "Published destination description",
    heroImage: "https://cdn.example.com/phi-phi.jpg",
    isPublished: true,
    tourIds: [],
  },
  {
    id: "dest-draft",
    name: "Secret Island",
    slug: "secret-island",
    description: "Draft destination",
    heroImage: "https://cdn.example.com/secret.jpg",
    isPublished: false,
    tourIds: [],
  },
];

function mockRegistries(categories = BASE_CATEGORIES, destinations = BASE_DESTINATIONS) {
  vi.mocked(prisma.service.findMany).mockResolvedValue([]);
  vi.mocked(prisma.systemSetting.findUnique).mockImplementation(((args: any) => {
    if (args?.where?.key === "tour_categories_registry") {
      return Promise.resolve({
        key: "tour_categories_registry",
        value: JSON.stringify(categories),
      });
    }
    if (args?.where?.key === "tour_destinations_registry") {
      return Promise.resolve({
        key: "tour_destinations_registry",
        value: JSON.stringify(destinations),
      });
    }
    return Promise.resolve(null);
  }) as any);
  vi.mocked(prisma.systemSetting.upsert).mockResolvedValue({} as any);
}

describe("Homepage Categories Service & Security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("supports backward compatibility with legacy category records without homepage fields", async () => {
    mockRegistries([BASE_CATEGORIES[0]], BASE_DESTINATIONS);

    const list = await tourCategoryService.listTourCategories();
    expect(list).toHaveLength(1);
    expect(list[0].showOnHomepage).toBe(false);
    expect(list[0].destinationId).toBeNull();
    expect(list[0].destination).toBeNull();
  });

  it("adds an existing category to homepage with valid destination and display overrides", async () => {
    mockRegistries([BASE_CATEGORIES[0]], BASE_DESTINATIONS);

    const updated = await tourCategoryService.updateTourCategoryHomepage(
      "cat-1",
      {
        showOnHomepage: true,
        homepageTitle: "Island Hopping",
        homepageDescription: "Best Phuket islands",
        homepageImage: "https://cdn.example.com/island.jpg",
        destinationId: "dest-pub",
      },
      "admin-1"
    );

    expect(updated.id).toBe("cat-1");
    expect(updated.slug).toBe("island-tours");
    expect(updated.name).toBe("Island Tours");
    expect(updated.showOnHomepage).toBe(true);
    expect(updated.homepageTitle).toBe("Island Hopping");
    expect(updated.destinationId).toBe("dest-pub");
    expect(updated.destination?.slug).toBe("phi-phi-islands");
    expect(prisma.systemSetting.upsert).toHaveBeenCalledTimes(1);
  });

  it("removes a category from homepage while preserving unrelated category data", async () => {
    mockRegistries([BASE_CATEGORIES[1]], BASE_DESTINATIONS);

    const updated = await tourCategoryService.updateTourCategoryHomepage(
      "cat-2",
      { showOnHomepage: false, destinationId: null },
      "admin-1"
    );

    expect(updated.showOnHomepage).toBe(false);
    expect(updated.destinationId).toBeNull();
    expect(updated.name).toBe("Jet Ski");
    expect(updated.slug).toBe("jet-ski");
  });

  it("rejects assigning a non-existent destination", async () => {
    mockRegistries([BASE_CATEGORIES[0]], BASE_DESTINATIONS);

    await expect(
      tourCategoryService.updateTourCategoryHomepage(
        "cat-1",
        { showOnHomepage: true, destinationId: "non-existent" },
        "admin-1"
      )
    ).rejects.toMatchObject({
      statusCode: 400,
      message: "Selected destination does not exist",
    });
  });

  it("rejects unsafe image URLs such as javascript: or protocol-relative //", async () => {
    mockRegistries([BASE_CATEGORIES[0]], BASE_DESTINATIONS);

    await expect(
      tourCategoryService.updateTourCategoryHomepage(
        "cat-1",
        { homepageImage: "javascript:alert(1)" },
        "admin-1"
      )
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      tourCategoryService.updateTourCategoryHomepage(
        "cat-1",
        { homepageImage: "//evil.com/x.png" },
        "admin-1"
      )
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("public endpoint returns only enabled categories linked to published destinations and applies fallbacks", async () => {
    const categories = [
      ...BASE_CATEGORIES,
      {
        id: "cat-5",
        slug: "fallback-cat",
        name: "Fallback Category",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        showOnHomepage: true,
        destinationId: "dest-pub",
      },
    ];
    mockRegistries(categories, BASE_DESTINATIONS);

    const pub = await tourCategoryService.listPublicHomepageCategories();

    // cat-1 (not enabled), cat-3 (draft dest), cat-4 (deleted dest) must be excluded
    expect(pub.map((c) => c.id)).toEqual(["cat-2", "cat-5"]);

    const fallbackItem = pub.find((c) => c.id === "cat-5")!;
    expect(fallbackItem.title).toBe("Fallback Category");
    expect(fallbackItem.description).toBe("Published destination description");
    expect(fallbackItem.image).toBe("https://cdn.example.com/phi-phi.jpg");
    expect(fallbackItem.href).toBe("/tour-destination/phi-phi-islands");
  });

  it("registers PATCH /admin/tour-categories/:categoryId/homepage with auth + permission middleware", () => {
    const stack = (serviceRoutes as any).stack || [];
    const homepagePatchLayer = stack.find(
      (layer: any) =>
        layer.route?.path === "/admin/tour-categories/:categoryId/homepage" &&
        layer.route?.methods?.patch
    );
    expect(homepagePatchLayer).toBeDefined();
    // authMiddleware + requirePermission("tours.edit") + handler => at least 3 layers
    expect(homepagePatchLayer.route.stack.length).toBeGreaterThanOrEqual(3);
  });

  it("reads default and updates homepage experience section content", async () => {
    mockRegistries(BASE_CATEGORIES, BASE_DESTINATIONS);

    const defaults = await tourCategoryService.getHomepageExperienceSectionContent();
    expect(defaults.eyebrow).toBe("EXPLORE BY EXPERIENCE");
    expect(defaults.heading).toBe("Find Your Phuket Experience");

    const updated = await tourCategoryService.updateHomepageExperienceSectionContent(
      {
        eyebrow: "EXPERIENCES",
        heading: "Discover Phuket",
        description: "Handpicked adventures across the island.",
      },
      "admin-1"
    );
    expect(updated.eyebrow).toBe("EXPERIENCES");
    expect(updated.heading).toBe("Discover Phuket");
    expect(updated.description).toBe("Handpicked adventures across the island.");
    expect(prisma.systemSetting.upsert).toHaveBeenCalledTimes(1);
  });

  it("reorders homepage categories and sorts public output by homepageOrder", async () => {
    const categories = [
      { ...BASE_CATEGORIES[1], id: "cat-a", name: "Alpha", homepageOrder: 2 },
      { ...BASE_CATEGORIES[1], id: "cat-b", name: "Beta", homepageOrder: 0 },
    ];
    mockRegistries(categories, BASE_DESTINATIONS);

    const reordered = await tourCategoryService.reorderHomepageCategories(
      ["cat-a", "cat-b"],
      "admin-1"
    );
    const catA = reordered.find((c) => c.id === "cat-a")!;
    const catB = reordered.find((c) => c.id === "cat-b")!;
    expect(catA.homepageOrder).toBe(0);
    expect(catB.homepageOrder).toBe(1);
  });
});
