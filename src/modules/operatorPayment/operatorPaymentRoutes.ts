import { Router } from "express";
import authMiddleware from "../../shared/middleware/authMiddleware.js";
import requireRole from "../../shared/middleware/requireRole.js";
import validate from "../../shared/middleware/validate.js";
import * as controller from "./operatorPaymentController.js";
import {
  assignOperatorSchema,
  createOperatorPaymentSchema,
  voidOperatorPaymentSchema,
} from "./operatorPaymentValidators.js";

const router = Router();

// All Operator Payment & Operator Assignment endpoints are strictly Admin-only.
const adminOnly = [authMiddleware, requireRole("admin")];

router.get("/admin/operator-payments", ...adminOnly, controller.listOperatorPayments);

router.get(
  "/admin/operator-payments/bookings/:bookingId",
  ...adminOnly,
  controller.getBookingOperatorPaymentHistory
);

router.get("/admin/operator-payments/:id", ...adminOnly, controller.getOperatorPaymentById);

router.post(
  "/admin/operator-payments",
  ...adminOnly,
  validate(createOperatorPaymentSchema),
  controller.recordOperatorPayment
);

router.post(
  "/admin/operator-payments/:id/void",
  ...adminOnly,
  validate(voidOperatorPaymentSchema),
  controller.voidOperatorPayment
);

router.put(
  "/admin/bookings/:bookingId/operator",
  ...adminOnly,
  validate(assignOperatorSchema),
  controller.assignBookingOperator
);

router.put(
  "/admin/services/:serviceId/operator",
  ...adminOnly,
  validate(assignOperatorSchema),
  controller.assignServiceOperator
);

export default router;
