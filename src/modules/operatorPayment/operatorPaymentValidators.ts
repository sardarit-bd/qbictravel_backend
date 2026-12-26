import * as yup from "yup";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const assignOperatorSchema = yup.object({
  operatorId: yup
    .string()
    .nullable()
    .defined()
    .test("uuid-or-null", "operatorId must be a valid UUID or null", (val) =>
      val === null || UUID_REGEX.test(val)
    ),
});

export const createOperatorPaymentSchema = yup.object({
  operatorId: yup
    .string()
    .required("operatorId is required")
    .matches(UUID_REGEX, "operatorId must be a valid UUID"),
  amount: yup
    .number()
    .typeError("amount must be a number")
    .positive("amount must be greater than zero")
    .required("amount is required"),
  currency: yup
    .string()
    .trim()
    .uppercase()
    .length(3, "currency must be a 3-letter ISO code")
    .optional(),
  method: yup
    .string()
    .trim()
    .min(2, "method must be at least 2 characters")
    .max(60, "method must be at most 60 characters")
    .required("method is required"),
  reference: yup.string().trim().max(120).nullable().optional(),
  paymentDate: yup
    .string()
    .required("paymentDate is required")
    .test("valid-date", "paymentDate must be a valid ISO date", (val) => {
      if (!val) return false;
      const d = new Date(val);
      return !Number.isNaN(d.getTime());
    }),
  notes: yup.string().trim().max(1000).nullable().optional(),
  allocations: yup
    .array()
    .of(
      yup.object({
        bookingId: yup
          .string()
          .required("bookingId is required")
          .matches(UUID_REGEX, "bookingId must be a valid UUID"),
        amount: yup
          .number()
          .typeError("allocation amount must be a number")
          .positive("allocation amount must be greater than zero")
          .required("allocation amount is required"),
      })
    )
    .min(1, "At least one booking allocation is required")
    .required("allocations are required"),
});

export const voidOperatorPaymentSchema = yup.object({
  reason: yup
    .string()
    .trim()
    .min(3, "Void reason must be at least 3 characters")
    .max(500, "Void reason must be at most 500 characters")
    .required("Void reason is required"),
});
