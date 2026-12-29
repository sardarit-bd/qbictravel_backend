import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../../../../lib/prisma.js";
import {
  createTravelService,
  deleteTravelService,
  listAdminTravelServices,
  listPublicTravelServices,
  updateTravelService,
  validateExternalUrl,
} from "../../travelServiceService.js";

vi.mock("../../../../lib/prisma.js", () => ({
  prisma: {
    systemSetting: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  },
}));

const mockedFindUnique = vi.mocked(prisma.systemSetting.findUnique);
const mockedUpsert = vi.mocked(prisma.systemSetting.upsert);

describe("travelServiceService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedUpsert.mockResolvedValue({} as any);
  });

  it("initializes with the 2 default services ONLY when registry setting does not exist", async () => {
    mockedFindUnique.mockResolvedValueOnce(null);

    const items = await listPublicTravelServices();
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe("Hotels & Flights");
    expect(items[0].provider).toBe("Trip.com");
    expect(items[1].title).toBe("Ferries & Transfers");
    expect(items[1].provider).toBe("12Go");
    expect(mockedUpsert).toHaveBeenCalledTimes(1);
  });

  it("preserves an existing empty registry without recreating default services", async () => {
    mockedFindUnique.mockResolvedValueOnce({
      value: "[]",
    } as any);

    const items = await listPublicTravelServices();
    expect(items).toEqual([]);
    expect(mockedUpsert).not.toHaveBeenCalled();
  });

  it("filters inactive items on public list and orders by displayOrder", async () => {
    mockedFindUnique.mockResolvedValueOnce({
      value: JSON.stringify([
        {
          id: "s-2",
          title: "Second",
          provider: "P2",
          description: "Desc 2",
          href: "https://example.com/2",
          icon: "ship",
          displayOrder: 2,
          isActive: true,
        },
        {
          id: "s-1",
          title: "First",
          provider: "P1",
          description: "Desc 1",
          href: "https://example.com/1",
          icon: "unknown-icon",
          displayOrder: 1,
          isActive: true,
        },
        {
          id: "s-3",
          title: "Hidden",
          provider: "P3",
          description: "Desc 3",
          href: "https://example.com/3",
          icon: "car",
          displayOrder: 0,
          isActive: false,
        },
      ]),
    } as any);

    const pub = await listPublicTravelServices();
    expect(pub.map((i) => i.id)).toEqual(["s-1", "s-2"]);
    expect(pub[0].icon).toBe("globe"); // safe fallback for unknown icon
  });

  it("validates HTTP/HTTPS URLs and rejects javascript: or invalid URLs", () => {
    expect(validateExternalUrl("https://www.trip.com/t/abc")).toBe(
      "https://www.trip.com/t/abc",
    );
    expect(() => validateExternalUrl("javascript:alert(1)")).toThrow(
      "External URL must use http:// or https://",
    );
    expect(() => validateExternalUrl("not-a-url")).toThrow(
      "External URL must be a valid HTTP or HTTPS URL",
    );
  });

  it("supports admin create, update, and delete", async () => {
    mockedFindUnique.mockResolvedValue({ value: "[]" } as any);

    const created = await createTravelService(
      {
        title: "Airport VIP",
        provider: "PhuketVIP",
        description: "Fast track arrival",
        href: "https://vip.example.com",
        icon: "plane",
      },
      "admin-1",
    );
    expect(created.title).toBe("Airport VIP");
    expect(created.icon).toBe("plane");
    expect(created.isActive).toBe(true);

    mockedFindUnique.mockResolvedValueOnce({
      value: JSON.stringify([created]),
    } as any);
    const updated = await updateTravelService(
      created.id,
      { isActive: false, displayOrder: 5 },
      "admin-1",
    );
    expect(updated.isActive).toBe(false);
    expect(updated.displayOrder).toBe(5);

    mockedFindUnique.mockResolvedValueOnce({
      value: JSON.stringify([updated]),
    } as any);
    const deleted = await deleteTravelService(created.id, "admin-1");
    expect(deleted.id).toBe(created.id);

    mockedFindUnique.mockResolvedValueOnce({ value: "[]" } as any);
    expect(await listAdminTravelServices()).toEqual([]);
  });
});
