import type { MessageActor, SanitizedBookingMessage } from "./messageTypes.js";

export interface MessageNewEventPayload {
  bookingId: string;
  message: SanitizedBookingMessage;
}

export interface MessageReadEventPayload {
  bookingId: string;
  readerSide: "ADMIN" | "CUSTOMER";
  updatedCount: number;
}

export interface MessageUnreadCountEventPayload {
  bookingId: string;
  unreadMessages: number;
  unreadConversations: number;
}

export interface ConversationStatusEventPayload {
  bookingId: string;
  bookingNumber: string | null;
  isClosed: boolean;
}

export interface JoinConversationPayload {
  bookingId: string;
}

export interface JoinConversationAck {
  ok: boolean;
  error?: string;
}

export interface ServerToClientEvents {
  "message:new": (payload: MessageNewEventPayload) => void;
  "message:read": (payload: MessageReadEventPayload) => void;
  "message:unread-count": (payload: MessageUnreadCountEventPayload) => void;
  "conversation:closed": (payload: ConversationStatusEventPayload) => void;
  "conversation:reopened": (payload: ConversationStatusEventPayload) => void;
}

export interface ClientToServerEvents {
  "conversation:join": (
    payload: JoinConversationPayload,
    ack?: (response: JoinConversationAck) => void,
  ) => void;
  "conversation:leave": (payload: JoinConversationPayload) => void;
}

export type SocketAuthData =
  | {
      mode: "user";
      user: MessageActor;
      hasSupportAccess: boolean;
    }
  | {
      mode: "guest";
      bookingId: string;
    };
