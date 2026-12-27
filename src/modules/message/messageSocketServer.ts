import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer, type Socket } from "socket.io";
import jwt from "jsonwebtoken";
import env from "../../config/env.js";
import logger from "../../shared/logger/logger.js";
import {
  findAuthUserById,
  isSessionActive,
  isTokenRevoked,
} from "../auth/authRepository.js";
import type { TokenPayload } from "../auth/authTypes.js";
import { hashToken } from "../payment/tokenUtils.js";
import { checkStaffPermission } from "../permission/permissionRepository.js";
import * as messageRepository from "./messageRepository.js";
import type { SanitizedBookingMessage } from "./messageTypes.js";
import type {
  ClientToServerEvents,
  JoinConversationAck,
  JoinConversationPayload,
  ServerToClientEvents,
  SocketAuthData,
} from "./messageSocketTypes.js";

export type TypedSocketServer = SocketIOServer<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketAuthData
>;

export type TypedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketAuthData
>;

const SUPPORT_ROOM = "role:support";
const bookingRoom = (bookingId: string) => `booking:${bookingId}`;
const userRoom = (userId: string) => `user:${userId}`;

let ioInstance: TypedSocketServer | null = null;

export const getMessageSocketServer = (): TypedSocketServer | null => ioInstance;

const getAllowedOrigins = (): string[] => {
  const origins = [
    "http://localhost:3000",
    "http://192.168.0.105:3000",
    "https://phukettours.com",
    "https://www.phukettours.com",
    "http://72.61.112.137",
    "https://72.61.112.137",
    "https://app.whed.sardarit.cloud",
  ];
  if (process.env.FRONTEND_URL) {
    for (const url of process.env.FRONTEND_URL.split(",").map((u) => u.trim()).filter(Boolean)) {
      if (!origins.includes(url)) origins.push(url);
    }
  }
  return origins;
};

const parseCookieToken = (cookieHeader?: string): string | null => {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === "token" && rest.length > 0) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
};

const extractJwtFromHandshake = (socket: TypedSocket): string | null => {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === "string" && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, "").trim();
  }
  const authHeader = socket.handshake.headers?.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim() || null;
  }
  return parseCookieToken(socket.handshake.headers?.cookie);
};

const verifyJwtPayload = (token: string): TokenPayload | null => {
  try {
    const decoded = jwt.verify(token, env.jwtSecret) as TokenPayload;
    if (
      typeof decoded.id !== "string" ||
      typeof decoded.jti !== "string" ||
      typeof decoded.exp !== "number" ||
      typeof decoded.tv !== "number"
    ) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
};

/**
 * Authenticates a Socket.IO connection using either:
 * 1. Existing JWT auth (Customer, Admin, Staff, Affiliate)
 * 2. Existing GuestBookingToken (SHA-256 hash, non-revoked, non-expired)
 */
export const authenticateSocketHandshake = async (
  socket: TypedSocket,
): Promise<SocketAuthData> => {
  const guestToken = socket.handshake.auth?.guestToken;
  if (typeof guestToken === "string" && guestToken.trim().length > 0) {
    const tokenHash = hashToken(guestToken.trim());
    const tokenRecord = await messageRepository.findGuestTokenForMessaging(tokenHash);
    if (!tokenRecord || !tokenRecord.booking) {
      throw new Error("Invalid guest booking token");
    }
    if (tokenRecord.revokedAt) {
      throw new Error("Guest booking token has been revoked");
    }
    if (new Date() > new Date(tokenRecord.expiresAt)) {
      throw new Error("Guest booking token has expired");
    }
    return {
      mode: "guest",
      bookingId: tokenRecord.booking.id,
    };
  }

  const jwtToken = extractJwtFromHandshake(socket);
  if (!jwtToken) {
    throw new Error("Unauthorized: authentication required");
  }

  const payload = verifyJwtPayload(jwtToken);
  if (!payload) {
    throw new Error("Unauthorized: invalid or expired token");
  }

  if (await isTokenRevoked(payload.jti)) {
    throw new Error("Unauthorized: token revoked");
  }

  if (payload.sid) {
    const active = await isSessionActive(payload.sid);
    if (!active) {
      throw new Error("Unauthorized: session expired");
    }
  }

  const user = await findAuthUserById(payload.id);
  if (!user || user.tokenVersion !== payload.tv || user.status !== "active") {
    throw new Error("Unauthorized: account unavailable");
  }

  if (user.role === "agent") {
    throw new Error("Forbidden: role cannot access messaging");
  }

  let hasSupportAccess = false;
  if (user.role === "admin") {
    hasSupportAccess = true;
  } else if (user.role === "staff") {
    hasSupportAccess = await checkStaffPermission(user.id, "bookings.view");
  }

  return {
    mode: "user",
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    },
    hasSupportAccess,
  };
};

/**
 * Authorizes whether a connected socket can join `booking:<bookingId>`.
 */
export const authorizeBookingRoomJoin = async (
  authData: SocketAuthData,
  bookingId: string,
): Promise<{ ok: boolean; error?: string }> => {
  if (!bookingId || typeof bookingId !== "string") {
    return { ok: false, error: "Invalid booking ID" };
  }

  if (authData.mode === "guest") {
    if (authData.bookingId !== bookingId) {
      return { ok: false, error: "Forbidden: guest token is scoped to another booking" };
    }
    return { ok: true };
  }

  const booking = await messageRepository.findBookingForMessaging(bookingId);
  if (!booking) {
    return { ok: false, error: "Booking not found" };
  }

  const { user } = authData;
  if (user.role === "admin") {
    return { ok: true };
  }
  if (user.role === "staff") {
    const allowed = await checkStaffPermission(user.id, "bookings.view");
    return allowed ? { ok: true } : { ok: false, error: "Forbidden: insufficient permissions" };
  }
  if (user.role === "customer" || user.role === "affiliate") {
    return booking.customerId === user.id
      ? { ok: true }
      : { ok: false, error: "Forbidden: you can only join your own booking" };
  }

  return { ok: false, error: "Forbidden" };
};

/**
 * Initializes the Socket.IO server attached to the existing HTTP server.
 *
 * Single-server deployment uses the default in-memory Socket.IO adapter.
 * For horizontal multi-instance scaling in the future, attach `@socket.io/redis-adapter`
 * here without changing any event contracts or room authorization logic.
 */
export const initMessageSocketServer = (httpServer: HttpServer): TypedSocketServer => {
  const io: TypedSocketServer = new SocketIOServer(httpServer, {
    cors: {
      origin: getAllowedOrigins(),
      credentials: true,
    },
    path: "/socket.io",
  });

  io.use(async (socket, next) => {
    try {
      const authData = await authenticateSocketHandshake(socket);
      socket.data = authData;
      next();
    } catch (err) {
      next(err instanceof Error ? err : new Error("Unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    const authData = socket.data;

    if (authData.mode === "guest") {
      void socket.join(bookingRoom(authData.bookingId));
    } else {
      void socket.join(userRoom(authData.user.id));
      if (authData.hasSupportAccess) {
        void socket.join(SUPPORT_ROOM);
      }
    }

    socket.on(
      "conversation:join",
      async (payload: JoinConversationPayload, ack?: (res: JoinConversationAck) => void) => {
        try {
          const result = await authorizeBookingRoomJoin(socket.data, payload?.bookingId);
          if (!result.ok) {
            ack?.({ ok: false, error: result.error });
            return;
          }
          await socket.join(bookingRoom(payload.bookingId));
          ack?.({ ok: true });
        } catch (err) {
          logger.error({ err }, "Failed to join booking conversation room");
          ack?.({ ok: false, error: "Unable to join conversation" });
        }
      },
    );

    socket.on("conversation:leave", (payload: JoinConversationPayload) => {
      if (payload?.bookingId && typeof payload.bookingId === "string") {
        void socket.leave(bookingRoom(payload.bookingId));
      }
    });
  });

  ioInstance = io;
  return io;
};

export const closeMessageSocketServer = async (): Promise<void> => {
  if (ioInstance) {
    await ioInstance.close();
    ioInstance = null;
  }
};

/* -------------------------------------------------------------------------- */
/* Post-Persistence Emitters (called ONLY after Prisma writes succeed)        */
/* -------------------------------------------------------------------------- */

const getTargetRooms = (bookingId: string, customerId: string, isGuest: boolean): string[] => {
  const rooms = [bookingRoom(bookingId), SUPPORT_ROOM];
  if (!isGuest && customerId) {
    rooms.push(userRoom(customerId));
  }
  return rooms;
};

export const emitMessageNew = (
  bookingId: string,
  message: SanitizedBookingMessage,
  customerId: string,
  isGuest: boolean,
): void => {
  if (!ioInstance) return;
  ioInstance.to(getTargetRooms(bookingId, customerId, isGuest)).emit("message:new", {
    bookingId,
    message,
  });
};

export const emitMessageRead = (
  bookingId: string,
  readerSide: "ADMIN" | "CUSTOMER",
  updatedCount: number,
  customerId: string,
  isGuest: boolean,
): void => {
  if (!ioInstance) return;
  ioInstance.to(getTargetRooms(bookingId, customerId, isGuest)).emit("message:read", {
    bookingId,
    readerSide,
    updatedCount,
  });
};

export const emitUnreadCountUpdate = async (
  bookingId: string,
  customerId: string,
  isGuest: boolean,
): Promise<void> => {
  if (!ioInstance) return;
  try {
    const adminCounts = await messageRepository.countUnreadMessagesForAdmin();
    ioInstance.to(SUPPORT_ROOM).emit("message:unread-count", {
      bookingId,
      ...adminCounts,
    });

    if (!isGuest && customerId) {
      const customerCounts = await messageRepository.countUnreadMessagesForCustomer(customerId);
      ioInstance.to(userRoom(customerId)).emit("message:unread-count", {
        bookingId,
        ...customerCounts,
      });
    }
  } catch (err) {
    logger.error({ err, bookingId }, "Failed to emit real-time unread count update");
  }
};

export const emitConversationClosed = (
  bookingId: string,
  bookingNumber: string | null,
  customerId: string,
  isGuest: boolean,
): void => {
  if (!ioInstance) return;
  ioInstance.to(getTargetRooms(bookingId, customerId, isGuest)).emit("conversation:closed", {
    bookingId,
    bookingNumber,
    isClosed: true,
  });
};

export const emitConversationReopened = (
  bookingId: string,
  bookingNumber: string | null,
  customerId: string,
  isGuest: boolean,
): void => {
  if (!ioInstance) return;
  ioInstance.to(getTargetRooms(bookingId, customerId, isGuest)).emit("conversation:reopened", {
    bookingId,
    bookingNumber,
    isClosed: false,
  });
};
