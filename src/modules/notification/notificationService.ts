import env from "../../config/env.js";
import logger from "../../shared/logger/logger.js";
import { sendEmail, type MailAttachment } from "../../shared/utils/mailer.js";
import {
  formatMeetingPointEmailHtml,
  formatMeetingPointEmailText,
  type BookingTransferSnapshot,
} from "../../shared/utils/pickupTransferConfig.js";
import * as notificationRepository from "./notificationRepository.js";
import { NOTIFICATION_EVENTS } from "./notificationTypes.js";
import type {
  CreateNotificationInput,
  MessageContext,
  NotificationEventValue,
  NotificationPreferencesInput,
  NotificationQueryFilters,
  PersistentNotificationType,
  UpdateNotificationSettingsInput,
} from "./notificationTypes.js";
import {
  extractBookingConfirmationData,
  renderBookingConfirmationEmail,
  renderBookingUpdateEmail,
} from "./bookingConfirmationEmailTemplate.js";
import { getOrCreatePaymentReceipt } from "../invoice/invoiceService.js";
import { dashboardEventHub } from "../event/eventHub.js";

const inFlightConfirmationEmails = new Set<string>();

const humanize = (value: string): string => value.replace(/_/g, " ").toLowerCase();

export const getSettings = async () => {
  const stored = await notificationRepository.listSettings();
  const byEvent = new Map(stored.map((setting) => [setting.event, setting]));

  return {
    settings: NOTIFICATION_EVENTS.map((event) => ({
      event,
      enabled: byEvent.get(event)?.enabled ?? true,
      updatedAt: byEvent.get(event)?.updatedAt ?? null,
    })),
  };
};

export const updateSettings = async (adminId: string, input: UpdateNotificationSettingsInput) => {
  await notificationRepository.upsertSettings(input.settings, adminId);
  return getSettings();
};

/**
 * Creates and persists an in-app notification record and broadcasts a minimal
 * notification.created event to the specific recipient via the existing SSE event hub.
 */
export const dispatchNotification = async (input: CreateNotificationInput) => {
  try {
    // Check recipient's in-app notification preference
    const prefs = await notificationRepository.getPreferences(input.recipientUserId);
    const category = input.entityType;

    if (category === "booking" && prefs.bookingInApp === false) return null;
    if (category === "payment" && prefs.paymentInApp === false) return null;
    if (category === "commission" && prefs.commissionInApp === false) return null;
    if (category === "assignment" && prefs.assignmentInApp === false) return null;

    const notification = await notificationRepository.createNotification(input);

    // Commit to DB first, then publish minimal SSE event (never raw sensitive metadata)
    dashboardEventHub.publishEvent("notification.created", notification.id, {
      recipientUserId: notification.recipientUserId,
      notificationId: notification.id,
      type: notification.type,
      entityType: notification.entityType,
      entityId: notification.entityId,
    });

    return notification;
  } catch (error) {
    logger.error({ err: error, input }, "Failed to create or publish persistent notification");
    return null;
  }
};

/**
 * Resolves recipients and dispatches role-based persistent notifications for booking lifecycle events.
 */
export const notifyBookingEvent = async (
  bookingId: string,
  type: PersistentNotificationType,
  details?: {
    customTitle?: string;
    customMessage?: string;
    extraMetadata?: Record<string, unknown>;
  },
): Promise<void> => {
  try {
    const booking = await notificationRepository.findBookingRecipients(bookingId);
    if (!booking) return;

    const adminIds = await notificationRepository.findActiveAdminUserIds();
    const serviceName = booking.service.name;
    const ref = booking.bookingNumber || booking.id.slice(0, 8).toUpperCase();

    // 1. Resolve Admin Notifications
    for (const adminId of adminIds) {
      let title = `Booking Update: ${ref}`;
      let message = `Booking ${ref} for ${serviceName} has been updated.`;

      if (type === "booking.created") {
        title = `New Booking Created: ${ref}`;
        message = `A new booking has been submitted for ${serviceName}.`;
      } else if (type === "booking.approved") {
        title = `Booking Approved: ${ref}`;
        message = `Booking ${ref} has been approved.`;
      } else if (type === "booking.rejected") {
        title = `Booking Rejected: ${ref}`;
        message = `Booking ${ref} was rejected.`;
      } else if (type === "booking.completed") {
        title = `Tour Completed: ${ref}`;
        message = `Tour for booking ${ref} has been marked as completed.`;
      } else if (type === "booking.cancelled") {
        title = `Booking Cancelled: ${ref}`;
        message = `Booking ${ref} has been cancelled.`;
      }

      await dispatchNotification({
        recipientUserId: adminId,
        type,
        title: details?.customTitle || title,
        message: details?.customMessage || message,
        entityType: "booking",
        entityId: booking.id,
        actionUrl: `/dashboard/admin/bookings`,
        idempotencyKey: `notif_${adminId}_${booking.id}_${type}`,
        metadata: details?.extraMetadata,
      });
    }

    // 2. Resolve Agent Notifications
    if (booking.agentId && booking.agent && booking.agent.status === "active") {
      let agentTitle = `Booking Update: ${ref}`;
      let agentMessage = `Your booking ${ref} has been updated.`;
      let agentType = type;

      if (type === "booking.created") {
        agentType = "agent.booking_created";
        agentTitle = `Booking Confirmed: ${ref}`;
        agentMessage = `Your partner booking for ${serviceName} has been created.`;
      } else if (type === "booking.approved") {
        agentType = "agent.price_approved";
        agentTitle = `Special Price Approved: ${ref}`;
        agentMessage = `Your booking ${ref} has been approved by admin.`;
      } else if (type === "booking.rejected") {
        agentType = "agent.price_rejected";
        agentTitle = `Price Request Rejected: ${ref}`;
        agentMessage = `Your booking price request for ${ref} was not approved.`;
      }

      await dispatchNotification({
        recipientUserId: booking.agent.id,
        type: agentType,
        title: agentTitle,
        message: agentMessage,
        entityType: "booking",
        entityId: booking.id,
        actionUrl: `/dashboard/agent/bookings`,
        idempotencyKey: `notif_${booking.agent.id}_${booking.id}_${agentType}`,
        metadata: details?.extraMetadata,
      });
    }

    // 3. Resolve Customer Notifications (if not a guest)
    if (!booking.isGuest && booking.customerId && booking.customer && booking.customer.status === "active") {
      let custTitle = `Booking Update: ${ref}`;
      let custMessage = `Your booking for ${serviceName} status is now ${booking.status}.`;

      if (type === "booking.created") {
        custTitle = `Booking Confirmation: ${ref}`;
        custMessage = `Thank you! Your booking for ${serviceName} is confirmed.`;
      } else if (type === "booking.completed") {
        custTitle = `Tour Completed: ${ref}`;
        custMessage = `We hope you enjoyed your tour ${serviceName}!`;
      } else if (type === "booking.cancelled") {
        custTitle = `Booking Cancelled: ${ref}`;
        custMessage = `Your booking ${ref} has been cancelled.`;
      }

      await dispatchNotification({
        recipientUserId: booking.customer.id,
        type,
        title: custTitle,
        message: custMessage,
        entityType: "booking",
        entityId: booking.id,
        actionUrl: `/dashboard/bookings/${booking.id}`,
        idempotencyKey: `notif_${booking.customer.id}_${booking.id}_${type}`,
        metadata: details?.extraMetadata,
      });
    }

    // 4. Resolve Assigned Staff Notifications
    if (booking.assignedStaffId && booking.assignedStaff && booking.assignedStaff.status === "active") {
      await dispatchNotification({
        recipientUserId: booking.assignedStaff.id,
        type: type === "booking.staff_assigned" ? "booking.staff_assigned" : "booking.updated",
        title: `Assigned Tour Update: ${ref}`,
        message: `Status for assigned tour ${serviceName} is now ${booking.status}.`,
        entityType: "booking",
        entityId: booking.id,
        actionUrl: `/dashboard/staff/bookings`,
        idempotencyKey: `notif_${booking.assignedStaff.id}_${booking.id}_${type}`,
        metadata: details?.extraMetadata,
      });
    }

    // 5. Resolve Affiliate Attribution Notifications
    const affiliateUserId = booking.affiliateAttribution?.affiliate?.user?.id;
    if (affiliateUserId && type === "booking.created") {
      await dispatchNotification({
        recipientUserId: affiliateUserId,
        type: "affiliate.commission_generated",
        title: `Affiliate Referral Recorded`,
        message: `A new booking ${ref} was made through your referral link.`,
        entityType: "booking",
        entityId: booking.id,
        actionUrl: `/dashboard/affiliate/bookings`,
        idempotencyKey: `notif_${affiliateUserId}_${booking.id}_referral`,
      });
    }
  } catch (err) {
    logger.error({ err, bookingId, type }, "Failed to resolve and send booking notifications");
  }
};

/**
 * Resolves recipients and dispatches notifications for payment verification/refund events.
 */
export const notifyPaymentEvent = async (
  bookingId: string,
  type: "payment.verified" | "payment.refunded" | "payment.failed",
  details?: { paymentId?: string; reason?: string },
): Promise<void> => {
  try {
    const booking = await notificationRepository.findBookingRecipients(bookingId);
    if (!booking) return;

    const ref = booking.bookingNumber || booking.id.slice(0, 8).toUpperCase();
    const adminIds = await notificationRepository.findActiveAdminUserIds();

    // 1. Notify Admins
    for (const adminId of adminIds) {
      await dispatchNotification({
        recipientUserId: adminId,
        type,
        title: type === "payment.verified" ? `Payment Verified: ${ref}` : `Payment ${humanize(type)}: ${ref}`,
        message: `Payment for booking ${ref} has been updated to ${type}.`,
        entityType: "payment",
        entityId: details?.paymentId || booking.id,
        actionUrl: `/dashboard/admin/payments`,
        idempotencyKey: `notif_${adminId}_${booking.id}_${type}_${details?.paymentId || ""}`,
      });
    }

    // 2. Notify Customer (if registered)
    if (!booking.isGuest && booking.customerId && booking.customer && booking.customer.status === "active") {
      const custTitle =
        type === "payment.verified"
          ? `Payment Confirmed: ${ref}`
          : type === "payment.refunded"
          ? `Payment Refunded: ${ref}`
          : `Payment Issue: ${ref}`;
      const custMsg =
        type === "payment.verified"
          ? `Your payment for booking ${ref} has been successfully verified.`
          : type === "payment.refunded"
          ? `A refund for booking ${ref} has been processed.`
          : `There was an issue processing payment for booking ${ref}.`;

      await dispatchNotification({
        recipientUserId: booking.customer.id,
        type,
        title: custTitle,
        message: custMsg,
        entityType: "payment",
        entityId: details?.paymentId || booking.id,
        actionUrl: `/dashboard/bookings/${booking.id}`,
        idempotencyKey: `notif_${booking.customer.id}_${booking.id}_${type}_${details?.paymentId || ""}`,
      });
    }

    // 3. Notify Agent
    if (booking.agentId && booking.agent && booking.agent.status === "active") {
      await dispatchNotification({
        recipientUserId: booking.agent.id,
        type,
        title: `Payment Update: ${ref}`,
        message: `Payment status for booking ${ref} is now ${type}.`,
        entityType: "payment",
        entityId: details?.paymentId || booking.id,
        actionUrl: `/dashboard/agent/bookings`,
        idempotencyKey: `notif_${booking.agent.id}_${booking.id}_${type}_${details?.paymentId || ""}`,
      });
    }
  } catch (err) {
    logger.error({ err, bookingId, type }, "Failed to process payment notifications");
  }
};

/**
 * Resolves recipients and dispatches notifications when staff is assigned to a tour.
 */
export const notifyStaffAssignment = async (
  bookingId: string,
  staffUserId: string,
): Promise<void> => {
  try {
    const booking = await notificationRepository.findBookingRecipients(bookingId);
    if (!booking) return;

    const ref = booking.bookingNumber || booking.id.slice(0, 8).toUpperCase();
    const serviceName = booking.service.name;

    await dispatchNotification({
      recipientUserId: staffUserId,
      type: "booking.staff_assigned",
      title: `New Assignment: ${serviceName}`,
      message: `You have been assigned to tour booking ${ref} for ${serviceName}.`,
      entityType: "assignment",
      entityId: booking.id,
      actionUrl: `/dashboard/staff/bookings`,
      idempotencyKey: `notif_assign_${staffUserId}_${booking.id}`,
    });
  } catch (err) {
    logger.error({ err, bookingId, staffUserId }, "Failed to send staff assignment notification");
  }
};

/**
 * Email notification pipeline preserved and integrated with email preferences.
 */
const notifyBookingParties = async (
  bookingId: string,
  event: NotificationEventValue,
  subject: string,
  compose: (context: MessageContext) => string,
  attachments?: MailAttachment[],
): Promise<void> => {
  try {
    const setting = await notificationRepository.findSetting(event);
    if (setting && !setting.enabled) {
      return;
    }

    const booking = await notificationRepository.findBookingRecipients(bookingId);
    if (!booking) {
      return;
    }

    interface Recipient {
      userId?: string;
      name: string;
      email: string;
    }
    const recipients: Recipient[] = [];

    if (booking.isGuest && booking.guestSnapshot) {
      recipients.push({
        name: booking.guestSnapshot.guestName,
        email: booking.guestSnapshot.guestEmail,
      });
    } else if (booking.customer && booking.customer.status === "active") {
      recipients.push({
        userId: booking.customer.id,
        name: booking.customer.name,
        email: booking.customer.email,
      });
    }

    if (booking.agent && booking.agent.status === "active") {
      recipients.push({
        userId: booking.agent.id,
        name: booking.agent.name,
        email: booking.agent.email,
      });
    }

    for (const recipient of recipients) {
      try {
        if (recipient.userId) {
          const userPref = await notificationRepository.getPreferences(recipient.userId);
          if (
            (event === "BOOKING_CONFIRMATION" || event === "BOOKING_STATUS_CHANGE") &&
            userPref.bookingEmail === false
          ) {
            continue;
          }
          if (event === "PAYMENT_CONFIRMATION" && userPref.paymentEmail === false) {
            continue;
          }
        }

        let textBody = compose({
          recipientName: recipient.name,
          serviceName: booking.service.name,
          bookingNumber: booking.bookingNumber ?? null,
          status: booking.status,
          paymentStatus: booking.paymentStatus,
          fulfillmentStatus: booking.fulfillmentStatus,
        });

        let htmlBody: string | undefined;
        if (event === "BOOKING_CONFIRMATION" || event === "PAYMENT_CONFIRMATION") {
          try {
            const { prisma } = await import("../../lib/prisma.js");
            const paymentMeta = await prisma.booking.findUnique({
              where: { id: bookingId },
              select: {
                finalPrice: true,
                currency: true,
                depositRequiredAmount: true,
                metadata: true,
                payments: {
                  orderBy: { createdAt: "desc" },
                  take: 1,
                  select: { method: true },
                },
                paymentLinks: {
                  where: { status: "ACTIVE" },
                  orderBy: { createdAt: "desc" },
                  take: 1,
                  select: { externalUrl: true },
                },
              },
            });

            const metaObj =
              paymentMeta?.metadata && typeof paymentMeta.metadata === "object" && !Array.isArray(paymentMeta.metadata)
                ? (paymentMeta.metadata as Record<string, unknown>)
                : null;
            const transferSnapshot = (metaObj?.transferSnapshot ?? null) as BookingTransferSnapshot | null;
            let meetingPointHtml = "";
            if (transferSnapshot?.transferMode === "NO_TRANSFER") {
              const mpText = formatMeetingPointEmailText(transferSnapshot);
              if (mpText) {
                textBody = `${textBody}\n${mpText}`;
              }
              meetingPointHtml = formatMeetingPointEmailHtml(transferSnapshot);
            }

            const method = paymentMeta?.payments?.[0]?.method;
            let instructionsHtml: string | null = null;
            if (
              method &&
              ["CREDIT_CARD_LINK", "WISE", "REVOLUT", "CRYPTO"].includes(method)
            ) {
              instructionsHtml = await buildPaymentInstructionsHtml({
                bookingReference: bookingId,
                paymentMethod: method,
                totalAmount: Number(paymentMeta.finalPrice ?? 0),
                currency: paymentMeta.currency || "THB",
                depositAmount: paymentMeta.depositRequiredAmount
                  ? Number(paymentMeta.depositRequiredAmount)
                  : null,
                paymentLinkUrl: paymentMeta.paymentLinks?.[0]?.externalUrl || null,
              });
            }

            if (instructionsHtml || meetingPointHtml) {
              htmlBody = `<div style="font-family:sans-serif;line-height:1.5;color:#18282A;"><p>${textBody.replace(/\n/g, "<br/>")}</p>${meetingPointHtml}${instructionsHtml || ""}</div>`;
            }
          } catch {
            // Non-blocking fallback to plain-text email if payment/transfer metadata lookup is unavailable
          }
        }

        let finalSubject = subject;
        let finalText = textBody;

        if (!htmlBody) {
          try {
            const fullBooking = await notificationRepository.findBookingForConfirmationEmail(bookingId);
            if (fullBooking) {
              const updateData = extractBookingConfirmationData(fullBooking, {
                name: recipient.name,
                email: recipient.email,
              });
              const heading =
                event === "PAYMENT_CONFIRMATION"
                  ? "Payment Update"
                  : event === "BOOKING_STATUS_CHANGE"
                    ? "Booking Status Update"
                    : "Operational Update";
              const renderedUpdate = renderBookingUpdateEmail(updateData, {
                subject,
                heading,
                introText: textBody,
              });
              finalSubject = renderedUpdate.subject;
              finalText = renderedUpdate.text;
              htmlBody = renderedUpdate.html;
            }
          } catch {
            // Fall back to existing plain-text path if full lookup fails
          }
        }

        await sendEmail({
          to: recipient.email,
          subject: finalSubject,
          text: finalText,
          ...(htmlBody ? { html: htmlBody } : {}),
          attachments,
        });
      } catch (error) {
        logger.error({ err: error, bookingId, event }, "Failed to send booking email notification");
      }
    }
  } catch (error) {
    logger.error({ err: error, bookingId, event }, "Failed to process booking email notification");
  }
};

export const notifyBookingCreated = async (
  bookingId: string,
  options?: { guestAccessUrl?: string | null },
): Promise<void> => {
  // 1. Dispatch in-app persistent notifications
  await notifyBookingEvent(bookingId, "booking.created");

  // 2. Dispatch rich customer booking confirmation email (with duplicate-send protection)
  try {
    const setting = await notificationRepository.findSetting("BOOKING_CONFIRMATION");
    if (setting && !setting.enabled) {
      return;
    }

    const bookingRecipients = await notificationRepository.findBookingRecipients(bookingId);
    if (!bookingRecipients) {
      return;
    }

    // Fetch full backend-verified booking details — NEVER silently fall back to minimal recipient-only data
    let fullBooking: any = null;
    try {
      fullBooking = await notificationRepository.findBookingForConfirmationEmail(bookingId);
    } catch (lookupErr) {
      logger.error(
        {
          bookingId,
          event: "BOOKING_CONFIRMATION",
          errorName: lookupErr instanceof Error ? lookupErr.name : "UnknownError",
        },
        "Aborting booking confirmation email: failed to load complete booking details",
      );
      return;
    }

    if (!fullBooking) {
      logger.warn(
        { bookingId, event: "BOOKING_CONFIRMATION" },
        "Aborting booking confirmation email: complete booking record not found",
      );
      return;
    }

    const bookingDataSource = fullBooking;

    interface Recipient {
      userId?: string;
      name: string;
      email: string;
      phone?: string | null;
    }
    const recipients: Recipient[] = [];

    if (bookingRecipients.isGuest && bookingRecipients.guestSnapshot) {
      recipients.push({
        name: bookingRecipients.guestSnapshot.guestName,
        email: bookingRecipients.guestSnapshot.guestEmail,
        phone: bookingRecipients.guestSnapshot.guestPhone,
      });
    } else if (bookingRecipients.customer && bookingRecipients.customer.status === "active") {
      recipients.push({
        userId: bookingRecipients.customer.id,
        name: bookingRecipients.customer.name,
        email: bookingRecipients.customer.email,
        phone: (bookingRecipients.customer as any).phone ?? null,
      });
    }

    if (bookingRecipients.agent && bookingRecipients.agent.status === "active") {
      recipients.push({
        userId: bookingRecipients.agent.id,
        name: bookingRecipients.agent.name,
        email: bookingRecipients.agent.email,
      });
    }

    // Optional manual payment instructions HTML (for CREDIT_CARD_LINK, WISE, REVOLUT, CRYPTO)
    let paymentInstructionsHtml: string | null = null;
    try {
      const latestMethod = bookingDataSource?.payments?.[0]?.method;
      if (
        latestMethod &&
        ["CREDIT_CARD_LINK", "WISE", "REVOLUT", "CRYPTO"].includes(latestMethod) &&
        bookingDataSource.paymentStatus !== "PAID"
      ) {
        paymentInstructionsHtml = await buildPaymentInstructionsHtml({
          bookingReference: bookingDataSource.bookingNumber || bookingId.slice(0, 8).toUpperCase(),
          paymentMethod: latestMethod,
          totalAmount: Number(bookingDataSource.finalPrice ?? 0),
          currency: bookingDataSource.currency || "THB",
          depositAmount: bookingDataSource.depositRequiredAmount
            ? Number(bookingDataSource.depositRequiredAmount)
            : null,
          paymentLinkUrl: bookingDataSource.paymentLinks?.[0]?.externalUrl || null,
        });
      }
    } catch {
      paymentInstructionsHtml = null;
    }

    for (const recipient of recipients) {
      const dedupeKey = `email_booking_confirm_${bookingId}_${recipient.email.toLowerCase()}`;
      if (inFlightConfirmationEmails.has(dedupeKey)) {
        logger.info({ bookingId, to: recipient.email }, "Skipping duplicate in-flight booking confirmation email");
        continue;
      }

      inFlightConfirmationEmails.add(dedupeKey);
      try {
        if (recipient.userId) {
          const userPref = await notificationRepository.getPreferences(recipient.userId);
          if (userPref && userPref.bookingEmail === false) {
            continue;
          }
        }

        // Check persistent idempotency guard to prevent duplicate confirmation emails
        let alreadySent = false;
        try {
          alreadySent = Boolean(await notificationRepository.hasConfirmationEmailBeenSent(dedupeKey));
        } catch {
          alreadySent = false;
        }
        if (alreadySent) {
          logger.info({ bookingId, to: recipient.email }, "Skipping already-sent booking confirmation email");
          continue;
        }

        const emailData = extractBookingConfirmationData(bookingDataSource, recipient, {
          paymentInstructionsHtml,
          guestAccessUrl: options?.guestAccessUrl ?? null,
        });
        const rendered = renderBookingConfirmationEmail(emailData);

        await sendEmail({
          to: recipient.email,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
        });

        // Record successful delivery for duplicate prevention
        const auditUserId = recipient.userId || bookingDataSource.customerId || bookingRecipients.customerId;
        if (auditUserId) {
          try {
            await notificationRepository.recordConfirmationEmailSent({
              idempotencyKey: dedupeKey,
              recipientUserId: auditUserId,
              bookingId,
              recipientEmail: recipient.email,
            });
          } catch (recordErr) {
            logger.warn(
              { err: recordErr, bookingId, to: recipient.email },
              "Booking confirmation email sent, but failed to persist idempotency record",
            );
          }
        }
      } catch (error) {
        logger.error(
          { err: error, bookingId, event: "BOOKING_CONFIRMATION", to: recipient.email },
          "Failed to send booking confirmation email",
        );
      } finally {
        inFlightConfirmationEmails.delete(dedupeKey);
      }
    }
  } catch (error) {
    logger.error(
      { err: error, bookingId, event: "BOOKING_CONFIRMATION" },
      "Failed to process booking confirmation email",
    );
  }
};

export const notifyBookingStatusChanged = async (bookingId: string): Promise<void> => {
  try {
    const setting = await notificationRepository.findSetting("BOOKING_STATUS_CHANGE");
    if (setting && !setting.enabled) {
      return;
    }
  } catch {
    // Ignore DB check failure in isolated unit tests
  }
  // 1. Dispatch in-app persistent notifications
  await notifyBookingEvent(bookingId, "booking.updated");
  // 2. Dispatch email notifications
  await notifyBookingParties(bookingId, "BOOKING_STATUS_CHANGE", "Your booking status has changed", (c) =>
    `Hello ${c.recipientName},\n\nYour booking for ${c.serviceName} is now ${humanize(c.status)}.`,
  );
};

export const notifyPaymentDecision = async (
  bookingId: string,
  outcome: "CONFIRMED" | "REJECTED",
  paymentId?: string,
): Promise<void> => {
  const isConfirmed = outcome === "CONFIRMED";
  const type = isConfirmed ? "payment.verified" : "payment.failed";

  // 1. Dispatch in-app persistent notifications
  await notifyPaymentEvent(bookingId, type, { paymentId });

  let attachments: MailAttachment[] | undefined;

  // For confirmed payments, generate or retrieve the official payment receipt PDF
  if (outcome === "CONFIRMED") {
    try {
      const receipt = await getOrCreatePaymentReceipt(bookingId, paymentId);
      attachments = [
        {
          filename: receipt.filename,
          content: receipt.pdfBuffer,
          contentType: "application/pdf",
        },
      ];
    } catch (err: any) {
      logger.error(
        { bookingId, paymentId, err: err?.message || err },
        "Failed to generate payment receipt PDF for email attachment; proceeding without attachment",
      );
    }
  }

  return notifyBookingParties(
    bookingId,
    "PAYMENT_CONFIRMATION",
    outcome === "CONFIRMED" ? "Your payment has been confirmed" : "Your payment could not be verified",
    (c) =>
      outcome === "CONFIRMED"
        ? `Hello ${c.recipientName},\n\nWe have confirmed the payment for your ${c.serviceName} booking. Please find your official payment receipt attached.\n\nThank you for choosing PhuketTours!`
        : `Hello ${c.recipientName},\n\nWe could not verify the payment for your ${c.serviceName} booking. Please contact us or submit a new payment.`,
    attachments,
  );
};

export const notifyOperationalUpdate = async (bookingId: string): Promise<void> => {
  // 1. Dispatch in-app persistent notifications
  await notifyBookingEvent(bookingId, "booking.updated");
  // 2. Dispatch email notifications
  await notifyBookingParties(bookingId, "OPERATIONAL_UPDATE", "An update on your booking", (c) =>
    `Hello ${c.recipientName},\n\nYour ${c.serviceName} booking is now ${humanize(c.fulfillmentStatus)}.`,
  );
};

export const notifyBookingAmended = async (
  bookingId: string,
  changes: Record<string, any>,
  actor: { id: string; role: string }
): Promise<void> => {
  try {
    const booking = await notificationRepository.findBookingRecipients(bookingId);
    if (!booking) return;

    const ref = booking.bookingNumber || booking.id.slice(0, 8).toUpperCase();
    const serviceName = booking.service.name;
    const actorRoleLabel = actor.role === "admin" ? "Admin" : "Staff";

    // Build human-readable change lines
    const changeLines: string[] = [];
    if (changes.travelDate) {
      const fromStr = changes.travelDate.from ? new Date(changes.travelDate.from).toLocaleDateString("en-US") : "N/A";
      const toStr = changes.travelDate.to ? new Date(changes.travelDate.to).toLocaleDateString("en-US") : "N/A";
      changeLines.push(`- Travel Date: ${fromStr} -> ${toStr}`);
    }
    if (changes.guests) {
      const { from, to } = changes.guests;
      changeLines.push(
        `- Guests: ${from.adults}A, ${from.children}C, ${from.infants}I -> ${to.adults}A, ${to.children}C, ${to.infants}I`
      );
    }
    if (changes.pickupLocation) {
      changeLines.push(`- Pickup Location: ${changes.pickupLocation.from || "None"} -> ${changes.pickupLocation.to || "None"}`);
    }
    if (changes.customer) {
      if (changes.customer.name && changes.customer.name.from !== changes.customer.name.to) {
        changeLines.push(`- Lead Traveler Name: ${changes.customer.name.from} -> ${changes.customer.name.to}`);
      }
      if (changes.customer.phone && changes.customer.phone.from !== changes.customer.phone.to) {
        changeLines.push(`- Contact Phone: ${changes.customer.phone.from || "None"} -> ${changes.customer.phone.to || "None"}`);
      }
      if (changes.customer.email && changes.customer.email.from !== changes.customer.email.to) {
        changeLines.push(`- Contact Email: ${changes.customer.email.from} -> ${changes.customer.email.to}`);
      }
    }
    if (changes.notes) {
      changeLines.push(`- Special Requests / Notes: Updated`);
    }

    const changesText = changeLines.length > 0 ? changeLines.join("\n") : "- Booking details updated";
    const dashboardUrl = `${env.frontendUrl}/dashboard/bookings/${booking.id}`;

    // 1. Persistent in-app notification to customer (if registered customer)
    if (!booking.isGuest && booking.customerId && booking.customer && booking.customer.status === "active") {
      await dispatchNotification({
        recipientUserId: booking.customer.id,
        type: "booking.updated",
        title: `Booking Updated: ${ref}`,
        message: `Your booking for ${serviceName} has been updated by ${actorRoleLabel}.`,
        entityType: "booking",
        entityId: booking.id,
        actionUrl: `/dashboard/bookings/${booking.id}`,
        idempotencyKey: `notif_${booking.customer.id}_${booking.id}_amended_${Date.now()}`,
        metadata: { changes, actorRole: actor.role },
      });
    }

    // 2. Email notification to customer/guest
    await notifyBookingParties(
      bookingId,
      "BOOKING_STATUS_CHANGE",
      `Booking Update: ${serviceName} (${ref})`,
      (c) =>
        `Hello ${c.recipientName},\n\n` +
        `Your booking for ${c.serviceName} (Ref: ${ref}) has been updated by ${actorRoleLabel}.\n\n` +
        `Summary of Updates:\n` +
        `${changesText}\n\n` +
        `You can view your updated reservation and itinerary details anytime at:\n` +
        `${dashboardUrl}\n\n` +
        `If you have any questions, our support team is available at support@phukettours.com.\n\n` +
        `Warm regards,\nThe PhuketTours Team`
    );
  } catch (err) {
    logger.error({ err, bookingId }, "Failed to send booking amended notifications");
  }
};

export const notifyGuestBookingAccess = async (
  bookingId: string,
  guestAccessUrl: string,
  expiresAtIso?: string,
): Promise<void> => {
  const expiryFormatted = expiresAtIso
    ? new Date(expiresAtIso).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : "30 days";

  return notifyBookingParties(
    bookingId,
    "BOOKING_CONFIRMATION",
    "Your PhuketTours Booking Access Link",
    (c) =>
      `Hello ${c.recipientName},\n\n` +
      `Thank you for booking your Phuket experience with us!\n\n` +
      `Booking Reference: ${c.bookingNumber || bookingId.substring(0, 8).toUpperCase()}\n` +
      `Experience: ${c.serviceName}\n\n` +
      `You can view your full itinerary and manage your booking anytime without an account using your secure access link:\n` +
      `${guestAccessUrl}\n\n` +
      `This link is valid until ${expiryFormatted}. Please keep this email safe.\n\n` +
      `If you have questions or need to modify your booking, our support team is available at support@phukettours.com.\n\n` +
      `Warm regards,\nThe PhuketTours Team`,
  );
};

// Endpoints backing services
export const getUserNotifications = async (userId: string, filters: NotificationQueryFilters) => {
  return notificationRepository.listUserNotifications(userId, filters);
};

export const getUnreadCount = async (userId: string): Promise<{ unreadCount: number }> => {
  const count = await notificationRepository.countUnreadNotifications(userId);
  return { unreadCount: count };
};

export const markAsRead = async (id: string, userId: string) => {
  const notification = await notificationRepository.markNotificationAsRead(id, userId);
  return notification;
};

export const markAllAsRead = async (userId: string): Promise<{ markedCount: number }> => {
  const count = await notificationRepository.markAllNotificationsAsRead(userId);
  return { markedCount: count };
};

export const getUserPreferences = async (userId: string) => {
  return notificationRepository.getPreferences(userId);
};

export const setUserPreferences = async (userId: string, input: NotificationPreferencesInput) => {
  return notificationRepository.updatePreferences(userId, input);
};

export interface BookingPaymentEmailContext {
  bookingReference: string;
  paymentMethod: string;
  totalAmount: number;
  currency: string;
  depositAmount?: number | null;
  paymentLinkUrl?: string | null;
}

export const buildPaymentInstructionsHtml = async (
  ctx: BookingPaymentEmailContext
): Promise<string> => {
  const { getCheckoutPaymentMethodsConfig } = await import("../setting/settingService.js");
  const config = await getCheckoutPaymentMethodsConfig();
  const remaining =
    ctx.depositAmount && ctx.depositAmount < ctx.totalAmount
      ? Math.max(0, ctx.totalAmount - ctx.depositAmount)
      : 0;

  if (ctx.paymentMethod === "CREDIT_CARD_LINK") {
    return `
      <div style="margin-top:16px;padding:12px;border:1px solid #e5e7eb;border-radius:8px;">
        <p><strong>Booking Reference:</strong> ${ctx.bookingReference}</p>
        <p><strong>Required Deposit:</strong> ${ctx.currency} ${(ctx.depositAmount ?? ctx.totalAmount).toFixed(2)}</p>
        <p><strong>Remaining Balance:</strong> ${ctx.currency} ${remaining.toFixed(2)}</p>
        ${ctx.paymentLinkUrl ? `<p><strong>Secure Payment Link:</strong> <a href="${ctx.paymentLinkUrl}">${ctx.paymentLinkUrl}</a></p>` : ""}
        ${config.creditCardLink.emailContent ? `<p>${config.creditCardLink.emailContent}</p>` : ""}
      </div>
    `;
  }

  if (
    ctx.paymentMethod === "WISE" ||
    ctx.paymentMethod === "REVOLUT" ||
    ctx.paymentMethod === "CRYPTO"
  ) {
    const revolutUrl = config.revolut.paymentLinkUrl?.trim() || "https://revolut.me/qbictravel";
    const wiseUrl = config.wise.paymentLinkUrl?.trim() || "https://wise.com/pay/me/carls96";
    return `
      <div style="margin-top:16px;padding:12px;border:1px solid #e5e7eb;border-radius:8px;">
        <p><strong>Booking Reference:</strong> ${ctx.bookingReference}</p>
        <p><strong>Required Full Payment:</strong> ${ctx.currency} ${ctx.totalAmount.toFixed(2)}</p>
        <p><strong>Revolut Payment Link:</strong> <a href="${revolutUrl}">${revolutUrl}</a></p>
        ${config.revolut.accountDetails ? `<pre style="white-space:pre-wrap;">${config.revolut.accountDetails}</pre>` : ""}
        <p><strong>Wise Payment Link:</strong> <a href="${wiseUrl}">${wiseUrl}</a></p>
        ${config.wise.accountDetails ? `<pre style="white-space:pre-wrap;">${config.wise.accountDetails}</pre>` : ""}
        ${config.bankTransfer.accountDetails ? `<p><strong>Bank Details:</strong></p><pre style="white-space:pre-wrap;">${config.bankTransfer.accountDetails}</pre>` : ""}
        ${config.crypto.exchangeInstructions ? `<p>${config.crypto.exchangeInstructions}</p>` : ""}
        ${config.crypto.instructions ? `<p>${config.crypto.instructions}</p>` : ""}
      </div>
    `;
  }

  return "";
};
