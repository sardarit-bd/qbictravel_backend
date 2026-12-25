import env from "../../config/env.js";

export interface PolicyItem {
  heading?: string;
  text: string;
}

export interface EmailSupportContact {
  brandName: string;
  groupName: string;
  email: string;
  phone: string;
  whatsapp: string;
  address: string;
  officeHours: string;
  termsUrl: string;
  contactUrl: string;
}

/**
 * Verified Terms & Conditions summary sourced from phuket-tours/src/app/terms-and-conditions/page.tsx
 * (QBIC Travel / Discover Phuket Tours). Do not invent business rules.
 */
export const BOOKING_TERMS_AND_CONDITIONS: readonly PolicyItem[] = [
  {
    heading: "Payment Clearance",
    text: "PayPal, credit card, and bank transfer payments must be cleared and showing in our account before the day of the tour. Please allow up to 5 working days for foreign bank transfers; any bank charges must be covered by the sender.",
  },
  {
    heading: "Deposits & No-Shows",
    text: "Where a deposit is paid (minimum 1,000 THB), the remaining balance is payable on the tour. Failure to show up for the tour forfeits payment and the full booking amount will be requested.",
  },
  {
    heading: "Hotel Meet Payments",
    text: "Hotel meet payments are available in Patong, Karon, and Kata with at least 24 hours' notice and full payment required. Standard cancellation terms still apply.",
  },
  {
    heading: "Extra Pickup Charges",
    text: "Some outlying pickup areas require an additional transfer charge as listed in the tour itinerary. This can be paid to the driver on the day or arranged with us in advance.",
  },
  {
    heading: "Office Hours & Next-Day Bookings",
    text: "Our office is open daily from 8:00 AM to 9:00 PM (ICT). For next-day tours, please book before 9:00 PM; if booking after 9:00 PM, please contact us to confirm availability.",
  },
];

/**
 * Verified Cancellation Policy sourced from Section 2 ("Cancellation") and Section 3 ("Cancellations by Us")
 * of phuket-tours/src/app/terms-and-conditions/page.tsx.
 * Rules, notice periods, and refund percentages are preserved verbatim from the existing policy.
 */
export const DEFAULT_CANCELLATION_POLICY: readonly PolicyItem[] = [
  {
    text: "If you need to cancel, please contact us as soon as possible.",
  },
  {
    text: "7 days' notice or more: full refund.",
  },
  {
    text: "Within 7 days of the tour: 50% refund.",
  },
  {
    text: "Within 2 days of the tour: 20% refund.",
  },
  {
    text: "Day of tour: no refund.",
  },
  {
    text: "Deposits to secure places on certain tours (such as Jet Skis) are non-refundable.",
  },
  {
    text: "Cancellation due to sickness: we can sometimes change the tour date if you advise us as soon as you become ill; a small charge may apply to cover driver expenses.",
  },
  {
    text: "Refunds are issued through your original payment method. Please allow up to 30 days for credit card refunds to clear. PayPal refunds are minus PayPal fees.",
  },
  {
    heading: "Cancellations by Us",
    text: "If bad weather or circumstances outside our control require a tour to be cancelled, we will inform you as soon as possible and offer a full refund or an alternative date.",
  },
];

/**
 * Returns the active cancellation policy items.
 * Supports optional override via CANCELLATION_POLICY_OVERRIDE env var (newline-separated)
 * if the client supplies amended wording in deployment config.
 */
export const getCancellationPolicyItems = (): readonly PolicyItem[] => {
  const custom = process.env.CANCELLATION_POLICY_OVERRIDE?.trim();
  if (!custom) {
    return DEFAULT_CANCELLATION_POLICY;
  }
  const lines = custom
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length > 0 ? lines.map((text) => ({ text })) : DEFAULT_CANCELLATION_POLICY;
};

export const getSupportContactInfo = (): EmailSupportContact => {
  const baseUrl = (env.frontendUrl || "https://www.qbictravel.com").replace(/\/+$/, "");
  return {
    brandName: "Discover Phuket Tours",
    groupName: "QBIC Travel Group",
    email: "info@phukettours.com",
    phone: "+66 76 123 4567",
    whatsapp: "+66 81 234 5678",
    address: "Patong Beach, Kathu, Phuket 83150, Thailand",
    officeHours: "Daily, 8:00 AM – 9:00 PM (ICT)",
    termsUrl: `${baseUrl}/terms-and-conditions`,
    contactUrl: `${baseUrl}/contact`,
  };
};
