import type { Request, Response, NextFunction } from "express";
import sendResponse from "../../shared/utils/response.js";
import * as accountingService from "./accountingService.js";

export const getSummary = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await accountingService.getAccountingSummary(req.query as Record<string, unknown>);
    sendResponse(res, 200, true, "Accounting summary retrieved successfully", data);
  } catch (error) {
    next(error);
  }
};

export const getDaily = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await accountingService.getDailyAccountingReport(req.query as Record<string, unknown>);
    sendResponse(res, 200, true, "Daily accounting report retrieved successfully", data);
  } catch (error) {
    next(error);
  }
};

export const getOperatorPayables = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await accountingService.getOperatorPayablesReport(req.query as Record<string, unknown>);
    sendResponse(res, 200, true, "Operator payables retrieved successfully", data);
  } catch (error) {
    next(error);
  }
};

export const getReconciliation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await accountingService.getAccountingReconciliation(req.query as Record<string, unknown>);
    sendResponse(res, 200, true, "Accounting reconciliation retrieved successfully", data);
  } catch (error) {
    next(error);
  }
};
