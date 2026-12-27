import type { BookingTransferSnapshot } from "../../shared/utils/pickupTransferConfig.js";
import {
  BOOKING_TERMS_AND_CONDITIONS,
  MEDICAL_CANCELLATION_POLICY,
  SAFETY_RESTRICTIONS_POLICY,
  getCancellationPolicyItems,
  getSupportContactInfo,
  type EmailSupportContact,
  type PolicyItem,
} from "./bookingConfirmationPolicies.js";

export interface BookingConfirmationGuestBreakdown {
  adults?: number;
  children?: number;
  infants?: number;
  totalGuests?: number;
  summaryText: string;
}

export interface BookingConfirmationPaymentSummary {
  currency: string;
  totalAmount: number;
  amountPaid: number;
  outstandingBalance: number;
  paymentStatus: string;
  paymentStatusLabel: string;
  paymentMethodLabel?: string | null;
  depositRequiredAmount?: number | null;
}

export interface BookingConfirmationPickupDetails {
  transferTypeLabel: string;
  isNoTransfer: boolean;
  pickupLocation?: string | null;
  hotelName?: string | null;
  hotelAddress?: string | null;
  pickupZoneName?: string | null;
  pickupTime?: string | null;
  estimatedPickupTime?: string | null;
  instructions: string;
  meetingPoint?: {
    name?: string;
    address?: string;
    googleMapsUrl?: string;
    latitude?: number | null;
    longitude?: number | null;
  } | null;
}

export interface BookingConfirmationEmailData {
  bookingReference: string;
  bookingId: string;
  bookingStatus: string;
  bookingStatusLabel: string;
  tourName: string;
  packageName?: string | null;
  timeSlotName?: string | null;
  tourDate?: string | null;
  bookingDate: string;
  guests: BookingConfirmationGuestBreakdown;
  customer: {
    fullName: string;
    email: string;
    phone?: string | null;
  };
  pickup: BookingConfirmationPickupDetails;
  payment: BookingConfirmationPaymentSummary;
  specialRequests?: string | null;
  paymentInstructionsHtml?: string | null;
  guestAccessUrl?: string | null;
  termsAndConditions: readonly PolicyItem[];
  cancellationPolicy: readonly PolicyItem[];
  medicalCancellationPolicy: readonly PolicyItem[];
  safetyRestrictions: readonly PolicyItem[];
  support: EmailSupportContact;
}

export interface RenderedBookingConfirmationEmail {
  subject: string;
  html: string;
  text: string;
}

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const formatDate = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return typeof value === "string" ? value.trim() || null : null;
  }
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
};

const formatCurrency = (amount: number, currency: string): string => {
  const safeCurrency = (currency || "THB").toUpperCase();
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  return `${safeCurrency} ${safeAmount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

const formatBookingStatusLabel = (status: string): string => {
  switch (status) {
    case "CONFIRMED":
      return "Confirmed";
    case "PENDING":
      return "Pending Confirmation";
    case "AWAITING_APPROVAL":
      return "Awaiting Approval";
    case "IN_PROGRESS":
      return "In Progress";
    case "COMPLETED":
      return "Completed";
    case "CANCELLED":
      return "Cancelled";
    default:
      return status.replace(/_/g, " ");
  }
};

const formatPaymentStatusLabel = (status: string): string => {
  switch (status) {
    case "PAID":
      return "Paid in Full";
    case "PARTIALLY_PAID":
      return "Partially Paid";
    case "UNPAID":
      return "Pending Payment";
    default:
      return status.replace(/_/g, " ");
  }
};

const formatPaymentMethodLabel = (method: string | null | undefined): string | null => {
  if (!method) return null;
  switch (method) {
    case "STRIPE":
      return "Credit / Debit Card (Stripe)";
    case "OMISE":
      return "Credit / Debit Card (Omise)";
    case "PAYPAL":
      return "PayPal";
    case "BANK_TRANSFER":
      return "Bank Transfer";
    case "CREDIT_CARD_LINK":
      return "Credit Card Payment Link";
    case "WISE":
      return "Wise";
    case "REVOLUT":
      return "Revolut";
    case "CRYPTO":
      return "Cryptocurrency";
    case "CASH":
      return "Cash";
    case "OTHER":
      return "Other";
    default:
      return method.replace(/_/g, " ");
  }
};

const formatTransferTypeLabel = (mode: string | null | undefined): string => {
  switch (mode) {
    case "PRIVATE_TRANSFER":
      return "Private Hotel Transfer";
    case "NO_TRANSFER":
      return "No Transfer Needed (Own Transportation)";
    case "STANDARD_PICKUP":
      return "Shared Hotel Pickup";
    default:
      return "Hotel Pickup";
  }
};

const parseStructuredNotes = (notes: string | null | undefined) => {
  const result: {
    travelDate: string | null;
    departure: string | null;
    pickup: string | null;
    hotel: string | null;
    adults: number | null;
    children: number | null;
    infants: number | null;
    specialRequests: string | null;
  } = {
    travelDate: null,
    departure: null,
    pickup: null,
    hotel: null,
    adults: null,
    children: null,
    infants: null,
    specialRequests: null,
  };

  if (!notes || !notes.trim()) return result;

  const segments = notes.split("|").map((s) => s.trim()).filter(Boolean);
  const extraNotes: string[] = [];

  for (const seg of segments) {
    const travelMatch = seg.match(/^Travel Date:\s*(.+)$/i);
    if (travelMatch) {
      result.travelDate = travelMatch[1]!.trim();
      continue;
    }
    const depMatch = seg.match(/^Departure:\s*(.+)$/i);
    if (depMatch) {
      result.departure = depMatch[1]!.trim();
      continue;
    }
    const pickupMatch = seg.match(/^Pickup:\s*(.+)$/i);
    if (pickupMatch) {
      result.pickup = pickupMatch[1]!.trim();
      continue;
    }
    const hotelMatch = seg.match(/^Hotel(?:\s*\/\s*Accommodation)?:\s*(.+)$/i);
    if (hotelMatch) {
      result.hotel = hotelMatch[1]!.trim();
      continue;
    }
    const guestsMatch = seg.match(/^Guests:\s*(.+)$/i);
    if (guestsMatch) {
      const guestStr = guestsMatch[1]!;
      const a = guestStr.match(/(\d+)\s+Adult/i);
      const c = guestStr.match(/(\d+)\s+Child/i);
      const i = guestStr.match(/(\d+)\s+Infant/i);
      if (a) result.adults = parseInt(a[1]!, 10);
      if (c) result.children = parseInt(c[1]!, 10);
      if (i) result.infants = parseInt(i[1]!, 10);
      continue;
    }
    extraNotes.push(seg);
  }

  if (extraNotes.length > 0) {
    result.specialRequests = extraNotes.join(" | ");
  }

  return result;
};

const buildGuestBreakdown = (
  parsedNotes: ReturnType<typeof parseStructuredNotes>,
  metadata: Record<string, unknown> | null,
  packageQuantity?: number | null,
): BookingConfirmationGuestBreakdown => {
  let adults = parsedNotes.adults ?? 0;
  let children = parsedNotes.children ?? 0;
  let infants = parsedNotes.infants ?? 0;

  if (adults === 0 && children === 0 && infants === 0 && metadata) {
    const pricingSources = [
      metadata.tourPackagePricing,
      metadata.sireyElephantsPricing,
      metadata.catamaranPricing,
      metadata.aquaThrillPricing,
      metadata.atvPricing,
      metadata.buggyPricing,
      metadata.jetskiPricing,
    ];
    for (const src of pricingSources) {
      if (src && typeof src === "object") {
        const obj = src as Record<string, unknown>;
        const a = Number(obj.adults ?? obj.adultPassengers ?? 0);
        const c = Number(obj.children ?? obj.childPassengers ?? 0);
        const i = Number(obj.infants ?? 0);
        if (a > 0 || c > 0 || i > 0) {
          adults = Number.isFinite(a) ? a : 0;
          children = Number.isFinite(c) ? c : 0;
          infants = Number.isFinite(i) ? i : 0;
          break;
        }
      }
    }
  }

  const parts: string[] = [];
  if (adults > 0) parts.push(`${adults} Adult${adults === 1 ? "" : "s"}`);
  if (children > 0) parts.push(`${children} Child${children === 1 ? "" : "ren"}`);
  if (infants > 0) parts.push(`${infants} Infant${infants === 1 ? "" : "s"}`);

  if (parts.length > 0) {
    const totalGuests = adults + children + infants;
    return {
      adults,
      children,
      infants,
      totalGuests,
      summaryText: `${totalGuests} Guest${totalGuests === 1 ? "" : "s"} (${parts.join(", ")})`,
    };
  }

  const qty = Number(packageQuantity ?? 0);
  if (qty > 0) {
    return {
      totalGuests: qty,
      summaryText: `${qty} ${qty === 1 ? "Guest / Unit" : "Guests / Units"}`,
    };
  }

  return {
    summaryText: "As per booking",
  };
};

/**
 * Extracts customer-safe, backend-verified booking confirmation data from a booking record.
 * Deliberately excludes all internal pricing (netPriceSnapshot, basePrice, proposedPrice,
 * commission, internalNotes, operator costs).
 */
export const extractBookingConfirmationData = (
  booking: any,
  recipient: { name: string; email: string; phone?: string | null },
  options?: {
    paymentInstructionsHtml?: string | null;
    guestAccessUrl?: string | null;
  },
): BookingConfirmationEmailData => {
  const ref =
    (typeof booking.bookingNumber === "string" && booking.bookingNumber.trim()) ||
    String(booking.id || "").slice(0, 8).toUpperCase();
  const metadata =
    booking.metadata && typeof booking.metadata === "object" && !Array.isArray(booking.metadata)
      ? (booking.metadata as Record<string, unknown>)
      : null;

  const parsedNotes = parseStructuredNotes(booking.notes);
  const transferSnapshot = (metadata?.transferSnapshot ?? null) as BookingTransferSnapshot | null;

  // Tour date: prefer availability.date, fallback to parsed Travel Date in notes
  const tourDate =
    formatDate(booking.availability?.date) ||
    (parsedNotes.travelDate ? formatDate(parsedNotes.travelDate) || parsedNotes.travelDate : null);

  const bookingDate = formatDate(booking.createdAt) || formatDate(new Date()) || "";

  // Customer contact details
  const customerName =
    (booking.isGuest ? booking.guestSnapshot?.guestName : booking.customer?.name) ||
    recipient.name;
  const customerEmail =
    (booking.isGuest ? booking.guestSnapshot?.guestEmail : booking.customer?.email) ||
    recipient.email;
  const customerPhone =
    (booking.isGuest ? booking.guestSnapshot?.guestPhone : booking.customer?.phone) ||
    recipient.phone ||
    null;

  // Pickup details
  const isNoTransfer = transferSnapshot?.transferMode === "NO_TRANSFER";
  const pickupZoneName =
    transferSnapshot?.pickupZoneName || booking.pickupZone?.zoneName || booking.pickupZone?.name || null;
  const rawHotel =
    (typeof metadata?.hotelName === "string" && metadata.hotelName.trim()) ||
    parsedNotes.hotel ||
    null;
  const hotelAddress =
    (typeof metadata?.hotelAddress === "string" && metadata.hotelAddress.trim()) || null;
  const pickupLocation = isNoTransfer
    ? null
    : booking.pickupLocation?.trim() || parsedNotes.pickup || null;

  const pickupTime =
    transferSnapshot?.pickupTime ||
    booking.departureTime ||
    booking.timeSlot?.departureTime ||
    booking.timeSlot?.startTime ||
    parsedNotes.departure ||
    null;

  // Never present unconfirmed zone pickup windows as confirmed pickup times
  const zoneMorning = booking.pickupZone?.morningPickupTime?.trim() || null;
  const zoneAfternoon = booking.pickupZone?.afternoonPickupTime?.trim() || null;
  const estimatedPickupTime =
    !isNoTransfer && !pickupTime && (zoneMorning || zoneAfternoon)
      ? [
          zoneMorning ? `Morning: ${zoneMorning}` : null,
          zoneAfternoon ? `Afternoon: ${zoneAfternoon}` : null,
        ]
          .filter(Boolean)
          .join(" / ")
      : null;

  const pickupInstructions = isNoTransfer
    ? "Please arrive at the meeting point at least 15 minutes before the scheduled departure time."
    : "Please be ready in your hotel lobby at least 10–15 minutes before your scheduled pickup time. Exact pickup timing may vary slightly due to Phuket traffic conditions.";

  // Backend-verified payment calculation — never assume fully paid
  const currency = (booking.currency || "THB").toUpperCase();
  const totalAmount = Math.max(0, Number(booking.finalPrice ?? 0));
  const payments: any[] = Array.isArray(booking.payments) ? booking.payments : [];

  const verifiedPaid = payments
    .filter((p) => p && p.status === "VERIFIED")
    .reduce((sum, p) => {
      const paid = Number(p.amount ?? 0);
      const refunded = Array.isArray(p.refunds)
        ? p.refunds
            .filter((r: any) => !r.status || r.status === "SUCCEEDED")
            .reduce((rSum: number, r: any) => rSum + Number(r.amount ?? 0), 0)
        : 0;
      return sum + Math.max(0, paid - refunded);
    }, 0);

  const amountPaid = Math.round(verifiedPaid * 100) / 100;
  const outstandingBalance = Math.max(0, Math.round((totalAmount - amountPaid) * 100) / 100);

  // Determine effective payment status label from backend booking.paymentStatus
  const paymentStatus = String(booking.paymentStatus || "UNPAID");
  const latestPayment =
    payments.find((p) => p && p.status === "VERIFIED") || payments[0] || null;
  const paymentMethodLabel = formatPaymentMethodLabel(latestPayment?.method);

  return {
    bookingReference: ref,
    bookingId: String(booking.id || ""),
    bookingStatus: String(booking.status || "PENDING"),
    bookingStatusLabel: formatBookingStatusLabel(String(booking.status || "PENDING")),
    tourName: booking.service?.name || "Phuket Tour",
    packageName: booking.package?.name || null,
    timeSlotName: booking.timeSlot?.name || null,
    tourDate,
    bookingDate,
    guests: buildGuestBreakdown(parsedNotes, metadata, booking.packageQuantity),
    customer: {
      fullName: customerName,
      email: customerEmail,
      phone: customerPhone,
    },
    pickup: {
      transferTypeLabel: formatTransferTypeLabel(transferSnapshot?.transferMode),
      isNoTransfer,
      pickupLocation,
      hotelName: rawHotel,
      hotelAddress,
      pickupZoneName,
      pickupTime,
      estimatedPickupTime,
      instructions: pickupInstructions,
      meetingPoint: transferSnapshot?.meetingPoint || null,
    },
    payment: {
      currency,
      totalAmount,
      amountPaid,
      outstandingBalance,
      paymentStatus,
      paymentStatusLabel: formatPaymentStatusLabel(paymentStatus),
      paymentMethodLabel,
      depositRequiredAmount: booking.depositRequiredAmount
        ? Number(booking.depositRequiredAmount)
        : null,
    },
    specialRequests: parsedNotes.specialRequests,
    paymentInstructionsHtml: options?.paymentInstructionsHtml || null,
    guestAccessUrl:
      options?.guestAccessUrl ||
      (typeof metadata?.guestAccessUrl === "string" ? metadata.guestAccessUrl : null),
    termsAndConditions: BOOKING_TERMS_AND_CONDITIONS,
    cancellationPolicy: getCancellationPolicyItems(),
    medicalCancellationPolicy: MEDICAL_CANCELLATION_POLICY,
    safetyRestrictions: SAFETY_RESTRICTIONS_POLICY,
    support: getSupportContactInfo(),
  };
};

const renderRowHtml = (label: string, value: string, highlight = false): string => `
  <tr>
    <td style="padding:8px 0;color:#5A6B72;font-size:14px;vertical-align:top;width:42%;border-bottom:1px solid #EEF2F3;">
      ${escapeHtml(label)}
    </td>
    <td style="padding:8px 0 8px 12px;color:${highlight ? "#176779" : "#18282A"};font-size:14px;font-weight:${highlight ? "700" : "600"};text-align:right;vertical-align:top;border-bottom:1px solid #EEF2F3;">
      ${escapeHtml(value)}
    </td>
  </tr>
`;

const getStatusBadgeStyle = (status: string): { bg: string; color: string } => {
  switch (status) {
    case "CONFIRMED":
    case "PAID":
    case "COMPLETED":
      return { bg: "#E6F6F0", color: "#0F6B4A" };
    case "PARTIALLY_PAID":
    case "PENDING":
    case "AWAITING_APPROVAL":
      return { bg: "#FEF5E7", color: "#9A5B00" };
    case "CANCELLED":
    case "UNPAID":
      return { bg: "#FDECEC", color: "#A61D24" };
    default:
      return { bg: "#EEF2F3", color: "#18282A" };
  }
};

export const renderBookingConfirmationEmail = (
  data: BookingConfirmationEmailData,
): RenderedBookingConfirmationEmail => {
  const subject = `Booking Confirmation #${data.bookingReference} — ${data.tourName}`;
  const statusBadge = getStatusBadgeStyle(data.bookingStatus);
  const paymentBadge = getStatusBadgeStyle(data.payment.paymentStatus);

  // Booking summary rows
  const bookingRows: string[] = [
    renderRowHtml("Booking Reference", `#${data.bookingReference}`, true),
    renderRowHtml("Booking Status", data.bookingStatusLabel),
    renderRowHtml("Tour", data.tourName),
  ];
  if (data.packageName) {
    bookingRows.push(renderRowHtml("Package", data.packageName));
  }
  if (data.timeSlotName) {
    bookingRows.push(renderRowHtml("Time Slot", data.timeSlotName));
  }
  if (data.tourDate) {
    bookingRows.push(renderRowHtml("Tour Date", data.tourDate));
  }
  bookingRows.push(renderRowHtml("Booking Date", data.bookingDate));
  bookingRows.push(renderRowHtml("Guests", data.guests.summaryText));
  if (data.specialRequests) {
    bookingRows.push(renderRowHtml("Special Requests", data.specialRequests));
  }

  // Customer rows
  const customerRows: string[] = [
    renderRowHtml("Full Name", data.customer.fullName),
    renderRowHtml("Email Address", data.customer.email),
  ];
  if (data.customer.phone) {
    customerRows.push(renderRowHtml("Contact Number", data.customer.phone));
  }

  // Pickup rows
  const pickupRows: string[] = [
    renderRowHtml("Transfer Type", data.pickup.transferTypeLabel),
  ];
  if (!data.pickup.isNoTransfer) {
    if (data.pickup.hotelName) {
      pickupRows.push(renderRowHtml("Hotel / Accommodation", data.pickup.hotelName));
    }
    if (data.pickup.hotelAddress) {
      pickupRows.push(renderRowHtml("Hotel Address", data.pickup.hotelAddress));
    }
    if (data.pickup.pickupLocation && data.pickup.pickupLocation !== data.pickup.hotelName) {
      pickupRows.push(renderRowHtml("Pickup Location", data.pickup.pickupLocation));
    }
    if (
      data.pickup.pickupZoneName &&
      data.pickup.pickupZoneName !== data.pickup.pickupLocation
    ) {
      pickupRows.push(renderRowHtml("Pickup Area / Zone", data.pickup.pickupZoneName));
    }
    if (data.pickup.pickupTime) {
      pickupRows.push(renderRowHtml("Confirmed Pickup Time", data.pickup.pickupTime));
    } else if (data.pickup.estimatedPickupTime) {
      pickupRows.push(
        renderRowHtml("Estimated Pickup Window (Unconfirmed)", data.pickup.estimatedPickupTime),
      );
    }
  } else if (data.pickup.meetingPoint) {
    const mp = data.pickup.meetingPoint;
    if (mp.name) pickupRows.push(renderRowHtml("Meeting Point", mp.name));
    if (mp.address) pickupRows.push(renderRowHtml("Address", mp.address));
    if (data.pickup.pickupTime) {
      pickupRows.push(renderRowHtml("Departure Time", data.pickup.pickupTime));
    }
  }

  const meetingPointMapHtml =
    data.pickup.isNoTransfer && data.pickup.meetingPoint?.googleMapsUrl
      ? `<p style="margin:10px 0 0 0;font-size:13px;"><a href="${escapeHtml(data.pickup.meetingPoint.googleMapsUrl)}" style="color:#176779;font-weight:600;text-decoration:underline;">Open Meeting Point in Google Maps</a></p>`
      : "";

  // Payment rows
  const paymentRows: string[] = [
    renderRowHtml(
      "Total Booking Amount",
      formatCurrency(data.payment.totalAmount, data.payment.currency),
      true,
    ),
    renderRowHtml(
      "Amount Paid",
      formatCurrency(data.payment.amountPaid, data.payment.currency),
    ),
  ];
  if (data.payment.outstandingBalance > 0) {
    paymentRows.push(
      renderRowHtml(
        "Outstanding Balance",
        formatCurrency(data.payment.outstandingBalance, data.payment.currency),
        true,
      ),
    );
  }
  if (
    data.payment.depositRequiredAmount &&
    data.payment.depositRequiredAmount > 0 &&
    data.payment.amountPaid < data.payment.totalAmount
  ) {
    paymentRows.push(
      renderRowHtml(
        "Required Deposit",
        formatCurrency(data.payment.depositRequiredAmount, data.payment.currency),
      ),
    );
  }
  paymentRows.push(renderRowHtml("Payment Status", data.payment.paymentStatusLabel));
  if (data.payment.paymentMethodLabel) {
    paymentRows.push(renderRowHtml("Payment Method", data.payment.paymentMethodLabel));
  }
  paymentRows.push(renderRowHtml("Currency", data.payment.currency));

  const guestAccessBlockHtml = data.guestAccessUrl
    ? `
      <div style="margin:20px 0;padding:16px;background-color:#F0F9FA;border:1px solid #C8E6EB;border-radius:10px;text-align:center;">
        <p style="margin:0 0 10px 0;font-size:14px;color:#18282A;">
          View your full itinerary and manage your booking anytime:
        </p>
        <a href="${escapeHtml(data.guestAccessUrl)}" style="display:inline-block;padding:10px 22px;background-color:#176779;color:#FFFFFF;font-size:14px;font-weight:600;text-decoration:none;border-radius:6px;">
          View My Booking
        </a>
      </div>
    `
    : "";

  const termsHtml = data.termsAndConditions
    .map(
      (item) =>
        `<li style="margin:0 0 8px 0;">${item.heading ? `<strong style="color:#18282A;">${escapeHtml(item.heading)}:</strong> ` : ""}${escapeHtml(item.text)}</li>`,
    )
    .join("");

  const cancellationHtml = data.cancellationPolicy
    .map(
      (item) =>
        `<li style="margin:0 0 8px 0;">${item.heading ? `<strong style="color:#18282A;">${escapeHtml(item.heading)}:</strong> ` : ""}${escapeHtml(item.text)}</li>`,
    )
    .join("");

  const medicalCancellationHtml = data.medicalCancellationPolicy
    .map((item) => `<li style="margin:0 0 6px 0;">${escapeHtml(item.text)}</li>`)
    .join("");

  const safetyRestrictionsHtml = data.safetyRestrictions
    .map(
      (item) =>
        `<li style="margin:0 0 6px 0;">${item.heading ? `<strong style="color:#18282A;">${escapeHtml(item.heading)}:</strong> ` : ""}${escapeHtml(item.text)}</li>`,
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F4F7F8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18282A;-webkit-text-size-adjust:100%;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F4F7F8;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;background-color:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E5EAED;">
          <!-- Header -->
          <tr>
            <td style="background-color:#176779;padding:28px 28px 24px 28px;color:#FFFFFF;">
              <p style="margin:0 0 4px 0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#BEE3EA;font-weight:600;">
                ${escapeHtml(data.support.brandName)}
              </p>
              <h1 style="margin:0;font-size:24px;line-height:1.3;font-weight:700;color:#FFFFFF;">
                Booking Confirmation
              </h1>
              <p style="margin:8px 0 0 0;font-size:14px;color:#E3F4F7;">
                Reference: <strong style="color:#FFFFFF;">#${escapeHtml(data.bookingReference)}</strong>
              </p>
            </td>
          </tr>

          <!-- Intro & Status -->
          <tr>
            <td style="padding:24px 28px 8px 28px;">
              <p style="margin:0 0 12px 0;font-size:15px;line-height:1.6;color:#18282A;">
                Hello <strong>${escapeHtml(data.customer.fullName)}</strong>,
              </p>
              <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;color:#4A585D;">
                Thank you for booking with ${escapeHtml(data.support.brandName)}. Below is your complete booking summary and payment overview.
              </p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="padding-right:8px;">
                    <span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:${statusBadge.bg};color:${statusBadge.color};font-size:12px;font-weight:700;">
                      Booking: ${escapeHtml(data.bookingStatusLabel)}
                    </span>
                  </td>
                  <td>
                    <span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:${paymentBadge.bg};color:${paymentBadge.color};font-size:12px;font-weight:700;">
                      Payment: ${escapeHtml(data.payment.paymentStatusLabel)}
                    </span>
                  </td>
                </tr>
              </table>
              ${guestAccessBlockHtml}
            </td>
          </tr>

          <!-- Booking Details -->
          <tr>
            <td style="padding:16px 28px 8px 28px;">
              <h2 style="margin:0 0 10px 0;font-size:16px;font-weight:700;color:#176779;border-bottom:2px solid #E5EAED;padding-bottom:6px;">
                Booking Details
              </h2>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                ${bookingRows.join("")}
              </table>
            </td>
          </tr>

          <!-- Customer Details -->
          <tr>
            <td style="padding:16px 28px 8px 28px;">
              <h2 style="margin:0 0 10px 0;font-size:16px;font-weight:700;color:#176779;border-bottom:2px solid #E5EAED;padding-bottom:6px;">
                Customer Details
              </h2>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                ${customerRows.join("")}
              </table>
            </td>
          </tr>

          <!-- Pickup Details -->
          <tr>
            <td style="padding:16px 28px 8px 28px;">
              <h2 style="margin:0 0 10px 0;font-size:16px;font-weight:700;color:#176779;border-bottom:2px solid #E5EAED;padding-bottom:6px;">
                Pickup &amp; Transfer Details
              </h2>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                ${pickupRows.join("")}
              </table>
              ${meetingPointMapHtml}
              <p style="margin:10px 0 0 0;padding:10px 12px;background-color:#F8FAFB;border-left:3px solid #2B9BA8;font-size:13px;line-height:1.5;color:#4A585D;">
                ${escapeHtml(data.pickup.instructions)}
              </p>
            </td>
          </tr>

          <!-- Payment Summary -->
          <tr>
            <td style="padding:16px 28px 8px 28px;">
              <h2 style="margin:0 0 10px 0;font-size:16px;font-weight:700;color:#176779;border-bottom:2px solid #E5EAED;padding-bottom:6px;">
                Payment Summary
              </h2>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                ${paymentRows.join("")}
              </table>
              ${data.paymentInstructionsHtml || ""}
            </td>
          </tr>

          <!-- Cancellation Policy -->
          <tr>
            <td style="padding:16px 28px 8px 28px;">
              <h2 style="margin:0 0 10px 0;font-size:16px;font-weight:700;color:#176779;border-bottom:2px solid #E5EAED;padding-bottom:6px;">
                Cancellation Policy
              </h2>
              <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.55;color:#4A585D;">
                ${cancellationHtml}
              </ul>
              <h3 style="margin:14px 0 6px 0;font-size:14px;font-weight:700;color:#18282A;">
                Medical Cancellation
              </h3>
              <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.55;color:#4A585D;">
                ${medicalCancellationHtml}
              </ul>
            </td>
          </tr>

          <!-- Safety Restrictions -->
          <tr>
            <td style="padding:16px 28px 8px 28px;">
              <h2 style="margin:0 0 10px 0;font-size:16px;font-weight:700;color:#176779;border-bottom:2px solid #E5EAED;padding-bottom:6px;">
                Safety Restrictions
              </h2>
              <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.55;color:#4A585D;">
                ${safetyRestrictionsHtml}
              </ul>
            </td>
          </tr>

          <!-- Terms & Conditions -->
          <tr>
            <td style="padding:16px 28px 20px 28px;">
              <h2 style="margin:0 0 10px 0;font-size:16px;font-weight:700;color:#176779;border-bottom:2px solid #E5EAED;padding-bottom:6px;">
                Terms &amp; Conditions
              </h2>
              <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.55;color:#4A585D;">
                ${termsHtml}
              </ul>
              <p style="margin:10px 0 0 0;font-size:12px;color:#5A6B72;">
                Full Terms &amp; Conditions: <a href="${escapeHtml(data.support.termsUrl)}" style="color:#176779;text-decoration:underline;">${escapeHtml(data.support.termsUrl)}</a>
              </p>
            </td>
          </tr>

          <!-- Support Footer -->
          <tr>
            <td style="background-color:#F8FAFB;padding:20px 28px;border-top:1px solid #E5EAED;font-size:13px;line-height:1.6;color:#4A585D;">
              <p style="margin:0 0 6px 0;font-weight:700;color:#18282A;">Need help with your booking?</p>
              <p style="margin:0;">
                Email: <a href="mailto:${escapeHtml(data.support.email)}" style="color:#176779;text-decoration:none;">${escapeHtml(data.support.email)}</a><br />
                Phone: ${escapeHtml(data.support.phone)} | WhatsApp: ${escapeHtml(data.support.whatsapp)}<br />
                Office Hours: ${escapeHtml(data.support.officeHours)}<br />
                ${escapeHtml(data.support.address)}
              </p>
              <p style="margin:12px 0 0 0;font-size:12px;color:#74818A;">
                ${escapeHtml(data.support.brandName)} — Part of ${escapeHtml(data.support.groupName)}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  // Plain-text fallback
  const textLines: string[] = [
    `${data.support.brandName.toUpperCase()} — BOOKING CONFIRMATION`,
    `Booking Reference: #${data.bookingReference}`,
    "",
    `Hello ${data.customer.fullName},`,
    `Thank you for booking with ${data.support.brandName}. Here are your booking details:`,
    "",
    "--- BOOKING DETAILS ---",
    `Booking Reference: #${data.bookingReference}`,
    `Booking Status: ${data.bookingStatusLabel}`,
    `Tour: ${data.tourName}`,
    ...(data.packageName ? [`Package: ${data.packageName}`] : []),
    ...(data.timeSlotName ? [`Time Slot: ${data.timeSlotName}`] : []),
    ...(data.tourDate ? [`Tour Date: ${data.tourDate}`] : []),
    `Booking Date: ${data.bookingDate}`,
    `Guests: ${data.guests.summaryText}`,
    ...(data.specialRequests ? [`Special Requests: ${data.specialRequests}`] : []),
    "",
    "--- CUSTOMER DETAILS ---",
    `Full Name: ${data.customer.fullName}`,
    `Email: ${data.customer.email}`,
    ...(data.customer.phone ? [`Contact Number: ${data.customer.phone}`] : []),
    "",
    "--- PICKUP & TRANSFER DETAILS ---",
    `Transfer Type: ${data.pickup.transferTypeLabel}`,
    ...(!data.pickup.isNoTransfer
      ? [
          ...(data.pickup.hotelName ? [`Hotel / Accommodation: ${data.pickup.hotelName}`] : []),
          ...(data.pickup.hotelAddress ? [`Hotel Address: ${data.pickup.hotelAddress}`] : []),
          ...(data.pickup.pickupLocation && data.pickup.pickupLocation !== data.pickup.hotelName
            ? [`Pickup Location: ${data.pickup.pickupLocation}`]
            : []),
          ...(data.pickup.pickupZoneName && data.pickup.pickupZoneName !== data.pickup.pickupLocation
            ? [`Pickup Area / Zone: ${data.pickup.pickupZoneName}`]
            : []),
          ...(data.pickup.pickupTime
            ? [`Confirmed Pickup Time: ${data.pickup.pickupTime}`]
            : data.pickup.estimatedPickupTime
              ? [`Estimated Pickup Window (Unconfirmed): ${data.pickup.estimatedPickupTime}`]
              : []),
        ]
      : [
          ...(data.pickup.meetingPoint?.name ? [`Meeting Point: ${data.pickup.meetingPoint.name}`] : []),
          ...(data.pickup.meetingPoint?.address ? [`Address: ${data.pickup.meetingPoint.address}`] : []),
          ...(data.pickup.meetingPoint?.googleMapsUrl
            ? [`Google Maps: ${data.pickup.meetingPoint.googleMapsUrl}`]
            : []),
          ...(data.pickup.pickupTime ? [`Departure Time: ${data.pickup.pickupTime}`] : []),
        ]),
    `Instructions: ${data.pickup.instructions}`,
    "",
    "--- PAYMENT SUMMARY ---",
    `Total Booking Amount: ${formatCurrency(data.payment.totalAmount, data.payment.currency)}`,
    `Amount Paid: ${formatCurrency(data.payment.amountPaid, data.payment.currency)}`,
    ...(data.payment.outstandingBalance > 0
      ? [`Outstanding Balance: ${formatCurrency(data.payment.outstandingBalance, data.payment.currency)}`]
      : []),
    `Payment Status: ${data.payment.paymentStatusLabel}`,
    ...(data.payment.paymentMethodLabel ? [`Payment Method: ${data.payment.paymentMethodLabel}`] : []),
    `Currency: ${data.payment.currency}`,
    ...(data.guestAccessUrl ? ["", `View Your Booking: ${data.guestAccessUrl}`] : []),
    "",
    "--- CANCELLATION POLICY ---",
    ...data.cancellationPolicy.map((item) =>
      `- ${item.heading ? `${item.heading}: ` : ""}${item.text}`,
    ),
    "",
    "--- MEDICAL CANCELLATION ---",
    ...data.medicalCancellationPolicy.map((item) => `- ${item.text}`),
    "",
    "--- SAFETY RESTRICTIONS ---",
    ...data.safetyRestrictions.map((item) =>
      `- ${item.heading ? `${item.heading}: ` : ""}${item.text}`,
    ),
    "",
    "--- TERMS & CONDITIONS ---",
    ...data.termsAndConditions.map((item) =>
      `- ${item.heading ? `${item.heading}: ` : ""}${item.text}`,
    ),
    `Full Terms & Conditions: ${data.support.termsUrl}`,
    "",
    "--- SUPPORT & CONTACT ---",
    `Email: ${data.support.email}`,
    `Phone: ${data.support.phone} | WhatsApp: ${data.support.whatsapp}`,
    `Office Hours: ${data.support.officeHours}`,
    `${data.support.address}`,
    `${data.support.brandName} — Part of ${data.support.groupName}`,
  ];

  return {
    subject,
    html,
    text: textLines.join("\n"),
  };
};

/**
 * Renders a concise, branded booking status or payment confirmation email reusing
 * backend-verified booking and payment summary data.
 */
export const renderBookingUpdateEmail = (
  data: BookingConfirmationEmailData,
  options: {
    subject: string;
    heading: string;
    introText: string;
  },
): RenderedBookingConfirmationEmail => {
  const statusBadge = getStatusBadgeStyle(data.bookingStatus);
  const paymentBadge = getStatusBadgeStyle(data.payment.paymentStatus);

  const summaryRows: string[] = [
    renderRowHtml("Booking Reference", `#${data.bookingReference}`, true),
    renderRowHtml("Tour", data.tourName),
    ...(data.tourDate ? [renderRowHtml("Tour Date", data.tourDate)] : []),
    renderRowHtml("Guests", data.guests.summaryText),
    renderRowHtml(
      "Total Booking Amount",
      formatCurrency(data.payment.totalAmount, data.payment.currency),
      true,
    ),
    renderRowHtml(
      "Amount Paid",
      formatCurrency(data.payment.amountPaid, data.payment.currency),
    ),
    ...(data.payment.outstandingBalance > 0
      ? [
          renderRowHtml(
            "Outstanding Balance",
            formatCurrency(data.payment.outstandingBalance, data.payment.currency),
            true,
          ),
        ]
      : []),
    renderRowHtml("Payment Status", data.payment.paymentStatusLabel),
  ];

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(options.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F4F7F8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18282A;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F4F7F8;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;background-color:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E5EAED;">
          <tr>
            <td style="background-color:#176779;padding:24px 28px;color:#FFFFFF;">
              <p style="margin:0 0 4px 0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#BEE3EA;font-weight:600;">
                ${escapeHtml(data.support.brandName)}
              </p>
              <h1 style="margin:0;font-size:22px;line-height:1.3;font-weight:700;color:#FFFFFF;">
                ${escapeHtml(options.heading)}
              </h1>
              <p style="margin:6px 0 0 0;font-size:13px;color:#E3F4F7;">
                Reference: <strong style="color:#FFFFFF;">#${escapeHtml(data.bookingReference)}</strong>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:22px 28px 12px 28px;">
              <p style="margin:0 0 12px 0;font-size:15px;color:#18282A;">
                Hello <strong>${escapeHtml(data.customer.fullName)}</strong>,
              </p>
              <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#4A585D;">
                ${escapeHtml(options.introText)}
              </p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:14px;">
                <tr>
                  <td style="padding-right:8px;">
                    <span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:${statusBadge.bg};color:${statusBadge.color};font-size:12px;font-weight:700;">
                      Booking: ${escapeHtml(data.bookingStatusLabel)}
                    </span>
                  </td>
                  <td>
                    <span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:${paymentBadge.bg};color:${paymentBadge.color};font-size:12px;font-weight:700;">
                      Payment: ${escapeHtml(data.payment.paymentStatusLabel)}
                    </span>
                  </td>
                </tr>
              </table>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                ${summaryRows.join("")}
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color:#F8FAFB;padding:18px 28px;border-top:1px solid #E5EAED;font-size:12px;line-height:1.6;color:#5A6B72;">
              Need help? Email <a href="mailto:${escapeHtml(data.support.email)}" style="color:#176779;text-decoration:none;">${escapeHtml(data.support.email)}</a> | WhatsApp: ${escapeHtml(data.support.whatsapp)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${data.support.brandName.toUpperCase()} — ${options.heading.toUpperCase()}`,
    `Reference: #${data.bookingReference}`,
    "",
    `Hello ${data.customer.fullName},`,
    options.introText,
    "",
    `Tour: ${data.tourName}`,
    ...(data.tourDate ? [`Tour Date: ${data.tourDate}`] : []),
    `Booking Status: ${data.bookingStatusLabel}`,
    `Total Amount: ${formatCurrency(data.payment.totalAmount, data.payment.currency)}`,
    `Amount Paid: ${formatCurrency(data.payment.amountPaid, data.payment.currency)}`,
    ...(data.payment.outstandingBalance > 0
      ? [`Outstanding Balance: ${formatCurrency(data.payment.outstandingBalance, data.payment.currency)}`]
      : []),
    `Payment Status: ${data.payment.paymentStatusLabel}`,
    "",
    `Support: ${data.support.email} | WhatsApp: ${data.support.whatsapp}`,
  ].join("\n");

  return { subject: options.subject, html, text };
};
