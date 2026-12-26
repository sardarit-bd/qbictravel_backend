import { prisma } from "../../lib/prisma.js";
import AppError from "../../shared/utils/AppError.js";

export type BlogPostStatus = "DRAFT" | "PUBLISHED";

export interface CreateBlogPostInput {
  title: string;
  slug?: string;
  excerpt?: string;
  content: string;
  featuredImage?: string;
  status?: BlogPostStatus;
  seoTitle?: string;
  metaDescription?: string;
}

export interface UpdateBlogPostInput {
  title?: string;
  slug?: string;
  excerpt?: string;
  content?: string;
  featuredImage?: string;
  status?: BlogPostStatus;
  seoTitle?: string;
  metaDescription?: string;
}

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function toBlogSlug(raw: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function validateFeaturedImage(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string") {
    throw new AppError("Featured image must be a valid URL string", 400);
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 2048) {
    throw new AppError("Featured image URL must be 2048 characters or fewer", 400);
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new AppError("Featured image URL must use http, https, or a relative path", 400);
    }
    return trimmed;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("Featured image must be a valid URL", 400);
  }
}

function sanitizeBlogContent(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new AppError("Blog content cannot be empty", 400);
  }
  // Strip script tags and inline event handlers defensively
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, "")
    .trim();
}

export async function listPublicBlogPosts(params: {
  page?: number;
  limit?: number;
  search?: string;
}) {
  const page = Math.max(1, params.page || 1);
  const limit = Math.max(1, Math.min(50, params.limit || 12));
  const skip = (page - 1) * limit;

  const where: any = { status: "PUBLISHED" };
  if (params.search && params.search.trim()) {
    const term = params.search.trim();
    where.OR = [
      { title: { contains: term, mode: "insensitive" } },
      { excerpt: { contains: term, mode: "insensitive" } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.blogPost.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        title: true,
        slug: true,
        excerpt: true,
        featuredImage: true,
        publishedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.blogPost.count({ where }),
  ]);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getPublicBlogPostBySlug(slug: string) {
  const cleanSlug = String(slug || "").trim().toLowerCase();
  if (!cleanSlug) {
    throw new AppError("Blog post not found", 404);
  }

  const post = await prisma.blogPost.findFirst({
    where: {
      slug: cleanSlug,
      status: "PUBLISHED",
    },
  });

  if (!post) {
    throw new AppError("Blog post not found", 404);
  }

  return post;
}

export async function listAdminBlogPosts(params: {
  page?: number;
  limit?: number;
  search?: string;
  status?: BlogPostStatus;
}) {
  const page = Math.max(1, params.page || 1);
  const limit = Math.max(1, Math.min(100, params.limit || 20));
  const skip = (page - 1) * limit;

  const where: any = {};
  if (params.status === "DRAFT" || params.status === "PUBLISHED") {
    where.status = params.status;
  }
  if (params.search && params.search.trim()) {
    const term = params.search.trim();
    where.OR = [
      { title: { contains: term, mode: "insensitive" } },
      { slug: { contains: term, mode: "insensitive" } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.blogPost.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ updatedAt: "desc" }],
    }),
    prisma.blogPost.count({ where }),
  ]);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getAdminBlogPostById(id: string) {
  const post = await prisma.blogPost.findUnique({ where: { id } });
  if (!post) {
    throw new AppError("Blog post not found", 404);
  }
  return post;
}

export async function createBlogPost(input: CreateBlogPostInput) {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title) throw new AppError("Blog title is required", 400);
  if (title.length > 200) throw new AppError("Blog title must be 200 characters or fewer", 400);

  const rawSlug = input.slug && input.slug.trim() ? input.slug.trim().toLowerCase() : toBlogSlug(title);
  if (!rawSlug || !SLUG_REGEX.test(rawSlug)) {
    throw new AppError("Slug must contain only lowercase letters, numbers, and hyphens", 400);
  }

  const existing = await prisma.blogPost.findUnique({ where: { slug: rawSlug } });
  if (existing) {
    throw new AppError(`A blog post with slug "${rawSlug}" already exists`, 409);
  }

  const content = sanitizeBlogContent(input.content);
  const status: BlogPostStatus = input.status === "PUBLISHED" ? "PUBLISHED" : "DRAFT";

  return prisma.blogPost.create({
    data: {
      title,
      slug: rawSlug,
      excerpt: typeof input.excerpt === "string" ? input.excerpt.trim().slice(0, 500) || null : null,
      content,
      featuredImage: validateFeaturedImage(input.featuredImage),
      status,
      seoTitle: typeof input.seoTitle === "string" ? input.seoTitle.trim().slice(0, 160) || null : null,
      metaDescription:
        typeof input.metaDescription === "string"
          ? input.metaDescription.trim().slice(0, 320) || null
          : null,
      publishedAt: status === "PUBLISHED" ? new Date() : null,
    },
  });
}

export async function updateBlogPost(id: string, input: UpdateBlogPostInput) {
  const existing = await prisma.blogPost.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError("Blog post not found", 404);
  }

  let nextSlug = existing.slug;
  if (input.slug !== undefined) {
    const candidate = String(input.slug || "").trim().toLowerCase();
    if (!candidate || !SLUG_REGEX.test(candidate)) {
      throw new AppError("Slug must contain only lowercase letters, numbers, and hyphens", 400);
    }
    if (candidate !== existing.slug) {
      const conflict = await prisma.blogPost.findUnique({ where: { slug: candidate } });
      if (conflict && conflict.id !== id) {
        throw new AppError(`A blog post with slug "${candidate}" already exists`, 409);
      }
      nextSlug = candidate;
    }
  }

  const nextStatus: BlogPostStatus =
    input.status === "PUBLISHED" || input.status === "DRAFT"
      ? input.status
      : (existing.status as BlogPostStatus);

  const nextPublishedAt =
    nextStatus === "PUBLISHED"
      ? existing.publishedAt ?? new Date()
      : existing.publishedAt;

  return prisma.blogPost.update({
    where: { id },
    data: {
      ...(input.title !== undefined ? { title: String(input.title).trim() } : {}),
      slug: nextSlug,
      ...(input.excerpt !== undefined
        ? { excerpt: String(input.excerpt || "").trim().slice(0, 500) || null }
        : {}),
      ...(input.content !== undefined ? { content: sanitizeBlogContent(input.content) } : {}),
      ...(input.featuredImage !== undefined
        ? { featuredImage: validateFeaturedImage(input.featuredImage) }
        : {}),
      status: nextStatus,
      ...(input.seoTitle !== undefined
        ? { seoTitle: String(input.seoTitle || "").trim().slice(0, 160) || null }
        : {}),
      ...(input.metaDescription !== undefined
        ? { metaDescription: String(input.metaDescription || "").trim().slice(0, 320) || null }
        : {}),
      publishedAt: nextPublishedAt,
    },
  });
}

export async function setBlogPostStatus(id: string, status: BlogPostStatus) {
  return updateBlogPost(id, { status });
}

export async function deleteBlogPost(id: string) {
  const existing = await prisma.blogPost.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError("Blog post not found", 404);
  }
  await prisma.blogPost.delete({ where: { id } });
  return { deleted: existing };
}
