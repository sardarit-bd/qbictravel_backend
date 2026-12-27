import { prisma } from "../../lib/prisma.js";
import type { MessageSenderRoleValue, ListConversationsQuery } from "./messageTypes.js";

const SAFE_BOOKING_SELECT = {
  id: true,
  bookingNumber: true,
  customerId: true,
  status: true,
  isGuest: true,
  assignedStaffId: true,
  conversationClosedAt: true,
  conversationClosedById: true,
  service: {
    select: {
      name: true,
    },
  },
  customer: {
    select: {
      id: true,
      name: true,
      avatarUrl: true,
    },
  },
  guestSnapshot: {
    select: {
      guestName: true,
    },
  },
} as const;

const SAFE_MESSAGE_SELECT = {
  id: true,
  bookingId: true,
  senderRole: true,
  senderName: true,
  body: true,
  readByAdminAt: true,
  readByCustomerAt: true,
  createdAt: true,
  senderUser: {
    select: {
      avatarUrl: true,
    },
  },
} as const;

export const findBookingForMessaging = async (bookingId: string) => {
  return prisma.booking.findUnique({
    where: { id: bookingId },
    select: SAFE_BOOKING_SELECT,
  });
};

export const findGuestTokenForMessaging = async (tokenHash: string) => {
  return prisma.guestBookingToken.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      bookingId: true,
      expiresAt: true,
      revokedAt: true,
      booking: {
        select: SAFE_BOOKING_SELECT,
      },
    },
  });
};

export const createBookingMessage = async (data: {
  bookingId: string;
  senderRole: MessageSenderRoleValue;
  senderUserId: string | null;
  senderName: string;
  body: string;
  readByAdminAt: Date | null;
  readByCustomerAt: Date | null;
}) => {
  return prisma.bookingMessage.create({
    data,
    select: SAFE_MESSAGE_SELECT,
  });
};

export const listMessagesByBookingId = async (
  bookingId: string,
  page: number,
  limit: number,
) => {
  const skip = (page - 1) * limit;
  const [messages, total] = await Promise.all([
    prisma.bookingMessage.findMany({
      where: { bookingId },
      select: SAFE_MESSAGE_SELECT,
      orderBy: { createdAt: "asc" },
      skip,
      take: limit,
    }),
    prisma.bookingMessage.count({ where: { bookingId } }),
  ]);

  return { messages, total };
};

export const markMessagesReadByAdmin = async (bookingId: string, readAt: Date) => {
  const result = await prisma.bookingMessage.updateMany({
    where: {
      bookingId,
      senderRole: { in: ["CUSTOMER", "GUEST"] },
      readByAdminAt: null,
    },
    data: { readByAdminAt: readAt },
  });
  return result.count;
};

export const markMessagesReadByCustomer = async (bookingId: string, readAt: Date) => {
  const result = await prisma.bookingMessage.updateMany({
    where: {
      bookingId,
      senderRole: { in: ["ADMIN", "STAFF"] },
      readByCustomerAt: null,
    },
    data: { readByCustomerAt: readAt },
  });
  return result.count;
};

export const countUnreadMessagesForAdmin = async () => {
  const [unreadMessages, unreadBookingGroups] = await Promise.all([
    prisma.bookingMessage.count({
      where: {
        senderRole: { in: ["CUSTOMER", "GUEST"] },
        readByAdminAt: null,
      },
    }),
    prisma.bookingMessage.groupBy({
      by: ["bookingId"],
      where: {
        senderRole: { in: ["CUSTOMER", "GUEST"] },
        readByAdminAt: null,
      },
    }),
  ]);

  return {
    unreadMessages,
    unreadConversations: unreadBookingGroups.length,
  };
};

export const countUnreadMessagesForCustomer = async (customerId: string) => {
  const [unreadMessages, unreadBookingGroups] = await Promise.all([
    prisma.bookingMessage.count({
      where: {
        booking: { customerId },
        senderRole: { in: ["ADMIN", "STAFF"] },
        readByCustomerAt: null,
      },
    }),
    prisma.bookingMessage.groupBy({
      by: ["bookingId"],
      where: {
        booking: { customerId },
        senderRole: { in: ["ADMIN", "STAFF"] },
        readByCustomerAt: null,
      },
    }),
  ]);

  return {
    unreadMessages,
    unreadConversations: unreadBookingGroups.length,
  };
};

export const listConversations = async (params: {
  isAdminOrStaff: boolean;
  customerId?: string;
  query: ListConversationsQuery;
}) => {
  const page = Math.max(1, params.query.page ?? 1);
  const limit = Math.min(100, Math.max(1, params.query.limit ?? 20));
  const skip = (page - 1) * limit;

  const where: Record<string, unknown> = {
    messages: { some: {} },
  };

  if (!params.isAdminOrStaff && params.customerId) {
    where.customerId = params.customerId;
  }

  if (params.query.status === "OPEN") {
    where.conversationClosedAt = null;
  } else if (params.query.status === "CLOSED") {
    where.conversationClosedAt = { not: null };
  }

  if (params.query.unreadOnly) {
    where.messages = {
      some: params.isAdminOrStaff
        ? { senderRole: { in: ["CUSTOMER", "GUEST"] }, readByAdminAt: null }
        : { senderRole: { in: ["ADMIN", "STAFF"] }, readByCustomerAt: null },
    };
  }

  if (params.query.search && params.query.search.trim().length > 0) {
    const term = params.query.search.trim();
    where.OR = [
      { bookingNumber: { contains: term, mode: "insensitive" } },
      { service: { name: { contains: term, mode: "insensitive" } } },
      { customer: { name: { contains: term, mode: "insensitive" } } },
      { guestSnapshot: { guestName: { contains: term, mode: "insensitive" } } },
    ];
  }

  const [bookings, total] = await Promise.all([
    prisma.booking.findMany({
      where,
      select: {
        ...SAFE_BOOKING_SELECT,
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: SAFE_MESSAGE_SELECT,
        },
        _count: {
          select: {
            messages: {
              where: params.isAdminOrStaff
                ? { senderRole: { in: ["CUSTOMER", "GUEST"] }, readByAdminAt: null }
                : { senderRole: { in: ["ADMIN", "STAFF"] }, readByCustomerAt: null },
            },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.booking.count({ where }),
  ]);

  return { bookings, total, page, limit };
};

export const closeBookingConversation = async (bookingId: string, adminUserId: string) => {
  return prisma.booking.update({
    where: { id: bookingId },
    data: {
      conversationClosedAt: new Date(),
      conversationClosedById: adminUserId,
    },
    select: SAFE_BOOKING_SELECT,
  });
};

export const reopenBookingConversation = async (bookingId: string) => {
  return prisma.booking.update({
    where: { id: bookingId },
    data: {
      conversationClosedAt: null,
      conversationClosedById: null,
    },
    select: SAFE_BOOKING_SELECT,
  });
};

export const findActiveAdminAndStaffRecipientIds = async () => {
  const users = await prisma.user.findMany({
    where: {
      role: { in: ["admin", "staff"] },
      status: "active",
      deletedAt: null,
    },
    select: { id: true },
  });
  return users.map((u) => u.id);
};
