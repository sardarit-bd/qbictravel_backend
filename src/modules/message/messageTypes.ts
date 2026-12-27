import type { UserRole } from "../../types/common.js";

export type MessageSenderRoleValue = "ADMIN" | "STAFF" | "CUSTOMER" | "GUEST";

export interface MessageActor {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface ListConversationsQuery {
  page?: number;
  limit?: number;
  search?: string;
  status?: "OPEN" | "CLOSED" | "ALL";
  unreadOnly?: boolean;
}

export interface ListMessagesQuery {
  page?: number;
  limit?: number;
}

export interface SendMessageInput {
  body: string;
}

export interface SanitizedBookingMessage {
  id: string;
  bookingId: string;
  senderRole: MessageSenderRoleValue;
  senderName: string;
  senderAvatarUrl: string | null;
  body: string;
  isReadByAdmin: boolean;
  isReadByCustomer: boolean;
  isRead: boolean;
  createdAt: Date;
}

export interface SanitizedConversationSummary {
  bookingId: string;
  bookingNumber: string | null;
  serviceName: string;
  bookingStatus: string;
  customerName: string;
  customerAvatarUrl: string | null;
  isGuest: boolean;
  isClosed: boolean;
  unreadCount: number;
  lastMessage: {
    id: string;
    senderRole: MessageSenderRoleValue;
    senderName: string;
    body: string;
    createdAt: Date;
  } | null;
}

export interface SanitizedConversationDetail {
  booking: {
    id: string;
    bookingNumber: string | null;
    serviceName: string;
    status: string;
    customerName: string;
    customerAvatarUrl: string | null;
    isGuest: boolean;
    isClosed: boolean;
  };
  messages: SanitizedBookingMessage[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
