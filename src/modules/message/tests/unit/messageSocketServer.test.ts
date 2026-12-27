import { beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import env from "../../../../config/env.js";
import * as authRepository from "../../../auth/authRepository.js";
import * as permissionRepository from "../../../permission/permissionRepository.js";
import * as messageRepository from "../../messageRepository.js";
import {
  authenticateSocketHandshake,
  authorizeBookingRoomJoin,
} from "../../messageSocketServer.js";

vi.mock("../../../auth/authRepository.js");
vi.mock("../../../permission/permissionRepository.js");
vi.mock("../../messageRepository.js");

const BOOKING_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_BOOKING_ID = "22222222-2222-4222-8222-222222222222";

const makeSocket = (auth: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  ({
    handshake: { auth, headers },
  }) as any;

describe("messageSocketServer auth & room authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(authRepository.isTokenRevoked).mockResolvedValue(false);
    vi.mocked(authRepository.isSessionActive).mockResolvedValue(true);
    vi.mocked(permissionRepository.checkStaffPermission).mockResolvedValue(true);
  });

  it("authenticates a valid JWT user and rejects missing or revoked tokens", async () => {
    const token = jwt.sign(
      { id: "user-1", jti: "jti-1", tv: 1, sid: "sid-1" },
      env.jwtSecret,
      { expiresIn: "1h" },
    );

    vi.mocked(authRepository.findAuthUserById).mockResolvedValue({
      id: "user-1",
      name: "Charlie Customer",
      email: "charlie@example.com",
      role: "customer",
      status: "active",
      tokenVersion: 1,
    } as any);

    const auth = await authenticateSocketHandshake(makeSocket({ token }));
    expect(auth).toEqual({
      mode: "user",
      user: {
        id: "user-1",
        name: "Charlie Customer",
        email: "charlie@example.com",
        role: "customer",
      },
      hasSupportAccess: false,
    });

    await expect(authenticateSocketHandshake(makeSocket())).rejects.toThrow(
      "Unauthorized: authentication required",
    );

    vi.mocked(authRepository.isTokenRevoked).mockResolvedValueOnce(true);
    await expect(authenticateSocketHandshake(makeSocket({ token }))).rejects.toThrow(
      "Unauthorized: token revoked",
    );
  });

  it("authenticates valid guest token and rejects invalid, revoked, or expired guest tokens", async () => {
    vi.mocked(messageRepository.findGuestTokenForMessaging).mockResolvedValueOnce({
      id: "tok-1",
      bookingId: BOOKING_ID,
      expiresAt: new Date(Date.now() + 3600_000),
      revokedAt: null,
      booking: { id: BOOKING_ID },
    } as any);

    const guestAuth = await authenticateSocketHandshake(
      makeSocket({ guestToken: "a".repeat(64) }),
    );
    expect(guestAuth).toEqual({ mode: "guest", bookingId: BOOKING_ID });

    vi.mocked(messageRepository.findGuestTokenForMessaging).mockResolvedValueOnce(null);
    await expect(
      authenticateSocketHandshake(makeSocket({ guestToken: "invalid" })),
    ).rejects.toThrow("Invalid guest booking token");

    vi.mocked(messageRepository.findGuestTokenForMessaging).mockResolvedValueOnce({
      id: "tok-2",
      bookingId: BOOKING_ID,
      expiresAt: new Date(Date.now() + 3600_000),
      revokedAt: new Date(),
      booking: { id: BOOKING_ID },
    } as any);
    await expect(
      authenticateSocketHandshake(makeSocket({ guestToken: "revoked" })),
    ).rejects.toThrow("Guest booking token has been revoked");

    vi.mocked(messageRepository.findGuestTokenForMessaging).mockResolvedValueOnce({
      id: "tok-3",
      bookingId: BOOKING_ID,
      expiresAt: new Date(Date.now() - 1000),
      revokedAt: null,
      booking: { id: BOOKING_ID },
    } as any);
    await expect(
      authenticateSocketHandshake(makeSocket({ guestToken: "expired" })),
    ).rejects.toThrow("Guest booking token has expired");
  });

  it("enforces booking room access for Admin, Staff (RBAC), Customer ownership, and Guest scope", async () => {
    vi.mocked(messageRepository.findBookingForMessaging).mockResolvedValue({
      id: BOOKING_ID,
      customerId: "cust-1",
    } as any);

    // Admin allowed
    const adminRes = await authorizeBookingRoomJoin(
      {
        mode: "user",
        user: { id: "admin-1", name: "Admin", email: "a@b.com", role: "admin" },
        hasSupportAccess: true,
      },
      BOOKING_ID,
    );
    expect(adminRes.ok).toBe(true);

    // Staff with bookings.view allowed; without denied
    vi.mocked(permissionRepository.checkStaffPermission).mockResolvedValueOnce(true);
    const staffAllowed = await authorizeBookingRoomJoin(
      {
        mode: "user",
        user: { id: "staff-1", name: "Staff", email: "s@b.com", role: "staff" },
        hasSupportAccess: true,
      },
      BOOKING_ID,
    );
    expect(staffAllowed.ok).toBe(true);

    vi.mocked(permissionRepository.checkStaffPermission).mockResolvedValueOnce(false);
    const staffDenied = await authorizeBookingRoomJoin(
      {
        mode: "user",
        user: { id: "staff-2", name: "Staff", email: "s2@b.com", role: "staff" },
        hasSupportAccess: false,
      },
      BOOKING_ID,
    );
    expect(staffDenied.ok).toBe(false);

    // Customer own booking allowed; cross-booking denied
    const custOwn = await authorizeBookingRoomJoin(
      {
        mode: "user",
        user: { id: "cust-1", name: "C1", email: "c1@b.com", role: "customer" },
        hasSupportAccess: false,
      },
      BOOKING_ID,
    );
    expect(custOwn.ok).toBe(true);

    const custOther = await authorizeBookingRoomJoin(
      {
        mode: "user",
        user: { id: "cust-2", name: "C2", email: "c2@b.com", role: "customer" },
        hasSupportAccess: false,
      },
      BOOKING_ID,
    );
    expect(custOther.ok).toBe(false);

    // Guest own booking allowed; cross-booking denied
    expect(
      (await authorizeBookingRoomJoin({ mode: "guest", bookingId: BOOKING_ID }, BOOKING_ID)).ok,
    ).toBe(true);
    expect(
      (
        await authorizeBookingRoomJoin(
          { mode: "guest", bookingId: BOOKING_ID },
          OTHER_BOOKING_ID,
        )
      ).ok,
    ).toBe(false);
  });
});
