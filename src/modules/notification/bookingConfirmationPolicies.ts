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
 * Client-supplied Cancellation Policy (source of truth).
 * All cut-off times are explicitly stated in Thailand local time (ICT / UTC+7).
 */
export const DEFAULT_CANCELLATION_POLICY: readonly PolicyItem[] = [
  {
    heading: "Free cancellation",
    text: "By 12:00 (Thailand local time), one day before travel.",
  },
  {
    heading: "Free date change",
    text: "By 15:00 (Thailand local time), one day before travel.",
  },
  {
    heading: "Late date change",
    text: "After 15:00 (Thailand local time), one day before travel: 25% of tour value.",
  },
  {
    heading: "Cancellation after cut-off",
    text: "After 12:00 (Thailand local time), one day before travel: 100% charge, no refund.",
  },
  {
    heading: "Same-day cancellation / No-show",
    text: "100% charge, no refund, no date change.",
  },
  {
    heading: "Cancellations by Us",
    text: "If bad weather or circumstances outside our control require a tour to be cancelled, we will inform you as soon as possible and offer a full refund or an alternative date.",
  },
];

/**
 * Client-supplied Medical Cancellation Policy.
 */
export const MEDICAL_CANCELLATION_POLICY: readonly PolicyItem[] = [
  {
    text: "50% refund OR one free date change, subject to availability.",
  },
  {
    text: "A valid medical certificate must be submitted within 48 hours.",
  },
  {
    text: "The certificate must clearly state the medical reason preventing travel.",
  },
  {
    text: "Other guests in the same booking remain subject to the standard cancellation policy.",
  },
];

/**
 * Client-supplied Safety Restrictions.
 */
export const SAFETY_RESTRICTIONS_POLICY: readonly PolicyItem[] = [
  {
    heading: "Pregnant guests",
    text: "Most tours are unsuitable; guests must check before booking.",
  },
  {
    heading: "Infants under 1 year",
    text: "Not permitted on applicable tours.",
  },
  {
    heading: "Restricted medical conditions",
    text: "Guests with serious or restrictive medical conditions (such as heart conditions, severe back or neck problems, recent surgery, epilepsy, or mobility limitations) may not be permitted to participate and must consult us before booking.",
  },
  {
    heading: "Senior guests aged 60+",
    text: "Please carefully consider your health and physical condition before participating; a safety assessment may apply.",
  },
  {
    heading: "Intoxicated guests",
    text: "Participation may be refused for safety reasons.",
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
