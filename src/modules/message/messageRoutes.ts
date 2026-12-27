import { Router } from "express";
import authMiddleware from "../../shared/middleware/authMiddleware.js";
import requireRole from "../../shared/middleware/requireRole.js";
import validate from "../../shared/middleware/validate.js";
import {
  guestAccessRateLimiter,
  messageSubmissionRateLimiter,
} from "../../shared/middleware/rateLimiter.js";
import * as messageController from "./messageController.js";
import {
  guestMessageTokenParamSchema,
  listConversationsQuerySchema,
  listMessagesQuerySchema,
  messageBookingIdParamSchema,
  sendMessageBodySchema,
} from "./messageValidators.js";

const router = Router();

// Authenticated conversation inbox & unread badge
router.get(
  "/messages",
  authMiddleware,
  requireRole("admin", "staff", "customer", "affiliate"),
  validate(listConversationsQuerySchema, "query"),
  messageController.listConversations,
);

router.get(
  "/messages/unread-count",
  authMiddleware,
  requireRole("admin", "staff", "customer", "affiliate"),
  messageController.getUnreadCount,
);

// Admin-only conversation close/reopen
router.patch(
  "/messages/:bookingId/close",
  authMiddleware,
  requireRole("admin"),
  validate(messageBookingIdParamSchema, "params"),
  messageController.closeConversation,
);

router.patch(
  "/messages/:bookingId/reopen",
  authMiddleware,
  requireRole("admin"),
  validate(messageBookingIdParamSchema, "params"),
  messageController.reopenConversation,
);

// Guest token-based booking messaging (registered BEFORE :bookingId routes)
router.get(
  "/bookings/guest/:token/messages",
  guestAccessRateLimiter,
  validate(guestMessageTokenParamSchema, "params"),
  validate(listMessagesQuerySchema, "query"),
  messageController.getGuestBookingMessages,
);

router.post(
  "/bookings/guest/:token/messages",
  messageSubmissionRateLimiter,
  validate(guestMessageTokenParamSchema, "params"),
  validate(sendMessageBodySchema),
  messageController.sendGuestBookingMessage,
);

router.post(
  "/bookings/guest/:token/messages/read",
  guestAccessRateLimiter,
  validate(guestMessageTokenParamSchema, "params"),
  messageController.markGuestBookingMessagesRead,
);

// Authenticated booking-scoped messaging
router.get(
  "/bookings/:bookingId/messages",
  authMiddleware,
  requireRole("admin", "staff", "customer", "affiliate"),
  validate(messageBookingIdParamSchema, "params"),
  validate(listMessagesQuerySchema, "query"),
  messageController.getBookingMessages,
);

router.post(
  "/bookings/:bookingId/messages",
  authMiddleware,
  requireRole("admin", "staff", "customer", "affiliate"),
  messageSubmissionRateLimiter,
  validate(messageBookingIdParamSchema, "params"),
  validate(sendMessageBodySchema),
  messageController.sendBookingMessage,
);

router.post(
  "/bookings/:bookingId/messages/read",
  authMiddleware,
  requireRole("admin", "staff", "customer", "affiliate"),
  validate(messageBookingIdParamSchema, "params"),
  messageController.markBookingMessagesRead,
);

export default router;
