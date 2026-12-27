import type { Request, Response, NextFunction } from "express";
import sendResponse from "../../shared/utils/response.js";
import * as messageService from "./messageService.js";

const setNoStoreHeaders = (res: Response): void => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
};

export const listConversations = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const query = (res.locals.query ?? req.query) as Record<string, unknown>;
    const result = await messageService.listConversations(req.user!, {
      page: query.page ? Number(query.page) : undefined,
      limit: query.limit ? Number(query.limit) : undefined,
      search: typeof query.search === "string" ? query.search : undefined,
      status: query.status as "OPEN" | "CLOSED" | "ALL" | undefined,
      unreadOnly:
        query.unreadOnly === true || query.unreadOnly === "true"
          ? true
          : undefined,
    });
    sendResponse(res, 200, true, "Conversations retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const getUnreadCount = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const result = await messageService.getUnreadCount(req.user!);
    sendResponse(res, 200, true, "Unread message count retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const getBookingMessages = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const query = (res.locals.query ?? req.query) as Record<string, unknown>;
    const result = await messageService.getBookingMessages(
      req.params.bookingId as string,
      req.user!,
      {
        page: query.page ? Number(query.page) : undefined,
        limit: query.limit ? Number(query.limit) : undefined,
      },
    );
    sendResponse(res, 200, true, "Booking messages retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const sendBookingMessage = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const result = await messageService.sendBookingMessage(
      req.params.bookingId as string,
      req.user!,
      req.body?.body,
    );
    sendResponse(res, 201, true, "Message sent successfully", result);
  } catch (error) {
    next(error);
  }
};

export const markBookingMessagesRead = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const result = await messageService.markBookingMessagesRead(
      req.params.bookingId as string,
      req.user!,
    );
    sendResponse(res, 200, true, "Messages marked as read", result);
  } catch (error) {
    next(error);
  }
};

export const getGuestBookingMessages = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    setNoStoreHeaders(res);
    const query = (res.locals.query ?? req.query) as Record<string, unknown>;
    const result = await messageService.getGuestBookingMessages(
      req.params.token as string,
      {
        page: query.page ? Number(query.page) : undefined,
        limit: query.limit ? Number(query.limit) : undefined,
      },
    );
    sendResponse(res, 200, true, "Guest booking messages retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const sendGuestBookingMessage = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    setNoStoreHeaders(res);
    const result = await messageService.sendGuestBookingMessage(
      req.params.token as string,
      req.body?.body,
    );
    sendResponse(res, 201, true, "Message sent successfully", result);
  } catch (error) {
    next(error);
  }
};

export const markGuestBookingMessagesRead = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    setNoStoreHeaders(res);
    const result = await messageService.markGuestBookingMessagesRead(
      req.params.token as string,
    );
    sendResponse(res, 200, true, "Messages marked as read", result);
  } catch (error) {
    next(error);
  }
};

export const closeConversation = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const result = await messageService.closeConversation(
      req.params.bookingId as string,
      req.user!,
    );
    sendResponse(res, 200, true, "Conversation closed successfully", result);
  } catch (error) {
    next(error);
  }
};

export const reopenConversation = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const result = await messageService.reopenConversation(
      req.params.bookingId as string,
      req.user!,
    );
    sendResponse(res, 200, true, "Conversation reopened successfully", result);
  } catch (error) {
    next(error);
  }
};
