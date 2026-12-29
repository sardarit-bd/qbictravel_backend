import { Router, type Request, type Response, type NextFunction } from "express";
import authMiddleware from "../../shared/middleware/authMiddleware.js";
import requireRole from "../../shared/middleware/requireRole.js";
import sendResponse from "../../shared/utils/response.js";
import {
  createTravelService,
  deleteTravelService,
  listAdminTravelServices,
  listPublicTravelServices,
  updateTravelService,
} from "./travelServiceService.js";

const router = Router();

// Public: active travel services ordered by displayOrder
router.get(
  "/travel-services",
  async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const items = await listPublicTravelServices();
      sendResponse(res, 200, true, "Travel services retrieved successfully", items);
    } catch (error) {
      next(error);
    }
  },
);

// Admin: list all travel services (active & inactive)
router.get(
  "/admin/travel-services",
  authMiddleware,
  requireRole("admin"),
  async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const items = await listAdminTravelServices();
      sendResponse(res, 200, true, "Admin travel services retrieved successfully", items);
    } catch (error) {
      next(error);
    }
  },
);

// Admin: create a new travel service
router.post(
  "/admin/travel-services",
  authMiddleware,
  requireRole("admin"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const created = await createTravelService(req.body, req.user?.id);
      sendResponse(res, 201, true, "Travel service created successfully", created);
    } catch (error) {
      next(error);
    }
  },
);

// Admin: update an existing travel service
router.patch(
  "/admin/travel-services/:id",
  authMiddleware,
  requireRole("admin"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await updateTravelService(
        req.params.id as string,
        req.body,
        req.user?.id,
      );
      sendResponse(res, 200, true, "Travel service updated successfully", updated);
    } catch (error) {
      next(error);
    }
  },
);

// Admin: delete a travel service
router.delete(
  "/admin/travel-services/:id",
  authMiddleware,
  requireRole("admin"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await deleteTravelService(req.params.id as string, req.user?.id);
      sendResponse(res, 200, true, "Travel service deleted successfully", result);
    } catch (error) {
      next(error);
    }
  },
);

export default router;
