import { Router } from "express";
import authMiddleware from "../../shared/middleware/authMiddleware.js";
import requireRole from "../../shared/middleware/requireRole.js";
import * as faqService from "./faqService.js";

const router = Router();

// Public: Published FAQs only
router.get("/faqs", async (_req, res, next) => {
  try {
    const items = await faqService.listPublicFaqs();
    res.status(200).json({
      success: true,
      message: "FAQs retrieved successfully",
      data: items,
    });
  } catch (error) {
    next(error);
  }
});

// Admin-only FAQ Management
router.get(
  "/admin/faqs",
  authMiddleware,
  requireRole("admin"),
  async (_req, res, next) => {
    try {
      const items = await faqService.listAdminFaqs();
      res.status(200).json({
        success: true,
        message: "Admin FAQs retrieved successfully",
        data: items,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  "/admin/faqs",
  authMiddleware,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const created = await faqService.createFaq(req.body || {}, req.user?.id);
      res.status(201).json({
        success: true,
        message: "FAQ created successfully",
        data: created,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  "/admin/faqs/reorder",
  authMiddleware,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const { faqIds } = req.body || {};
      const updated = await faqService.reorderFaqs(faqIds, req.user?.id);
      res.status(200).json({
        success: true,
        message: "FAQs reordered successfully",
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  "/admin/faqs/:faqId",
  authMiddleware,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const updated = await faqService.updateFaq(
        String(req.params.faqId || ""),
        req.body || {},
        req.user?.id
      );
      res.status(200).json({
        success: true,
        message: "FAQ updated successfully",
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  "/admin/faqs/:faqId/publish",
  authMiddleware,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const { isPublished } = req.body || {};
      const updated = await faqService.toggleFaqPublish(
        String(req.params.faqId || ""),
        Boolean(isPublished),
        req.user?.id
      );
      res.status(200).json({
        success: true,
        message: updated.isPublished ? "FAQ published" : "FAQ hidden",
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.delete(
  "/admin/faqs/:faqId",
  authMiddleware,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const result = await faqService.deleteFaq(
        String(req.params.faqId || ""),
        req.user?.id
      );
      res.status(200).json({
        success: true,
        message: "FAQ deleted successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
