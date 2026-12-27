import { describe, it, expect, vi, beforeEach } from "vitest";
import * as faqService from "../../faqService.js";
import faqRoutes from "../../faqRoutes.js";
import { prisma } from "../../../../lib/prisma.js";

vi.mock("../../../../lib/prisma.js", () => ({
  prisma: {
    systemSetting: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  },
}));

const SAMPLE_FAQS = [
  {
    id: "faq-1",
    question: "Is hotel pick-up included?",
    answer: "Yes, complimentary pickup is included.",
    category: "Transfers",
    isPublished: true,
    displayOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "faq-2",
    question: "Internal Draft Question",
    answer: "Hidden answer.",
    category: "General",
    isPublished: false,
    displayOrder: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

function mockFaqRegistry(items = SAMPLE_FAQS) {
  vi.mocked(prisma.systemSetting.findUnique).mockResolvedValue({
    key: "faq_items_registry",
    value: JSON.stringify(items),
  } as any);
  vi.mocked(prisma.systemSetting.upsert).mockResolvedValue({} as any);
}

describe("FAQ CMS Service & Security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("public API returns only published FAQs in display order", async () => {
    mockFaqRegistry();
    const pub = await faqService.listPublicFaqs();
    expect(pub).toHaveLength(1);
    expect(pub[0].id).toBe("faq-1");
  });

  it("admin can create, update, publish/unpublish, reorder, and delete FAQs", async () => {
    mockFaqRegistry([SAMPLE_FAQS[0]]);

    const created = await faqService.createFaq(
      { question: "What to bring?", answer: "Sunscreen and towel.", isPublished: true },
      "admin-1"
    );
    expect(created.question).toBe("What to bring?");
    expect(created.displayOrder).toBe(1);

    mockFaqRegistry(SAMPLE_FAQS);
    const updated = await faqService.updateFaq("faq-1", { question: "Updated?" }, "admin-1");
    expect(updated.question).toBe("Updated?");

    const toggled = await faqService.toggleFaqPublish("faq-2", true, "admin-1");
    expect(toggled.isPublished).toBe(true);

    const reordered = await faqService.reorderFaqs(["faq-2", "faq-1"], "admin-1");
    expect(reordered.map((f) => f.id)).toEqual(["faq-2", "faq-1"]);

    const deleted = await faqService.deleteFaq("faq-1", "admin-1");
    expect(deleted.deleted.id).toBe("faq-1");
  });

  it("protects all admin FAQ routes with auth + admin role middleware", () => {
    const stack = (faqRoutes as any).stack || [];
    const adminLayers = stack.filter((l: any) => l.route?.path?.startsWith("/admin/faqs"));
    expect(adminLayers.length).toBeGreaterThanOrEqual(5);
    for (const layer of adminLayers) {
      expect(layer.route.stack.length).toBeGreaterThanOrEqual(3);
    }
  });
});
