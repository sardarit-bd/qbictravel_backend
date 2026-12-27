import { beforeEach, describe, expect, it, vi } from "vitest";
import * as messageService from "../../messageService.js";
import * as messageRepository from "../../messageRepository.js";
import * as permissionRepository from "../../../permission/permissionRepository.js";
import * as notificationService from "../../../notification/notificationService.js";
import type { MessageActor } from "../../messageTypes.js";

vi.mock("../../messageRepository.js");
vi.mock("../../../permission/permissionRepository.js");
vi.mock("../../../notification/notificationService.js");

const BOOKING_ID = "11111111-1111-4111-8111-111111111111";

const adminActor: MessageActor = {
  id: "admin-1",
  name: "Alice Admin",
  email: "admin@qbictravel.com",
  role: "admin",
};

const staffActor: MessageActor = {
  id: "staff-1",
  name: "Sam Staff",
  email: "staff@qbictravel.com",
  role: "staff",
};

const customerActor: MessageActor = {
  id: "cust-1",
  name: "Charlie Customer",
  email: "charlie@example.com",
  role: "customer",
};

const otherCustomerActor: MessageActor = {
  id: "cust-2",
  name: "Other Customer",
  email: "other@example.com",
  role: "customer",
};

const sampleBooking = {
  id: BOOKING_ID,
  bookingNumber: "QBT-2026-0001",
  customerId: "cust-1",
  status: "CONFIRMED",
  isGuest: false,
  assignedStaffId: "staff-1",
  conversationClosedAt: null as Date | null,
  conversationClosedById: null as string | null,
  service: { name: "Phi Phi Island Day Tour" },
  customer: { id: "cust-1", name: "Charlie Customer" },
  guestSnapshot: null as { guestName: string } | null,
};

const sampleMessage = {
  id: "msg-1",
  bookingId: BOOKING_ID,
  senderRole: "CUSTOMER" as const,
  senderName: "Charlie Customer",
  body: "Hello, what time is hotel pickup?",
  readByAdminAt: null as Date | null,
  readByCustomerAt: new Date("2026-12-27T10:00:00Z"),
  createdAt: new Date("2026-12-27T10:00:00Z"),
  senderUser: { avatarUrl: null as string | null },
};

describe("messageService unit tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(notificationService.dispatchNotification).mockResolvedValue(null);
  });

  describe("sanitizePlainTextMessage (plain-text & XSS & length)", () => {
    it("strips script/style blocks and HTML tags", () => {
      const sanitized = messageService.sanitizePlainTextMessage(
        '  Hello <script>alert("xss")</script><b>world</b> <img src=x onerror=alert(1)>!  ',
      );
      expect(sanitized).toBe("Hello world !");
    });

    it("rejects empty or HTML-only payloads", () => {
      expect(() => messageService.sanitizePlainTextMessage("   ")).toThrow(
        "Message body cannot be empty",
      );
      expect(() =>
        messageService.sanitizePlainTextMessage("<script>alert(1)</script>"),
      ).toThrow("Message body cannot be empty");
    });

    it("enforces maximum 2,000 character length", () => {
      const exact = "a".repeat(2000);
      expect(messageService.sanitizePlainTextMessage(exact)).toHaveLength(2000);

      const tooLong = "a".repeat(2001);
      expect(() => messageService.sanitizePlainTextMessage(tooLong)).toThrow(
        "Message body cannot exceed 2000 characters",
      );
    });
  });

  describe("authorization & shared conversation access", () => {
    it("allows Admin and authorized Staff to access the same booking conversation", async () => {
      vi.mocked(messageRepository.findBookingForMessaging).mockResolvedValue(sampleBooking as any);
      vi.mocked(messageRepository.listMessagesByBookingId).mockResolvedValue({
        messages: [sampleMessage],
        total: 1,
      });
      vi.mocked(permissionRepository.checkStaffPermission).mockResolvedValue(true);

      const adminView = await messageService.getBookingMessages(BOOKING_ID, adminActor, {});
      const staffView = await messageService.getBookingMessages(BOOKING_ID, staffActor, {});

      expect(adminView.booking.id).toBe(BOOKING_ID);
      expect(staffView.booking.id).toBe(BOOKING_ID);
      expect(adminView.messages[0].body).toBe(sampleMessage.body);
      expect(staffView.messages[0].body).toBe(sampleMessage.body);
    });

    it("denies Staff without bookings.view permission", async () => {
      vi.mocked(messageRepository.findBookingForMessaging).mockResolvedValue(sampleBooking as any);
      vi.mocked(permissionRepository.checkStaffPermission).mockResolvedValue(false);

      await expect(
        messageService.getBookingMessages(BOOKING_ID, staffActor, {}),
      ).rejects.toThrow("Forbidden: insufficient permissions");
    });

    it("enforces Customer booking ownership and blocks cross-booking access", async () => {
      vi.mocked(messageRepository.findBookingForMessaging).mockResolvedValue(sampleBooking as any);
      vi.mocked(messageRepository.listMessagesByBookingId).mockResolvedValue({
        messages: [sampleMessage],
        total: 1,
      });

      const ownView = await messageService.getBookingMessages(BOOKING_ID, customerActor, {});
      expect(ownView.booking.id).toBe(BOOKING_ID);

      await expect(
        messageService.getBookingMessages(BOOKING_ID, otherCustomerActor, {}),
      ).rejects.toThrow("Forbidden: you can only access messages for your own bookings");
    });
  });

  describe("read status without exposing exact timestamps & internal data protection", () => {
    it("returns boolean read status and never exposes readByAdminAt, readByCustomerAt, internalNotes, or netPrice", async () => {
      vi.mocked(messageRepository.findBookingForMessaging).mockResolvedValue(sampleBooking as any);
      vi.mocked(messageRepository.listMessagesByBookingId).mockResolvedValue({
        messages: [sampleMessage],
        total: 1,
      });

      const res = await messageService.getBookingMessages(BOOKING_ID, customerActor, {});
      const msg = res.messages[0] as unknown as Record<string, unknown>;
      const booking = res.booking as unknown as Record<string, unknown>;

      expect(msg.isReadByAdmin).toBe(false);
      expect(msg.isReadByCustomer).toBe(true);
      expect(msg.isRead).toBe(true);
      expect(msg).not.toHaveProperty("readByAdminAt");
      expect(msg).not.toHaveProperty("readByCustomerAt");

      expect(booking).not.toHaveProperty("internalNotes");
      expect(booking).not.toHaveProperty("netPrice");
      expect(booking).not.toHaveProperty("netPriceSnapshot");
      expect(booking).not.toHaveProperty("operatorPaymentStatus");
    });

    it("marks messages as read for Admin/Staff and Customer", async () => {
      vi.mocked(messageRepository.findBookingForMessaging).mockResolvedValue(sampleBooking as any);
      vi.mocked(messageRepository.markMessagesReadByAdmin).mockResolvedValue(2);
      vi.mocked(messageRepository.markMessagesReadByCustomer).mockResolvedValue(1);

      const adminRes = await messageService.markBookingMessagesRead(BOOKING_ID, adminActor);
      const custRes = await messageService.markBookingMessagesRead(BOOKING_ID, customerActor);

      expect(adminRes.updatedCount).toBe(2);
      expect(custRes.updatedCount).toBe(1);
    });
  });

  describe("message creation & website-only notifications", () => {
    it("creates customer message and dispatches website notifications to active Admin/Staff", async () => {
      vi.mocked(messageRepository.findBookingForMessaging).mockResolvedValue(sampleBooking as any);
      vi.mocked(messageRepository.createBookingMessage).mockResolvedValue(sampleMessage);
      vi.mocked(messageRepository.findActiveAdminAndStaffRecipientIds).mockResolvedValue([
        "admin-1",
        "staff-1",
      ]);

      const created = await messageService.sendBookingMessage(
        BOOKING_ID,
        customerActor,
        "Hello, what time is hotel pickup?",
      );

      expect(created.id).toBe("msg-1");
      expect(notificationService.dispatchNotification).toHaveBeenCalledTimes(2);
      expect(notificationService.dispatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          recipientUserId: "admin-1",
          type: "message.received",
          entityType: "message",
          entityId: BOOKING_ID,
        }),
      );
    });

    it("creates Admin/Staff reply and dispatches website notification to customer", async () => {
      vi.mocked(messageRepository.findBookingForMessaging).mockResolvedValue(sampleBooking as any);
      vi.mocked(messageRepository.createBookingMessage).mockResolvedValue({
        ...sampleMessage,
        id: "msg-2",
        senderRole: "ADMIN",
        senderName: "Alice Admin",
        body: "Pickup is at 07:30 AM.",
        readByAdminAt: new Date(),
        readByCustomerAt: null,
      });

      const created = await messageService.sendBookingMessage(
        BOOKING_ID,
        adminActor,
        "Pickup is at 07:30 AM.",
      );

      expect(created.senderRole).toBe("ADMIN");
      expect(notificationService.dispatchNotification).toHaveBeenCalledTimes(1);
      expect(notificationService.dispatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          recipientUserId: "cust-1",
          type: "message.received",
          entityType: "message",
          entityId: BOOKING_ID,
        }),
      );
    });
  });

  describe("Admin-only close/reopen & closed conversation restrictions", () => {
    it("allows Admin to close and reopen conversations, and denies Staff/Customer", async () => {
      vi.mocked(messageRepository.findBookingForMessaging).mockResolvedValue(sampleBooking as any);
      vi.mocked(messageRepository.closeBookingConversation).mockResolvedValue({
        ...sampleBooking,
        conversationClosedAt: new Date(),
        conversationClosedById: adminActor.id,
      } as any);
      vi.mocked(messageRepository.reopenBookingConversation).mockResolvedValue({
        ...sampleBooking,
        conversationClosedAt: null,
        conversationClosedById: null,
      } as any);

      const closed = await messageService.closeConversation(BOOKING_ID, adminActor);
      expect(closed.isClosed).toBe(true);

      const reopened = await messageService.reopenConversation(BOOKING_ID, adminActor);
      expect(reopened.isClosed).toBe(false);

      await expect(messageService.closeConversation(BOOKING_ID, staffActor)).rejects.toThrow(
        "Forbidden: only administrators can close conversations",
      );
      await expect(messageService.reopenConversation(BOOKING_ID, customerActor)).rejects.toThrow(
        "Forbidden: only administrators can reopen conversations",
      );
    });

    it("blocks new messages on a closed conversation", async () => {
      vi.mocked(messageRepository.findBookingForMessaging).mockResolvedValue({
        ...sampleBooking,
        conversationClosedAt: new Date(),
      } as any);

      await expect(
        messageService.sendBookingMessage(BOOKING_ID, customerActor, "Can I still message?"),
      ).rejects.toThrow("This conversation is closed and cannot receive new messages");
    });
  });

  describe("Guest token authorization", () => {
    const guestBooking = {
      ...sampleBooking,
      isGuest: true,
      guestSnapshot: { guestName: "Grace Guest" },
    };

    it("allows guest with valid token to read and send messages", async () => {
      vi.mocked(messageRepository.findGuestTokenForMessaging).mockResolvedValue({
        id: "tok-1",
        bookingId: BOOKING_ID,
        expiresAt: new Date(Date.now() + 3600_000),
        revokedAt: null,
        booking: guestBooking,
      } as any);
      vi.mocked(messageRepository.listMessagesByBookingId).mockResolvedValue({
        messages: [],
        total: 0,
      });
      vi.mocked(messageRepository.createBookingMessage).mockResolvedValue({
        ...sampleMessage,
        id: "msg-guest-1",
        senderRole: "GUEST",
        senderName: "Grace Guest",
        body: "Hi from guest",
      });
      vi.mocked(messageRepository.findActiveAdminAndStaffRecipientIds).mockResolvedValue([
        "admin-1",
      ]);

      const fetched = await messageService.getGuestBookingMessages("a".repeat(64), {});
      expect(fetched.booking.customerName).toBe("Grace Guest");

      const sent = await messageService.sendGuestBookingMessage("a".repeat(64), "Hi from guest");
      expect(sent.senderRole).toBe("GUEST");
      expect(notificationService.dispatchNotification).toHaveBeenCalledTimes(1);
    });

    it("rejects invalid, revoked, and expired guest tokens", async () => {
      vi.mocked(messageRepository.findGuestTokenForMessaging).mockResolvedValueOnce(null);
      await expect(
        messageService.getGuestBookingMessages("invalid-token-1234567890", {}),
      ).rejects.toThrow("Invalid or expired booking access link");

      vi.mocked(messageRepository.findGuestTokenForMessaging).mockResolvedValueOnce({
        id: "tok-2",
        bookingId: BOOKING_ID,
        expiresAt: new Date(Date.now() + 3600_000),
        revokedAt: new Date(),
        booking: guestBooking,
      } as any);
      await expect(
        messageService.getGuestBookingMessages("revoked-token-1234567890", {}),
      ).rejects.toThrow("This booking access link has been revoked");

      vi.mocked(messageRepository.findGuestTokenForMessaging).mockResolvedValueOnce({
        id: "tok-3",
        bookingId: BOOKING_ID,
        expiresAt: new Date(Date.now() - 1000),
        revokedAt: null,
        booking: guestBooking,
      } as any);
      await expect(
        messageService.getGuestBookingMessages("expired-token-1234567890", {}),
      ).rejects.toThrow("This booking access link has expired");
    });
  });
});
