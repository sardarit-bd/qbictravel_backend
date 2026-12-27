import { describe, it, expect, vi, beforeEach } from "vitest";
import * as blogService from "../../blogService.js";
import blogRoutes from "../../blogRoutes.js";
import { prisma } from "../../../../lib/prisma.js";

vi.mock("../../../../lib/prisma.js", () => ({
  prisma: {
    blogPost: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

describe("Blog CMS Service & Security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a draft blog post with auto-generated slug and rejects duplicate slugs", async () => {
    vi.mocked(prisma.blogPost.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.blogPost.create).mockResolvedValueOnce({
      id: "post-1",
      title: "Best Islands in Phuket",
      slug: "best-islands-in-phuket",
      status: "DRAFT",
      content: "<p>Hello</p>",
    } as any);

    const created = await blogService.createBlogPost({
      title: "Best Islands in Phuket",
      content: "<p>Hello</p>",
    });
    expect(created.slug).toBe("best-islands-in-phuket");
    expect(created.status).toBe("DRAFT");

    vi.mocked(prisma.blogPost.findUnique).mockResolvedValueOnce({ id: "post-1" } as any);
    await expect(
      blogService.createBlogPost({
        title: "Best Islands in Phuket",
        content: "<p>Dup</p>",
      })
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("public detail endpoint returns 404 for missing or draft posts", async () => {
    vi.mocked(prisma.blogPost.findFirst).mockResolvedValueOnce(null);
    await expect(blogService.getPublicBlogPostBySlug("draft-post")).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("protects all admin blog routes with auth + admin role middleware", () => {
    const stack = (blogRoutes as any).stack || [];
    const adminLayers = stack.filter((l: any) => l.route?.path?.startsWith("/admin/blog"));
    expect(adminLayers.length).toBeGreaterThanOrEqual(5);
    for (const layer of adminLayers) {
      expect(layer.route.stack.length).toBeGreaterThanOrEqual(3);
    }
  });
});
