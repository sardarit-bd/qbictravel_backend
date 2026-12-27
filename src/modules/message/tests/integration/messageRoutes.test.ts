import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import errorHandler from "../../../../shared/errors/errorHandler.js";
import messageRoutes from "../../messageRoutes.js";
import * as messageRepository from "../../messageRepository.js";
import * as permissionRepository from "../../../permission/permissionRepository.js";
import * as notificationService from "../../../notification/notificationService.js";
import type { UserRole } from "../../../../types/common.js";

vi.mock("../../../../shared/middleware/authMiddleware.js", () => ({
  default: (req: any, _res: any, next: any) => {
    const role = (req.headers["x-test-role"] as UserRole | undefined) || undefined;
    const id = (req.headers["x-test-user-id"] as string | undefined) || undefined;
    const name = (req.headers["x-test-user-name"] as string | undefined) || "Test User";

    if (!role || !id) {
      return next({ statusCode: 401, message: "Unauthorized, token missing" });
    }
    req.user = {
      id,
      name,
      email: `${id}@example.com`,
      role,
    };
    next();
  },
}));

vi.mock("../../messageRepository.js");
vi.mock("../../../permission/permissionRepository.js");
vi.mock("../../../notification/notificationService.js");

const BOOKING_ID = "22222222-2222-4222-8222-222222222222";
const VALID_GUEST_TOKEN = "a".repeat(64);

const app = express();
app.use(express.json());
app.use("/api/v1", messageRoutes);
app.use(errorHandler);

const baseBooking = {
  id: BOOKING_ID,
  bookingNumber: "QBT-2026-0100",
  customerId: "cust-1",
  status: "CONFIRMED",
  isGuest: false,
  assignedStaffId: "staff-1",
  conversationClosedAt: null as Date | null,
  conversationClosedById: null as string | null,
  service: { name: "James Bond Island Tour" },
  customer: { id: "cust-1", name: "Charlie Customer" },
  guestSnapshot: null as { guestName: string } | null,
};

const baseMessage = {
  id: "msg-100",
  bookingId: BOOKING_ID,
  senderRole: "CUSTOMER" as const,
  senderName: "Charlie Customer",
  body: "Hello from integration test",
  readByAdminAt: null as Date | null,
  readByCustomerAt: new Date("2026-12-27T10:00:00Z"),
  createdAt: new Date("2026-12-27T10:00:00Z"),
  senderUser: { avatarUrl: null as string | null },
};

describe("Message API integration tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(permissionRepository.checkStaffPermission).mockResolvedValue(true);
    vi.mocked(notificationService.dispatchNotification).mockResolvedValue(null);
  });

  it("GET /api/v1/messages lists conversations for Admin", async () => {
    vi.mocked(messageRepository.listConversations).mockResolvedValue({
      bookings: [
        {
          ...baseBooking,
          messages: [baseMessage],
          _count: { messages: 1 },
        } as any,
      ],
      total: 1,
      page: 1,
      limit: 20,
    });

    const res = await request(app)
      .get("/api/v1/messages")
      .set("x-test-role", "admin")
      .set("x-test-user-id", "admin-1");

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.conversations).toHaveLength(1);
    expect(res.body.data.conversations[0].bookingNumber).toBe("QBT-2026-0100");
    expect(res.body.data.conversations[0].unreadCount).toBe(1);
  });

  it("GET /api/v1/messages/unread-count returns unread counts", async () => {
    vi.mocked(messageRepository.countUnreadMessagesForCustomer).mockResolvedValue({
      unreadMessages: 3,
      unreadConversations: 1,
    });

    const res = await request(app)
      .get("/api/v1/messages/unread-count")
      .set("x-test-role", "customer")
      .set("x-test-user-id", "cust-1");

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ unreadMessages: 3, unreadConversations: 1 });
  });

  it("POST /api/v1/bookings/:bookingId/messages validates length and sanitizes XSS", async () => {
    vi.mocked(messageRepository.findBookingForMessaging).mockResolvedValue(baseBooking as any);
    vi.mocked(messageRepository.createBookingMessage).mockImplementation(async (data) => ({
      id: "msg-new",
      bookingId: data.bookingId,
      senderRole: data.senderRole,
      senderName: data.senderName,
      body: data.body,
      readByAdminAt: data.readByAdminAt,
      readByCustomerAt: data.readByCustomerAt,
      createdAt: new Date(),
      senderUser: { avatarUrl: null },
    }));
    vi.mocked(messageRepository.findActiveAdminAndStaffRecipientIds).mockResolvedValue(["admin-1"]);

    // Exceeds 2,000 chars -> 400
    const tooLongRes = await request(app)
      .post(`/api/v1/bookings/${BOOKING_ID}/messages`)
      .set("x-test-role", "customer")
      .set("x-test-user-id", "cust-1")
      .send({ body: "x".repeat(2001) });
    expect(tooLongRes.status).toBe(400);

    // XSS stripped -> 201
    const cleanRes = await request(app)
      .post(`/api/v1/bookings/${BOOKING_ID}/messages`)
      .set("x-test-role", "customer")
      .set("x-test-user-id", "cust-1")
      .send({ body: "Hi <script>alert(1)</script>there" });
    expect(cleanRes.status).toBe(201);
    expect(cleanRes.body.data.body).toBe("Hi there");
    expect(cleanRes.body.data).not.toHaveProperty("readByAdminAt");
    expect(cleanRes.body.data).not.toHaveProperty("readByCustomerAt");
  });

  it("POST /api/v1/bookings/:bookingId/messages/read marks messages read", async () => {
    vi.mocked(messageRepository.findBookingForMessaging).mockResolvedValue(baseBooking as any);
    vi.mocked(messageRepository.markMessagesReadByAdmin).mockResolvedValue(2);

    const res = await request(app)
      .post(`/api/v1/bookings/${BOOKING_ID}/messages/read`)
      .set("x-test-role", "staff")
      .set("x-test-user-id", "staff-1");

    expect(res.status).toBe(200);
    expect(res.body.data.updatedCount).toBe(2);
  });

  it("PATCH /api/v1/messages/:bookingId/close and reopen are Admin-only", async () => {
    vi.mocked(messageRepository.findBookingForMessaging).mockResolvedValue(baseBooking as any);
    vi.mocked(messageRepository.closeBookingConversation).mockResolvedValue({
      ...baseBooking,
      conversationClosedAt: new Date(),
      conversationClosedById: "admin-1",
    } as any);
    vi.mocked(messageRepository.reopenBookingConversation).mockResolvedValue({
      ...baseBooking,
      conversationClosedAt: null,
      conversationClosedById: null,
    } as any);

    const staffClose = await request(app)
      .patch(`/api/v1/messages/${BOOKING_ID}/close`)
      .set("x-test-role", "staff")
      .set("x-test-user-id", "staff-1");
    expect(staffClose.status).toBe(403);

    const adminClose = await request(app)
      .patch(`/api/v1/messages/${BOOKING_ID}/close`)
      .set("x-test-role", "admin")
      .set("x-test-user-id", "admin-1");
    expect(adminClose.status).toBe(200);
    expect(adminClose.body.data.isClosed).toBe(true);

    const adminReopen = await request(app)
      .patch(`/api/v1/messages/${BOOKING_ID}/reopen`)
      .set("x-test-role", "admin")
      .set("x-test-user-id", "admin-1");
    expect(adminReopen.status).toBe(200);
    expect(adminReopen.body.data.isClosed).toBe(false);
  });

  it("Guest endpoints authorize via GuestBookingToken and set no-store headers", async () => {
    const guestBooking = {
      ...baseBooking,
      isGuest: true,
      guestSnapshot: { guestName: "Grace Guest" },
    };
    vi.mocked(messageRepository.findGuestTokenForMessaging).mockResolvedValue({
      id: "tok-1",
      bookingId: BOOKING_ID,
      expiresAt: new Date(Date.now() + 3600_000),
      revokedAt: null,
      booking: guestBooking,
    } as any);
    vi.mocked(messageRepository.listMessagesByBookingId).mockResolvedValue({
      messages: [baseMessage],
      total: 1,
    });
    vi.mocked(messageRepository.markMessagesReadByCustomer).mockResolvedValue(1);

    const getRes = await request(app).get(
      `/api/v1/bookings/guest/${VALID_GUEST_TOKEN}/messages`,
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers["cache-control"]).toContain("no-store");
    expect(getRes.body.data.booking.customerName).toBe("Grace Guest");

    const readRes = await request(app).post(
      `/api/v1/bookings/guest/${VALID_GUEST_TOKEN}/messages/read`,
    );
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.updatedCount).toBe(1);
  });
});
