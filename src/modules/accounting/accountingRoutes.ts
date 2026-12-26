import { Router } from "express";
import authMiddleware from "../../shared/middleware/authMiddleware.js";
import requireRole from "../../shared/middleware/requireRole.js";
import * as controller from "./accountingController.js";

const router = Router();

// All internal accounting & financial reporting endpoints are strictly Admin-only.
const adminOnly = [authMiddleware, requireRole("admin")];

router.get("/admin/accounting/summary", ...adminOnly, controller.getSummary);
router.get("/admin/accounting/daily", ...adminOnly, controller.getDaily);
router.get("/admin/accounting/operator-payables", ...adminOnly, controller.getOperatorPayables);
router.get("/admin/accounting/reconciliation", ...adminOnly, controller.getReconciliation);

export default router;
