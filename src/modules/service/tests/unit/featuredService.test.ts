import { describe, it, expect, vi, beforeEach } from "vitest";
import * as serviceService from "../../serviceService.js";
import * as serviceRepository from "../../serviceRepository.js";
import {
  updateServiceFeaturedSchema,
  getAdminServicesQuerySchema,
} from "../../serviceValidators.js";

vi.mock("../../serviceRepository.js", async () => {
  const actual = await vi.importActual<typeof import("../../serviceRepository.js")>(
    "../../serviceRepository.js"
  );
  return {
    ...actual,
    findServiceById: vi.fn(),
    updateServiceFeaturedRecord: vi.fn(),
  };
});

describe("Featured Tours Backend Service & Validators", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("marks an existing non-archived service as featured", async () => {
    vi.mocked(serviceRepository.findServiceById).mockResolvedValueOnce({
      id: "svc-1",
      name: "Phi Phi Island Tour",
      status: "PUBLISHED",
      archivedAt: null,
    } as any);
    vi.mocked(serviceRepository.updateServiceFeaturedRecord).mockResolvedValueOnce({
      id: "svc-1",
      name: "Phi Phi Island Tour",
      status: "PUBLISHED",
      isFeatured: true,
    } as any);

    const result = await serviceService.setServiceFeatured("svc-1", true, "admin-1");

    expect(serviceRepository.updateServiceFeaturedRecord).toHaveBeenCalledWith(
      "svc-1",
      true,
      "admin-1"
    );
    expect(result.isFeatured).toBe(true);
  });

  it("unfeatures an existing service", async () => {
    vi.mocked(serviceRepository.findServiceById).mockResolvedValueOnce({
      id: "svc-1",
      name: "Phi Phi Island Tour",
      status: "PUBLISHED",
      archivedAt: null,
    } as any);
    vi.mocked(serviceRepository.updateServiceFeaturedRecord).mockResolvedValueOnce({
      id: "svc-1",
      name: "Phi Phi Island Tour",
      status: "PUBLISHED",
      isFeatured: false,
    } as any);

    const result = await serviceService.setServiceFeatured("svc-1", false, "admin-1");

    expect(serviceRepository.updateServiceFeaturedRecord).toHaveBeenCalledWith(
      "svc-1",
      false,
      "admin-1"
    );
    expect(result.isFeatured).toBe(false);
  });

  it("throws 404 when service does not exist", async () => {
    vi.mocked(serviceRepository.findServiceById).mockResolvedValueOnce(null);

    await expect(
      serviceService.setServiceFeatured("missing-id", true, "admin-1")
    ).rejects.toMatchObject({
      statusCode: 404,
      message: "Service not found",
    });
    expect(serviceRepository.updateServiceFeaturedRecord).not.toHaveBeenCalled();
  });

  it("rejects featuring an archived service", async () => {
    vi.mocked(serviceRepository.findServiceById).mockResolvedValueOnce({
      id: "svc-archived",
      name: "Old Tour",
      status: "UNPUBLISHED",
      archivedAt: new Date("2026-01-01T00:00:00Z"),
    } as any);

    await expect(
      serviceService.setServiceFeatured("svc-archived", true, "admin-1")
    ).rejects.toMatchObject({
      statusCode: 400,
      message: "Archived services cannot be featured",
    });
    expect(serviceRepository.updateServiceFeaturedRecord).not.toHaveBeenCalled();
  });

  it("validates updateServiceFeaturedSchema strictly", async () => {
    await expect(updateServiceFeaturedSchema.validate({ isFeatured: true })).resolves.toEqual({
      isFeatured: true,
    });
    await expect(updateServiceFeaturedSchema.validate({ isFeatured: false })).resolves.toEqual({
      isFeatured: false,
    });
    await expect(updateServiceFeaturedSchema.validate({})).rejects.toThrow();
  });

  it("transforms isFeatured query param in getAdminServicesQuerySchema", async () => {
    const resTrue = await getAdminServicesQuerySchema.validate({ isFeatured: "true" });
    expect(resTrue.isFeatured).toBe(true);

    const resFalse = await getAdminServicesQuerySchema.validate({ isFeatured: "false" });
    expect(resFalse.isFeatured).toBe(false);

    const resEmpty = await getAdminServicesQuerySchema.validate({ isFeatured: "" });
    expect(resEmpty.isFeatured).toBeUndefined();
  });
});
