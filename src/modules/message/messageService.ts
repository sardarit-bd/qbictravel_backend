import AppError from "../../shared/utils/AppError.js";
import { hashToken } from "../payment/tokenUtils.js";
import { checkStaffPermission } from "../permission/permissionRepository.js";
import { dispatchNotification } from "../notification/notificationService.js";
import * as messageRepository from "./messageRepository.js";
import {
  emitConversationClosed,
  emitConversationReopened,
  emitMessageNew,
  emitMessageRead,
  emitUnreadCountUpdate,
} from "./messageSocketServer.js";
import type {
  ListConversationsQuery,
  ListMessagesQuery,
  MessageActor,
  MessageSenderRoleValue,
  SanitizedBookingMessage,
  SanitizedConversationDetail,
  SanitizedConversationSummary,
} from "./messageTypes.js";

export const MAX_MESSAGE_LENGTH = 2000;

/**
 * Sanitizes a raw message body into safe plain text:
 * - Removes <script> and <style> blocks
 * - Strips all HTML tags to prevent XSS payloads
 * - Removes null bytes and non-printable control characters (preserving tabs/newlines)
 * - Trims whitespace and enforces length between 1 and 2,000 characters
 */
export const sanitizePlainTextMessage = (rawBody: unknown): string => {
  if (typeof rawBody !== "string") {
    throw new AppError("Message body must be a plain text string", 400);
  }

  const stripped = rawBody
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();

  if (stripped.length === 0) {
    throw new AppError("Message body cannot be empty", 400);
  }

  if (stripped.length > MAX_MESSAGE_LENGTH) {
    throw new AppError(`Message body cannot exceed ${MAX_MESSAGE_LENGTH} characters`, 400);
  }

  return stripped;
};

const isAdminOrStaffRole = (role: string): boolean => role === "admin" || role === "staff";

const assertStaffHasBookingViewPermission = async (actor: MessageActor): Promise<void> => {
  if (actor.role === "staff") {
    const allowed = await checkStaffPermission(actor.id, "bookings.view");
    if (!allowed) {
      throw new AppError("Forbidden: insufficient permissions", 403);
    }
  }
};

const assertActorCanAccessBooking = async (
  booking: { customerId: string },
  actor: MessageActor,
): Promise<void> => {
  if (actor.role === "admin") {
    return;
  }

  if (actor.role === "staff") {
    await assertStaffHasBookingViewPermission(actor);
    return;
  }

  if (actor.role === "customer" || actor.role === "affiliate") {
    if (booking.customerId !== actor.id) {
      throw new AppError("Forbidden: you can only access messages for your own bookings", 403);
    }
    return;
  }

  throw new AppError("Forbidden: insufficient permissions", 403);
};

const resolveCustomerDisplayName = (booking: {
  isGuest: boolean;
  customer?: { name: string } | null;
  guestSnapshot?: { guestName: string } | null;
}): string => {
  if (booking.isGuest && booking.guestSnapshot?.guestName) {
    return booking.guestSnapshot.guestName;
  }
  return booking.customer?.name || "Customer";
};

/**
 * Maps a raw BookingMessage record to a sanitized API payload.
 * Business Rule #10: Read status only; NEVER expose readByAdminAt or readByCustomerAt timestamps.
 */
const mapSanitizedMessage = (
  msg: {
    id: string;
    bookingId: string;
    senderRole: string;
    senderName: string;
    body: string;
    readByAdminAt: Date | null;
    readByCustomerAt: Date | null;
    createdAt: Date;
    senderUser?: { avatarUrl: string | null } | null;
  },
  viewerIsAdminOrStaff: boolean,
): SanitizedBookingMessage => {
  const isReadByAdmin = Boolean(msg.readByAdminAt);
  const isReadByCustomer = Boolean(msg.readByCustomerAt);

  return {
    id: msg.id,
    bookingId: msg.bookingId,
    senderRole: msg.senderRole as MessageSenderRoleValue,
    senderName: msg.senderName,
    senderAvatarUrl: msg.senderUser?.avatarUrl ?? null,
    body: msg.body,
    isReadByAdmin,
    isReadByCustomer,
    isRead: viewerIsAdminOrStaff ? isReadByAdmin : isReadByCustomer,
    createdAt: msg.createdAt,
  };
};

const resolveValidGuestToken = async (rawToken: string) => {
  const tokenHash = hashToken(rawToken);
  const tokenRecord = await messageRepository.findGuestTokenForMessaging(tokenHash);

  if (!tokenRecord) {
    throw new AppError("Invalid or expired booking access link", 404);
  }

  if (tokenRecord.revokedAt) {
    throw new AppError("This booking access link has been revoked", 403);
  }

  if (new Date() > new Date(tokenRecord.expiresAt)) {
    throw new AppError("This booking access link has expired", 410);
  }

  if (!tokenRecord.booking) {
    throw new AppError("Booking not found", 404);
  }

  return tokenRecord.booking;
};

/**
 * Dispatches website-only in-app notifications (NO emails).
 */
const notifyMessageRecipients = async (params: {
  booking: {
    id: string;
    bookingNumber: string | null;
    customerId: string;
    isGuest: boolean;
    service: { name: string };
  };
  senderRole: MessageSenderRoleValue;
  senderName: string;
  messageId: string;
  bodyPreview: string;
}): Promise<void> => {
  const ref = params.booking.bookingNumber || params.booking.id.slice(0, 8).toUpperCase();
  const snippet =
    params.bodyPreview.length > 100
      ? `${params.bodyPreview.slice(0, 97)}...`
      : params.bodyPreview;

  if (params.senderRole === "CUSTOMER" || params.senderRole === "GUEST") {
    const recipientIds = await messageRepository.findActiveAdminAndStaffRecipientIds();
    await Promise.all(
      recipientIds.map((recipientUserId) =>
        dispatchNotification({
          recipientUserId,
          type: "message.received",
          title: `New Message on Booking ${ref}`,
          message: `${params.senderName}: ${snippet}`,
          entityType: "message",
          entityId: params.booking.id,
          actionUrl: `/admin/messages?bookingId=${params.booking.id}`,
          idempotencyKey: `booking-message:${params.messageId}:${recipientUserId}`,
          metadata: {
            bookingId: params.booking.id,
            bookingNumber: params.booking.bookingNumber,
            senderRole: params.senderRole,
          },
        }),
      ),
    );
  } else if (!params.booking.isGuest && params.booking.customerId) {
    await dispatchNotification({
      recipientUserId: params.booking.customerId,
      type: "message.received",
      title: `New Reply on Booking ${ref}`,
      message: `${params.senderName}: ${snippet}`,
      entityType: "message",
      entityId: params.booking.id,
      actionUrl: `/dashboard/messages?bookingId=${params.booking.id}`,
      idempotencyKey: `booking-message:${params.messageId}:${params.booking.customerId}`,
      metadata: {
        bookingId: params.booking.id,
        bookingNumber: params.booking.bookingNumber,
        senderRole: params.senderRole,
      },
    });
  }
};

export const listConversations = async (
  actor: MessageActor,
  query: ListConversationsQuery,
) => {
  if (actor.role === "agent") {
    throw new AppError("Forbidden: insufficient permissions", 403);
  }

  await assertStaffHasBookingViewPermission(actor);

  const viewerIsAdminOrStaff = isAdminOrStaffRole(actor.role);
  const { bookings, total, page, limit } = await messageRepository.listConversations({
    isAdminOrStaff: viewerIsAdminOrStaff,
    customerId: viewerIsAdminOrStaff ? undefined : actor.id,
    query,
  });

  const conversations: SanitizedConversationSummary[] = bookings.map((b) => {
    const last = b.messages[0] ?? null;
    return {
      bookingId: b.id,
      bookingNumber: b.bookingNumber,
      serviceName: b.service.name,
      bookingStatus: b.status,
      customerName: resolveCustomerDisplayName(b),
      customerAvatarUrl: b.isGuest ? null : (b.customer?.avatarUrl ?? null),
      isGuest: b.isGuest,
      isClosed: Boolean(b.conversationClosedAt),
      unreadCount: b._count.messages,
      lastMessage: last
        ? {
            id: last.id,
            senderRole: last.senderRole as MessageSenderRoleValue,
            senderName: last.senderName,
            body: last.body,
            createdAt: last.createdAt,
          }
        : null,
    };
  });

  return {
    conversations,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const getUnreadCount = async (actor: MessageActor) => {
  if (actor.role === "agent") {
    throw new AppError("Forbidden: insufficient permissions", 403);
  }

  await assertStaffHasBookingViewPermission(actor);

  if (isAdminOrStaffRole(actor.role)) {
    return messageRepository.countUnreadMessagesForAdmin();
  }

  return messageRepository.countUnreadMessagesForCustomer(actor.id);
};

export const getBookingMessages = async (
  bookingId: string,
  actor: MessageActor,
  query: ListMessagesQuery,
): Promise<SanitizedConversationDetail> => {
  const booking = await messageRepository.findBookingForMessaging(bookingId);
  if (!booking) {
    throw new AppError("Booking not found", 404);
  }

  await assertActorCanAccessBooking(booking, actor);

  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(100, Math.max(1, query.limit ?? 50));
  const { messages, total } = await messageRepository.listMessagesByBookingId(
    booking.id,
    page,
    limit,
  );

  const viewerIsAdminOrStaff = isAdminOrStaffRole(actor.role);

  return {
    booking: {
      id: booking.id,
      bookingNumber: booking.bookingNumber,
      serviceName: booking.service.name,
      status: booking.status,
      customerName: resolveCustomerDisplayName(booking),
      customerAvatarUrl: booking.isGuest ? null : (booking.customer?.avatarUrl ?? null),
      isGuest: booking.isGuest,
      isClosed: Boolean(booking.conversationClosedAt),
    },
    messages: messages.map((m) => mapSanitizedMessage(m, viewerIsAdminOrStaff)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const sendBookingMessage = async (
  bookingId: string,
  actor: MessageActor,
  rawBody: unknown,
): Promise<SanitizedBookingMessage> => {
  const booking = await messageRepository.findBookingForMessaging(bookingId);
  if (!booking) {
    throw new AppError("Booking not found", 404);
  }

  await assertActorCanAccessBooking(booking, actor);

  if (booking.conversationClosedAt) {
    throw new AppError("This conversation is closed and cannot receive new messages", 403);
  }

  const body = sanitizePlainTextMessage(rawBody);
  const now = new Date();
  const viewerIsAdminOrStaff = isAdminOrStaffRole(actor.role);
  const senderRole: MessageSenderRoleValue =
    actor.role === "admin"
      ? "ADMIN"
      : actor.role === "staff"
        ? "STAFF"
        : "CUSTOMER";

  const created = await messageRepository.createBookingMessage({
    bookingId: booking.id,
    senderRole,
    senderUserId: actor.id,
    senderName: actor.name,
    body,
    readByAdminAt: viewerIsAdminOrStaff ? now : null,
    readByCustomerAt: viewerIsAdminOrStaff ? null : now,
  });

  await notifyMessageRecipients({
    booking,
    senderRole,
    senderName: actor.name,
    messageId: created.id,
    bodyPreview: body,
  });

  const sanitized = mapSanitizedMessage(created, viewerIsAdminOrStaff);
  emitMessageNew(booking.id, sanitized, booking.customerId, booking.isGuest);
  void emitUnreadCountUpdate(booking.id, booking.customerId, booking.isGuest);

  return sanitized;
};

export const markBookingMessagesRead = async (
  bookingId: string,
  actor: MessageActor,
) => {
  const booking = await messageRepository.findBookingForMessaging(bookingId);
  if (!booking) {
    throw new AppError("Booking not found", 404);
  }

  await assertActorCanAccessBooking(booking, actor);

  const now = new Date();
  const viewerIsAdminOrStaff = isAdminOrStaffRole(actor.role);
  const updatedCount = viewerIsAdminOrStaff
    ? await messageRepository.markMessagesReadByAdmin(booking.id, now)
    : await messageRepository.markMessagesReadByCustomer(booking.id, now);

  if (updatedCount > 0) {
    emitMessageRead(
      booking.id,
      viewerIsAdminOrStaff ? "ADMIN" : "CUSTOMER",
      updatedCount,
      booking.customerId,
      booking.isGuest,
    );
    void emitUnreadCountUpdate(booking.id, booking.customerId, booking.isGuest);
  }

  return { updatedCount };
};

export const getGuestBookingMessages = async (
  rawToken: string,
  query: ListMessagesQuery,
): Promise<SanitizedConversationDetail> => {
  const booking = await resolveValidGuestToken(rawToken);
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(100, Math.max(1, query.limit ?? 50));
  const { messages, total } = await messageRepository.listMessagesByBookingId(
    booking.id,
    page,
    limit,
  );

  return {
    booking: {
      id: booking.id,
      bookingNumber: booking.bookingNumber,
      serviceName: booking.service.name,
      status: booking.status,
      customerName: resolveCustomerDisplayName(booking),
      customerAvatarUrl: booking.isGuest ? null : (booking.customer?.avatarUrl ?? null),
      isGuest: booking.isGuest,
      isClosed: Boolean(booking.conversationClosedAt),
    },
    messages: messages.map((m) => mapSanitizedMessage(m, false)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const sendGuestBookingMessage = async (
  rawToken: string,
  rawBody: unknown,
): Promise<SanitizedBookingMessage> => {
  const booking = await resolveValidGuestToken(rawToken);

  if (booking.conversationClosedAt) {
    throw new AppError("This conversation is closed and cannot receive new messages", 403);
  }

  const body = sanitizePlainTextMessage(rawBody);
  const senderName = resolveCustomerDisplayName(booking);
  const now = new Date();

  const created = await messageRepository.createBookingMessage({
    bookingId: booking.id,
    senderRole: "GUEST",
    senderUserId: null,
    senderName,
    body,
    readByAdminAt: null,
    readByCustomerAt: now,
  });

  await notifyMessageRecipients({
    booking,
    senderRole: "GUEST",
    senderName,
    messageId: created.id,
    bodyPreview: body,
  });

  const sanitized = mapSanitizedMessage(created, false);
  emitMessageNew(booking.id, sanitized, booking.customerId, booking.isGuest);
  void emitUnreadCountUpdate(booking.id, booking.customerId, booking.isGuest);

  return sanitized;
};

export const markGuestBookingMessagesRead = async (rawToken: string) => {
  const booking = await resolveValidGuestToken(rawToken);
  const updatedCount = await messageRepository.markMessagesReadByCustomer(
    booking.id,
    new Date(),
  );
  if (updatedCount > 0) {
    emitMessageRead(booking.id, "CUSTOMER", updatedCount, booking.customerId, booking.isGuest);
    void emitUnreadCountUpdate(booking.id, booking.customerId, booking.isGuest);
  }
  return { updatedCount };
};

export const closeConversation = async (bookingId: string, actor: MessageActor) => {
  if (actor.role !== "admin") {
    throw new AppError("Forbidden: only administrators can close conversations", 403);
  }

  const booking = await messageRepository.findBookingForMessaging(bookingId);
  if (!booking) {
    throw new AppError("Booking not found", 404);
  }

  const updated = await messageRepository.closeBookingConversation(booking.id, actor.id);
  emitConversationClosed(updated.id, updated.bookingNumber, updated.customerId, updated.isGuest);
  return {
    bookingId: updated.id,
    bookingNumber: updated.bookingNumber,
    isClosed: Boolean(updated.conversationClosedAt),
  };
};

export const reopenConversation = async (bookingId: string, actor: MessageActor) => {
  if (actor.role !== "admin") {
    throw new AppError("Forbidden: only administrators can reopen conversations", 403);
  }

  const booking = await messageRepository.findBookingForMessaging(bookingId);
  if (!booking) {
    throw new AppError("Booking not found", 404);
  }

  const updated = await messageRepository.reopenBookingConversation(booking.id);
  emitConversationReopened(updated.id, updated.bookingNumber, updated.customerId, updated.isGuest);
  return {
    bookingId: updated.id,
    bookingNumber: updated.bookingNumber,
    isClosed: Boolean(updated.conversationClosedAt),
  };
};
