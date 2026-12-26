import type { Request, Response, NextFunction } from "express";
import sendResponse from "../../shared/utils/response.js";
import * as service from "./operatorPaymentService.js";

const getActor = (req: Request) => ({
  id: req.user!.id,
  role: req.user!.role,
  email: req.user!.email,
});

export const assignBookingOperator = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await service.assignOperatorToBooking(
      String(req.params.bookingId),
      req.body.operatorId,
      getActor(req)
    );
    sendResponse(res, 200, true, "Booking operator updated successfully", result);
  } catch (error) {
    next(error);
  }
};

export const assignServiceOperator = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await service.assignOperatorToService(
      String(req.params.serviceId),
      req.body.operatorId,
      getActor(req)
    );
    sendResponse(res, 200, true, "Service operator updated successfully", result);
  } catch (error) {
    next(error);
  }
};

export const recordOperatorPayment = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await service.recordOperatorPayment(req.body, getActor(req));
    sendResponse(res, 201, true, "Operator payment recorded successfully", result);
  } catch (error) {
    next(error);
  }
};

export const voidOperatorPayment = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await service.voidOperatorPayment(
      String(req.params.id),
      req.body.reason,
      getActor(req)
    );
    sendResponse(res, 200, true, "Operator payment voided successfully", result);
  } catch (error) {
    next(error);
  }
};

export const listOperatorPayments = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await service.listOperatorPayments(req.query as Record<string, unknown>);
    sendResponse(res, 200, true, "Operator payments retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const getOperatorPaymentById = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await service.getOperatorPaymentById(String(req.params.id));
    sendResponse(res, 200, true, "Operator payment retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const getBookingOperatorPaymentHistory = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await service.getBookingOperatorPaymentHistory(String(req.params.bookingId));
    sendResponse(res, 200, true, "Booking operator payment history retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};
