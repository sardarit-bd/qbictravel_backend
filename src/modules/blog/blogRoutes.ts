import { Router } from "express";
import authMiddleware from "../../shared/middleware/authMiddleware.js";
import requireRole from "../../shared/middleware/requireRole.js";
import * as blogService from "./blogService.js";

const router = Router();

// Public Blog API (PUBLISHED only)
router.get("/blog", async (req, res, next) => {
  try {
    const result = await blogService.listPublicBlogPosts({
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      search: typeof req.query.search === "string" ? req.query.search : undefined,
    });
    res.status(200).json({
      success: true,
      message: "Blog posts retrieved successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

router.get("/blog/:slug", async (req, res, next) => {
  try {
    const post = await blogService.getPublicBlogPostBySlug(String(req.params.slug || ""));
    res.status(200).json({
      success: true,
      message: "Blog post retrieved successfully",
      data: post,
    });
  } catch (error) {
    next(error);
  }
});

// Admin-only Blog Management
router.get(
  "/admin/blog",
  authMiddleware,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const result = await blogService.listAdminBlogPosts({
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        search: typeof req.query.search === "string" ? req.query.search : undefined,
        status:
          req.query.status === "DRAFT" || req.query.status === "PUBLISHED"
            ? req.query.status
            : undefined,
      });
      res.status(200).json({
        success: true,
        message: "Admin blog posts retrieved successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  "/admin/blog",
  authMiddleware,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const created = await blogService.createBlogPost(req.body || {});
      res.status(201).json({
        success: true,
        message: "Blog post created successfully",
        data: created,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.get(
  "/admin/blog/:postId",
  authMiddleware,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const post = await blogService.getAdminBlogPostById(String(req.params.postId || ""));
      res.status(200).json({
        success: true,
        message: "Blog post retrieved successfully",
        data: post,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  "/admin/blog/:postId",
  authMiddleware,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const updated = await blogService.updateBlogPost(
        String(req.params.postId || ""),
        req.body || {}
      );
      res.status(200).json({
        success: true,
        message: "Blog post updated successfully",
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  "/admin/blog/:postId/publish",
  authMiddleware,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const status = req.body?.status === "PUBLISHED" ? "PUBLISHED" : "DRAFT";
      const updated = await blogService.setBlogPostStatus(
        String(req.params.postId || ""),
        status
      );
      res.status(200).json({
        success: true,
        message: status === "PUBLISHED" ? "Blog post published" : "Blog post moved to draft",
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.delete(
  "/admin/blog/:postId",
  authMiddleware,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const result = await blogService.deleteBlogPost(String(req.params.postId || ""));
      res.status(200).json({
        success: true,
        message: "Blog post deleted successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
