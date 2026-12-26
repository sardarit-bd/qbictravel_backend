import { Router } from "express";
import validate from "../../shared/middleware/validate.js";
import authMiddleware from "../../shared/middleware/authMiddleware.js";
import requirePermission from "../../shared/middleware/requirePermission.js";
import requireRole from "../../shared/middleware/requireRole.js";

import * as serviceController from "./serviceController.js";
import * as serviceRevisionService from "./serviceRevisionService.js";
import * as tourCategoryService from "./tourCategoryService.js";
import * as tourDestinationService from "./tourDestinationService.js";
import * as operatorService from "./operatorService.js";
import {
  createServiceSchema,
  updateServiceSchema,
  updateServiceStatusSchema,
  updateServiceFeaturedSchema,
  availabilityUpdateSchema,
  pricingUpdateSchema,
  getAdminServicesQuerySchema,
  bulkUpdateServiceStatusSchema,
  serviceIdParamSchema,
  packageIdParamSchema,
  timeSlotIdParamSchema,
  pickupZoneIdParamSchema,
  createServicePackageSchema,
  updateServicePackageSchema,
  createServiceTimeSlotSchema,
  updateServiceTimeSlotSchema,
  createPickupZoneSchema,
  updatePickupZoneSchema,
} from "./serviceValidators.js";

const router = Router();

// ==========================================
// Public Routes (/api/v1/services)
// ==========================================

/**
 * @openapi
 * /api/v1/services:
 *   get:
 *     tags:
 *       - Services (Public)
 *     summary: Browse published travel services
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 10
 *       - in: query
 *         name: type
 *         schema:
 *           type: string
 *           enum: [HOTEL, PACKAGE, TOUR]
 *     responses:
 *       200:
 *         description: List of published services
 */
router.get("/services", serviceController.getServices);

// ==========================================
// Public SEO Tour Destination Routes
// ==========================================
router.get("/homepage-categories", async (_req, res, next) => {
  try {
    const items = await tourCategoryService.listPublicHomepageCategories();
    res.status(200).json({
      success: true,
      message: "Homepage categories retrieved successfully",
      data: items,
    });
  } catch (error) {
    next(error);
  }
});

router.get("/homepage-experience-section", async (_req, res, next) => {
  try {
    const data = await tourCategoryService.getPublicHomepageExperienceSection();
    res.status(200).json({
      success: true,
      message: "Homepage experience section retrieved successfully",
      data,
    });
  } catch (error) {
    next(error);
  }
});

router.get("/tour-destinations", async (_req, res, next) => {
  try {
    const items = await tourDestinationService.listPublicTourDestinations();
    res.status(200).json({
      success: true,
      message: "Tour destinations retrieved successfully",
      data: items,
    });
  } catch (error) {
    next(error);
  }
});

router.get("/tour-destinations/:slug", async (req, res, next) => {
  try {
    const destination =
      await tourDestinationService.getPublicTourDestinationBySlug(
        String(req.params.slug || "")
      );
    res.status(200).json({
      success: true,
      message: "Tour destination retrieved successfully",
      data: destination,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @openapi
 * /api/v1/services/{serviceId}:
 *   get:
 *     tags:
 *       - Services (Public)
 *     summary: View a service's details
 *     parameters:
 *       - in: path
 *         name: serviceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Service details
 *       404:
 *         description: Service not found or not published
 */
router.get("/services/:serviceId", serviceController.getService);

/**
 * @openapi
 * /api/v1/services/{serviceId}/availability:
 *   get:
 *     tags:
 *       - Services (Public)
 *     summary: Check bookable dates or availability information
 *     parameters:
 *       - in: path
 *         name: serviceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Availability information
 *       404:
 *         description: Service not found or not published
 */
router.get("/services/:serviceId/availability", serviceController.getServiceAvailability);

/**
 * @openapi
 * /api/v1/services/{serviceId}/pricing:
 *   get:
 *     tags:
 *       - Services (Public)
 *     summary: Retrieve applicable customer-facing pricing
 *     parameters:
 *       - in: path
 *         name: serviceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Pricing information
 *       404:
 *         description: Service not found or not published
 */
router.get("/services/:serviceId/pricing", serviceController.getServicePricing);

/**
 * @openapi
 * /api/v1/services/{serviceId}/packages:
 *   get:
 *     tags:
 *       - Services (Public)
 *     summary: Retrieve active bookable packages/variants for a tour
 */
router.get("/services/:serviceId/packages", serviceController.getServicePackages);

/**
 * @openapi
 * /api/v1/services/{serviceId}/time-slots:
 *   get:
 *     tags:
 *       - Services (Public)
 *     summary: Retrieve available departure sessions/time slots for a tour
 */
router.get("/services/:serviceId/time-slots", serviceController.getServiceTimeSlots);

/**
 * @openapi
 * /api/v1/services/{serviceId}/pickup-zones:
 *   get:
 *     tags:
 *       - Services (Public)
 *     summary: Retrieve active pickup zones and surcharges for a tour
 */
router.get("/services/:serviceId/pickup-zones", serviceController.getPickupZones);

/**
 * @openapi
 * /api/v1/pickup-zones:
 *   get:
 *     tags:
 *       - Services (Public)
 *     summary: Retrieve global pickup zones
 */
router.get("/pickup-zones", serviceController.getPickupZones);

// ==========================================
// Admin Routes (/api/v1/admin/services)
// ==========================================

/**
 * @openapi
 * /api/v1/admin/services:
 *   get:
 *     tags:
 *       - Services (Admin)
 *     summary: List all managed services, including unpublished entries
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of all services
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
// ==========================================
// Centralized Tour Categories Routes (Admin & Authorized Staff)
// ==========================================
router.get(
  "/admin/tour-categories",
  authMiddleware,
  requirePermission("tours.view"),
  async (_req, res, next) => {
    try {
      const items = await tourCategoryService.listTourCategories();
      res.status(200).json({
        success: true,
        message: "Tour categories retrieved successfully",
        data: items,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  "/admin/tour-categories",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const { name } = req.body || {};
      const result = await tourCategoryService.createTourCategory(
        typeof name === "string" ? name : "",
        req.user?.id
      );
      res.status(result.created ? 201 : 200).json({
        success: true,
        message: result.created
          ? "Tour category created successfully"
          : "Tour category already exists",
        data: result.category,
        created: result.created,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  "/admin/tour-categories/:categoryId",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const { name } = req.body || {};
      const updated = await tourCategoryService.renameTourCategory(
        String(req.params.categoryId || ""),
        typeof name === "string" ? name : "",
        req.user?.id
      );
      res.status(200).json({
        success: true,
        message: "Tour category updated successfully",
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.get(
  "/admin/homepage-experience-section",
  authMiddleware,
  requirePermission("tours.view"),
  async (_req, res, next) => {
    try {
      const section =
        await tourCategoryService.getHomepageExperienceSectionContent();
      res.status(200).json({
        success: true,
        message: "Homepage experience section content retrieved successfully",
        data: section,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  "/admin/homepage-experience-section",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const section =
        await tourCategoryService.updateHomepageExperienceSectionContent(
          req.body || {},
          req.user?.id
        );
      res.status(200).json({
        success: true,
        message: "Homepage experience section content updated successfully",
        data: section,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  "/admin/tour-categories/homepage-order",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const { categoryIds } = req.body || {};
      const updated = await tourCategoryService.reorderHomepageCategories(
        categoryIds,
        req.user?.id
      );
      res.status(200).json({
        success: true,
        message: "Homepage category order updated successfully",
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  "/admin/tour-categories/:categoryId/homepage",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const updated = await tourCategoryService.updateTourCategoryHomepage(
        String(req.params.categoryId || ""),
        req.body || {},
        req.user?.id
      );
      res.status(200).json({
        success: true,
        message: "Homepage category updated successfully",
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.delete(
  "/admin/tour-categories/:categoryId",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const result = await tourCategoryService.deleteTourCategory(
        String(req.params.categoryId || ""),
        req.user?.id
      );
      res.status(200).json({
        success: true,
        message: "Tour category deleted successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

// ==========================================
// Lightweight Paginated Tours Endpoint (Share Links & Destination Multi-Select)
// ==========================================
router.get(
  "/admin/tours/minimal",
  authMiddleware,
  requirePermission("tours.view"),
  async (req, res, next) => {
    try {
      const page = req.query.page ? Number(req.query.page) : 1;
      const limit = req.query.limit ? Number(req.query.limit) : 20;
      const cursor =
        typeof req.query.cursor === "string" && req.query.cursor.trim()
          ? req.query.cursor.trim()
          : undefined;
      const search =
        typeof req.query.search === "string" ? req.query.search : undefined;
      const rawStatus =
        typeof req.query.status === "string"
          ? req.query.status.toUpperCase()
          : "PUBLISHED";
      const status = (
        ["PUBLISHED", "DRAFT", "UNPUBLISHED", "ALL"].includes(rawStatus)
          ? rawStatus
          : "PUBLISHED"
      ) as "PUBLISHED" | "DRAFT" | "UNPUBLISHED" | "ALL";
      const ids =
        typeof req.query.ids === "string" && req.query.ids.trim()
          ? req.query.ids
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;

      const result = await tourDestinationService.listMinimalTours({
        page,
        limit,
        cursor,
        search,
        status,
        ids,
      });

      res.status(200).json({
        success: true,
        message: "Minimal tours retrieved successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

// ==========================================
// Admin Operator Management Routes
// ==========================================
router.get(
  "/admin/operators",
  authMiddleware,
  requirePermission("tours.view"),
  async (req, res, next) => {
    try {
      const includeInactive = req.query.includeInactive !== "false";
      const items = await operatorService.listOperators(includeInactive);
      res.status(200).json({
        success: true,
        message: "Operators retrieved successfully",
        data: items,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  "/admin/operators",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const created = await operatorService.createOperator(req.body || {});
      res.status(201).json({
        success: true,
        message: "Operator created successfully",
        data: created,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  "/admin/operators/:operatorId",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const updated = await operatorService.updateOperator(
        String(req.params.operatorId || ""),
        req.body || {}
      );
      res.status(200).json({
        success: true,
        message: "Operator updated successfully",
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.delete(
  "/admin/operators/:operatorId",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const result = await operatorService.deleteOperator(
        String(req.params.operatorId || "")
      );
      res.status(200).json({
        success: true,
        message: "Operator deleted successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

// ==========================================
// Centralized SEO Tour Destinations Routes (Admin & Authorized Staff)
// ==========================================
router.get(
  "/admin/tour-destinations",
  authMiddleware,
  requirePermission("tours.view"),
  async (req, res, next) => {
    try {
      const publishedOnly = req.query.publishedOnly === "true";
      const minimal = req.query.minimal === "true";
      let items = await tourDestinationService.listAdminTourDestinations();
      if (publishedOnly) {
        items = items.filter((d) => d.isPublished);
      }
      const data = minimal
        ? items.map((d) => ({
            id: d.id,
            name: d.name,
            slug: d.slug,
            isPublished: d.isPublished,
            publishedTourCount: d.publishedTourCount,
          }))
        : items;

      res.status(200).json({
        success: true,
        message: "Tour destinations retrieved successfully",
        data,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  "/admin/tour-destinations",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const created = await tourDestinationService.createTourDestination(
        req.body || {},
        req.user?.id
      );
      res.status(201).json({
        success: true,
        message: "Tour destination created successfully",
        data: created,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  "/admin/tour-destinations/:destinationId",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const updated = await tourDestinationService.updateTourDestination(
        String(req.params.destinationId || ""),
        req.body || {},
        req.user?.id
      );
      res.status(200).json({
        success: true,
        message: "Tour destination updated successfully",
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.delete(
  "/admin/tour-destinations/:destinationId",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const result = await tourDestinationService.deleteTourDestination(
        String(req.params.destinationId || ""),
        req.user?.id
      );
      res.status(200).json({
        success: true,
        message: "Tour destination deleted successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

router.get("/admin/services", authMiddleware, requirePermission("tours.view"), validate(getAdminServicesQuerySchema, "query"), serviceController.getAdminServices);

/**
 * @openapi
 * /api/v1/admin/services/bulk-status:
 *   patch:
 *     tags:
 *       - Services (Admin)
 *     summary: Bulk update status of multiple services
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - serviceIds
 *               - status
 *             properties:
 *               serviceIds:
 *                 type: array
 *                 items:
 *                   type: string
 *               status:
 *                 $ref: '#/components/schemas/ServiceStatus'
 *     responses:
 *       200:
 *         description: Status updated for matching services
 *       400:
 *         description: Validation error
 *       401/403:
 *         description: Unauthorized/Forbidden
 */
router.patch("/admin/services/bulk-status", authMiddleware, requirePermission("tours.edit"), validate(bulkUpdateServiceStatusSchema), serviceController.bulkUpdateServiceStatus);

/**
 * @openapi
 * /api/v1/admin/services:
 *   post:
 *     tags:
 *       - Services (Admin)
 *     summary: Create a hotel, package, or tour listing
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreateServiceRequest'
 *     responses:
 *       201:
 *         description: Service created successfully
 *       400:
 *         description: Validation error
 *       401/403:
 *         description: Unauthorized/Forbidden
 */
router.post("/admin/services", authMiddleware, requirePermission("tours.create"), validate(createServiceSchema), serviceController.createService);

/**
 * @openapi
 * /api/v1/admin/services/{serviceId}:
 *   get:
 *     tags:
 *       - Services (Admin)
 *     summary: View a managed service
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: serviceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Service details
 *       404:
 *         description: Service not found
 */
router.get("/admin/services/:serviceId", authMiddleware, requirePermission("tours.view"), serviceController.getAdminService);

/**
 * @openapi
 * /api/v1/admin/services/{serviceId}:
 *   patch:
 *     tags:
 *       - Services (Admin)
 *     summary: Update service details
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: serviceId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *               type:
 *                 type: string
 *                 enum: [HOTEL, PACKAGE, TOUR]
 *               providerName:
 *                 type: string
 *               providerId:
 *                 type: string
 *               metadata:
 *                 type: object
 *     responses:
 *       200:
 *         description: Service updated successfully
 */
router.patch("/admin/services/:serviceId", authMiddleware, requirePermission("tours.edit"), validate(updateServiceSchema), serviceController.updateService);

/**
 * @openapi
 * /api/v1/admin/services/{serviceId}/status:
 *   patch:
 *     tags:
 *       - Services (Admin)
 *     summary: Publish or unpublish a service
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: serviceId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/UpdateServiceStatusRequest'
 *     responses:
 *       200:
 *         description: Service status updated successfully
 */
router.patch("/admin/services/:serviceId/status", authMiddleware, requirePermission("tours.edit"), validate(updateServiceStatusSchema), serviceController.updateServiceStatus);
router.patch("/admin/services/:serviceId/featured", authMiddleware, requirePermission("tours.edit"), validate(updateServiceFeaturedSchema), serviceController.updateServiceFeatured);

/**
 * @openapi
 * /api/v1/admin/availability:
 *   get:
 *     tags:
 *       - Services (Admin)
 *     summary: Review managed availability
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: serviceId
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Availability overview
 */
router.get("/admin/availability", authMiddleware, requirePermission("tours.view"), serviceController.getAdminAvailability);

/**
 * @openapi
 * /api/v1/admin/services/{serviceId}/availability:
 *   put:
 *     tags:
 *       - Services (Admin)
 *     summary: Maintain availability manually
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: serviceId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AvailabilityUpdateRequest'
 *     responses:
 *       200:
 *         description: Availability updated successfully
 */
router.put("/admin/services/:serviceId/availability", authMiddleware, requirePermission("tours.edit"), validate(availabilityUpdateSchema), serviceController.updateAdminAvailability);

/**
 * @openapi
 * /api/v1/admin/services/{serviceId}/pricing:
 *   get:
 *     tags:
 *       - Services (Admin)
 *     summary: Review a service's pricing settings
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: serviceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Pricing settings
 */
router.get("/admin/services/:serviceId/pricing", authMiddleware, requirePermission("tours.view"), serviceController.getAdminPricing);

/**
 * @openapi
 * /api/v1/admin/services/{serviceId}/pricing:
 *   put:
 *     tags:
 *       - Services (Admin)
 *     summary: Maintain standard pricing
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: serviceId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/PricingUpdateRequest'
 *     responses:
 *       200:
 *         description: Pricing updated successfully
 */
router.put("/admin/services/:serviceId/pricing", authMiddleware, requirePermission("tours.edit"), validate(pricingUpdateSchema), serviceController.updateAdminPricing);

/**
 * @openapi
 * /api/v1/admin/services/{serviceId}:
 *   delete:
 *     tags:
 *       - Services (Admin)
 *     summary: Permanently delete a tour package (Admin only, without bookings)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: serviceId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Tour package deleted successfully
 *       400:
 *         description: Cannot delete tour with existing bookings
 *       401/403:
 *         description: Unauthorized/Forbidden
 *       404:
 *         description: Tour not found
 */
router.delete(
  "/admin/services/:serviceId",
  authMiddleware,
  requireRole("admin"),
  validate(serviceIdParamSchema, "params"),
  serviceController.deleteAdminService
);

// ==========================================
// Admin Packages CRUD
// ==========================================

router.get(
  "/admin/services/:serviceId/packages",
  authMiddleware,
  requirePermission("tours.view"),
  validate(serviceIdParamSchema, "params"),
  serviceController.getServicePackages
);

router.post(
  "/admin/services/:serviceId/packages",
  authMiddleware,
  requirePermission("tours.edit"),
  validate(serviceIdParamSchema, "params"),
  validate(createServicePackageSchema),
  serviceController.createAdminServicePackage
);

router.patch(
  "/admin/services/:serviceId/packages/:packageId",
  authMiddleware,
  requirePermission("tours.edit"),
  validate(packageIdParamSchema, "params"),
  validate(updateServicePackageSchema),
  serviceController.updateAdminServicePackage
);

router.delete(
  "/admin/services/:serviceId/packages/:packageId",
  authMiddleware,
  requirePermission("tours.edit"),
  validate(packageIdParamSchema, "params"),
  serviceController.deleteAdminServicePackage
);

// ==========================================
// Admin Time Slots CRUD
// ==========================================

router.get(
  "/admin/services/:serviceId/time-slots",
  authMiddleware,
  requirePermission("tours.view"),
  validate(serviceIdParamSchema, "params"),
  serviceController.getServiceTimeSlots
);

router.post(
  "/admin/services/:serviceId/time-slots",
  authMiddleware,
  requirePermission("tours.edit"),
  validate(serviceIdParamSchema, "params"),
  validate(createServiceTimeSlotSchema),
  serviceController.createAdminServiceTimeSlot
);

router.patch(
  "/admin/services/:serviceId/time-slots/:slotId",
  authMiddleware,
  requirePermission("tours.edit"),
  validate(timeSlotIdParamSchema, "params"),
  validate(updateServiceTimeSlotSchema),
  serviceController.updateAdminServiceTimeSlot
);

router.delete(
  "/admin/services/:serviceId/time-slots/:slotId",
  authMiddleware,
  requirePermission("tours.edit"),
  validate(timeSlotIdParamSchema, "params"),
  serviceController.deleteAdminServiceTimeSlot
);

// ==========================================
// Admin Pickup Zones CRUD
// ==========================================

router.get(
  "/admin/services/:serviceId/pickup-zones",
  authMiddleware,
  requirePermission("tours.view"),
  validate(serviceIdParamSchema, "params"),
  serviceController.getPickupZones
);

router.post(
  "/admin/services/:serviceId/pickup-zones",
  authMiddleware,
  requirePermission("tours.edit"),
  validate(serviceIdParamSchema, "params"),
  validate(createPickupZoneSchema),
  serviceController.createAdminPickupZone
);

router.patch(
  "/admin/pickup-zones/:zoneId",
  authMiddleware,
  requirePermission("tours.edit"),
  validate(pickupZoneIdParamSchema, "params"),
  validate(updatePickupZoneSchema),
  serviceController.updateAdminPickupZone
);

router.delete(
  "/admin/pickup-zones/:zoneId",
  authMiddleware,
  requirePermission("tours.edit"),
  validate(pickupZoneIdParamSchema, "params"),
  serviceController.deleteAdminPickupZone
);

// ==========================================
// Simple Product Builder: Draft Revisions, Archive/Restore & Global Pickup Assignments
// ==========================================

router.post(
  "/admin/services/:serviceId/revisions",
  authMiddleware,
  requirePermission("tours.edit"),
  validate(serviceIdParamSchema, "params"),
  async (req, res, next) => {
    try {
      const revision = await serviceRevisionService.getOrCreateActiveRevision(
        String(req.params.serviceId),
        (req as any).user?.id
      );
      return res.status(200).json({ success: true, data: revision });
    } catch (err) {
      return next(err);
    }
  }
);

router.patch(
  "/admin/services/:serviceId/revisions/:revisionId",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const updated = await serviceRevisionService.saveDraftRevision(
        String(req.params.serviceId),
        String(req.params.revisionId),
        {
          draftData: req.body?.draftData,
          expectedVersion: Number(req.body?.expectedVersion),
          actorId: (req as any).user?.id,
        }
      );
      return res.status(200).json({ success: true, data: updated });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  "/admin/services/:serviceId/revisions/:revisionId/publish",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const published = await serviceRevisionService.publishDraftRevision(
        String(req.params.serviceId),
        String(req.params.revisionId),
        {
          expectedVersion: req.body?.expectedVersion !== undefined ? Number(req.body.expectedVersion) : undefined,
          expectedServiceVersion:
            req.body?.expectedServiceVersion !== undefined ? Number(req.body.expectedServiceVersion) : undefined,
          actorId: (req as any).user?.id,
        }
      );
      return res.status(200).json({ success: true, data: published });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  "/admin/services/:serviceId/revisions/:revisionId/discard",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const discarded = await serviceRevisionService.discardDraftRevision(
        String(req.params.serviceId),
        String(req.params.revisionId),
        (req as any).user?.id
      );
      return res.status(200).json({ success: true, data: discarded });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  "/admin/services/:serviceId/archive",
  authMiddleware,
  requirePermission("tours.edit"),
  validate(serviceIdParamSchema, "params"),
  async (req, res, next) => {
    try {
      const archived = await serviceRevisionService.archiveService(
        String(req.params.serviceId),
        (req as any).user?.id
      );
      return res.status(200).json({ success: true, data: archived });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  "/admin/services/:serviceId/restore",
  authMiddleware,
  requirePermission("tours.edit"),
  validate(serviceIdParamSchema, "params"),
  async (req, res, next) => {
    try {
      const restored = await serviceRevisionService.restoreService(
        String(req.params.serviceId),
        (req as any).user?.id
      );
      return res.status(200).json({ success: true, data: restored });
    } catch (err) {
      return next(err);
    }
  }
);

router.get(
  "/admin/pickup-zones/global",
  authMiddleware,
  requirePermission("tours.view"),
  async (req, res, next) => {
    try {
      const includeInactive = String(req.query.includeInactive ?? "").toLowerCase() === "true";
      const zones = await serviceRevisionService.listGlobalPickupZones(includeInactive);
      return res.status(200).json({ success: true, data: zones });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  "/admin/pickup-zones/global",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const zone = await serviceRevisionService.createGlobalPickupZone(req.body || {});
      return res.status(201).json({ success: true, data: zone });
    } catch (err) {
      return next(err);
    }
  }
);

router.put(
  "/admin/pickup-zones/global/reorder",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds : [];
      const zones = await serviceRevisionService.reorderGlobalPickupZones(orderedIds);
      return res.status(200).json({ success: true, data: zones });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  "/admin/pickup-zones/global/restore-defaults",
  authMiddleware,
  requirePermission("tours.edit"),
  async (_req, res, next) => {
    try {
      const result = await serviceRevisionService.restoreDefaultGlobalPickupZones();
      return res.status(200).json({ success: true, data: result.zones, summary: result.summary });
    } catch (err) {
      return next(err);
    }
  }
);

router.patch(
  "/admin/pickup-zones/global/:zoneId",
  authMiddleware,
  requirePermission("tours.edit"),
  async (req, res, next) => {
    try {
      const zone = await serviceRevisionService.updateGlobalPickupZone(
        String(req.params.zoneId),
        req.body || {}
      );
      return res.status(200).json({ success: true, data: zone });
    } catch (err) {
      return next(err);
    }
  }
);

router.put(
  "/admin/services/:serviceId/pickup-assignments",
  authMiddleware,
  requirePermission("tours.edit"),
  validate(serviceIdParamSchema, "params"),
  async (req, res, next) => {
    try {
      const assignments = await serviceRevisionService.setServicePickupAssignments(
        String(req.params.serviceId),
        Array.isArray(req.body?.assignments) ? req.body.assignments : []
      );
      return res.status(200).json({ success: true, data: assignments });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;