import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    systemSetting: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    service: {
      findMany: vi.fn(),
    },
  },
}));

vi.mock("../../../lib/prisma.js", () => ({
  prisma: mockPrisma,
}));

import {
  createTourDestination,
  updateTourDestination,
  deleteTourDestination,
  listAdminTourDestinations,
  listPublicTourDestinations,
  getPublicTourDestinationBySlug,
} from "../tourDestinationService.js";

describe("tourDestinationService", () => {
  let storedRegistry: string | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    storedRegistry = null;

    mockPrisma.systemSetting.findUnique.mockImplementation(async () =>
      storedRegistry ? { key: "tour_destinations_registry", value: storedRegistry } : null
    );
    mockPrisma.systemSetting.upsert.mockImplementation(async (args: any) => {
      storedRegistry = args.update?.value ?? args.create?.value ?? null;
      return { key: "tour_destinations_registry", value: storedRegistry };
    });
  });

  it("creates a destination with auto-generated slug and valid tour associations", async () => {
    mockPrisma.service.findMany
      .mockResolvedValueOnce([{ id: "tour-1" }, { id: "tour-2" }]) // validateTourIds
      .mockResolvedValueOnce([
        { id: "tour-1", status: "PUBLISHED" },
        { id: "tour-2", status: "DRAFT" },
      ]); // attachTourCounts

    const created = await createTourDestination(
      {
        name: "Jet Ski Phuket",
        description: "Explore Phuket islands by jet ski.",
        seoTitle: "Jet Ski Tours in Phuket",
        metaDescription: "Book guided jet ski tours in Phuket.",
        heroImage: "https://cdn.example.com/jetski.jpg",
        isPublished: true,
        tourIds: ["tour-1", "tour-2", "tour-1"],
      },
      "admin-1"
    );

    expect(created.slug).toBe("jet-ski-phuket");
    expect(created.tourIds).toEqual(["tour-1", "tour-2"]);
    expect(created.tourCount).toBe(2);
    expect(created.publishedTourCount).toBe(1);
    expect(created.isPublished).toBe(true);
  });

  it("rejects duplicate slugs with 409", async () => {
    mockPrisma.service.findMany.mockResolvedValue([]);
    await createTourDestination({ name: "Jet Ski Phuket", slug: "jet-ski-phuket" });

    await expect(
      createTourDestination({ name: "Jet Ski Phuket 2", slug: "jet-ski-phuket" })
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("rejects invalid slug format and invalid hero image URL with 400", async () => {
    await expect(
      createTourDestination({ name: "Bad Slug", slug: "Invalid Slug!!" })
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      createTourDestination({ name: "Bad Image", heroImage: "ftp://bad.example/img.png" })
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("rejects invalid or archived tour IDs with 400", async () => {
    mockPrisma.service.findMany.mockResolvedValueOnce([{ id: "tour-1" }]);

    await expect(
      createTourDestination({
        name: "Phi Phi",
        tourIds: ["tour-1", "archived-or-missing"],
      })
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("updates and deletes a destination without touching tours", async () => {
    mockPrisma.service.findMany.mockResolvedValue([]);
    const created = await createTourDestination({
      name: "Similan Islands",
      isPublished: false,
    });

    const updated = await updateTourDestination(created.id, {
      name: "Similan Islands Snorkeling",
      isPublished: true,
    });
    expect(updated.name).toBe("Similan Islands Snorkeling");
    expect(updated.isPublished).toBe(true);

    const allAdmin = await listAdminTourDestinations();
    expect(allAdmin).toHaveLength(1);

    const deleted = await deleteTourDestination(created.id);
    expect(deleted.deleted.id).toBe(created.id);

    const afterDelete = await listAdminTourDestinations();
    expect(afterDelete).toHaveLength(0);
  });

  it("returns only published destinations in public listing", async () => {
    mockPrisma.service.findMany.mockResolvedValue([]);
    await createTourDestination({ name: "Draft Dest", isPublished: false });
    await createTourDestination({ name: "Published Dest", isPublished: true });

    const publicList = await listPublicTourDestinations();
    expect(publicList).toHaveLength(1);
    expect(publicList[0].slug).toBe("published-dest");
  });

  it("returns 404 for draft or missing destination slug and filters to published tours", async () => {
    mockPrisma.service.findMany
      .mockResolvedValueOnce([{ id: "tour-1" }, { id: "tour-2" }]) // validateTourIds
      .mockResolvedValueOnce([
        { id: "tour-1", status: "PUBLISHED" },
        { id: "tour-2", status: "DRAFT" },
      ]); // attachTourCounts

    await createTourDestination({
      name: "Jet Ski Phuket",
      isPublished: true,
      tourIds: ["tour-2", "tour-1"],
    });
    await createTourDestination({
      name: "Secret Draft",
      isPublished: false,
    });

    await expect(getPublicTourDestinationBySlug("secret-draft")).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(getPublicTourDestinationBySlug("does-not-exist")).rejects.toMatchObject({
      statusCode: 404,
    });

    mockPrisma.service.findMany.mockResolvedValueOnce([
      { id: "tour-1", name: "Jet Ski 5 Islands", status: "PUBLISHED" },
    ]);

    const detail = await getPublicTourDestinationBySlug("jet-ski-phuket");
    expect(detail.slug).toBe("jet-ski-phuket");
    expect(detail.tours).toHaveLength(1);
    expect((detail.tours[0] as any).id).toBe("tour-1");
  });
});
