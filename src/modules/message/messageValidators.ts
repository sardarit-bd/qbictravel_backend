import * as yup from "yup";

export const messageBookingIdParamSchema = yup.object({
  bookingId: yup.string().uuid("Invalid booking ID format").required("Booking ID is required"),
});

export const guestMessageTokenParamSchema = yup.object({
  token: yup
    .string()
    .trim()
    .min(16, "Invalid booking access token")
    .max(256, "Invalid booking access token")
    .required("Booking access token is required"),
});

export const sendMessageBodySchema = yup.object({
  body: yup
    .string()
    .typeError("Message body must be a plain text string")
    .required("Message body is required")
    .test(
      "non-empty-trimmed",
      "Message body cannot be empty",
      (value) => typeof value === "string" && value.trim().length > 0,
    )
    .max(2000, "Message body cannot exceed 2000 characters"),
});

export const listConversationsQuerySchema = yup.object({
  page: yup.number().integer().min(1).optional(),
  limit: yup.number().integer().min(1).max(100).optional(),
  search: yup.string().trim().max(120).optional(),
  status: yup.string().oneOf(["OPEN", "CLOSED", "ALL"]).optional(),
  unreadOnly: yup.boolean().optional(),
});

export const listMessagesQuerySchema = yup.object({
  page: yup.number().integer().min(1).optional(),
  limit: yup.number().integer().min(1).max(100).optional(),
});
