import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  extractBookingConfirmationData,
  renderBookingConfirmationEmail,
} from "../../bookingConfirmationEmailTemplate.js";
import * as notificationRepository from "../../notificationRepository.js";
import * as notificationService from "../../notificationService.js";
import { sendEmail } from "../../../../shared/utils/mailer.js";
import logger from "../../../../shared/logger/logger.js";

vi.mock("../../notificationRepository.js");
vi.mock("../../../../shared/utils/mailer.js");
vi.mock("../../../../shared/logger/logger.js", () => ({
  default: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const repo = vi.mocked(notificationRepository);
const send = vi.mocked(sendEmail);

const baseBooking = (overrides: Record<string, unknown> = {}) => ({
  id: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  customerId: "cust-1",
  status: "CONFIRMED",
  paymentStatus: "PAID",
  fulfillmentStatus: "NOT_STARTED",
  currency: "THB",
  finalPrice: 4500,
  basePrice: 4200,
  proposedPrice: 4100,
  netPriceSnapshot: 2800,
  internalNotes: "INTERNAL_SECRET_OPERATOR_NOTE_999",
  commission: { amount: 450 },
  depositRequiredAmount: null,
  pickupLocation: "Patong Beach Resort & Spa",
  departureTime: "08:00 AM",
  packageQuantity: 1,
  notes: "Travel Date: 2026-12-28 | Departure: 08:00 AM | Pickup: Patong Beach Resort & Spa | Guests: 2 Adults, 1 Child, 1 Infant | Vegetarian lunch please",
  metadata: {
    hotelName: "Patong Beach Resort & Spa",
    transferSnapshot: {
      transferMode: "STANDARD_PICKUP",
      pickupZoneId: "zone-patong",
      pickupZoneName: "Patong Beach",
      pickupTime: "07:45 - 08:00",
      appliedTransferPrice: 0,
      currency: "THB",
      meetingPoint: null,
    },
  },
  isGuest: false,
  createdAt: new Date("2026-12-25T10:00:00.000Z"),
  service: { id: "svc-1", name: "Phi Phi Islands Speedboat Tour" },
  package: { id: "pkg-1", name: "Premium Buffet Package" },
  availability: { date: new Date("2026-12-28T00:00:00.000Z") },
  timeSlot: { startTime: "08:00", endTime: "16:30" },
  pickupZone: { name: "Patong Beach", morningPickupTime: "07:45", afternoonPickupTime: null },
  customer: {
    id: "cust-1",
    name: "Alice Johnson",
    email: "alice@example.com",
    phone: "+66 89 123 4567",
    status: "active",
  },
  guestSnapshot: null,
  payments: [
    {
      id: "pay-1",
      amount: 4500,
      currency: "THB",
      method: "STRIPE",
      status: "VERIFIED",
      refunds: [],
    },
  ],
  paymentLinks: [],
  ...overrides,
});

describe("Customer Booking Confirmation Email Template", () => {
  it("1. renders a fully paid booking with complete details, policies, and zero outstanding balance", () => {
    const booking = baseBooking();
    const data = extractBookingConfirmationData(booking, {
      name: "Alice Johnson",
      email: "alice@example.com",
      phone: "+66 89 123 4567",
    });
    const rendered = renderBookingConfirmationEmail(data);

    expect(rendered.subject).toBe("Booking Confirmation #A1B2C3D4 — Phi Phi Islands Speedboat Tour");
    // Booking details
    expect(rendered.html).toContain("#A1B2C3D4");
    expect(rendered.html).toContain("Confirmed");
    expect(rendered.html).toContain("Phi Phi Islands Speedboat Tour");
    expect(rendered.html).toContain("Premium Buffet Package");
    expect(rendered.html).toContain("December 28, 2026");
    expect(rendered.html).toContain("December 25, 2026");
    // Customer details
    expect(rendered.html).toContain("Alice Johnson");
    expect(rendered.html).toContain("alice@example.com");
    expect(rendered.html).toContain("+66 89 123 4567");
    // Payment details
    expect(rendered.html).toContain("THB 4,500.00");
    expect(rendered.html).toContain("Paid in Full");
    expect(rendered.html).toContain("Credit / Debit Card (Stripe)");
    expect(rendered.html).not.toContain("Outstanding Balance");
    // Terms & Cancellation Policy
    expect(rendered.html).toContain("Terms &amp; Conditions");
    expect(rendered.html).toContain("Cancellation Policy");
    expect(rendered.html).toContain("By 12:00 (Thailand local time), one day before travel.");
    expect(rendered.html).toContain("By 15:00 (Thailand local time), one day before travel.");
    expect(rendered.html).toContain("After 15:00 (Thailand local time), one day before travel: 25% of tour value.");
    expect(rendered.html).toContain("Medical Cancellation");
    expect(rendered.html).toContain("50% refund OR one free date change, subject to availability.");
    expect(rendered.html).toContain("Safety Restrictions");
    expect(rendered.html).toContain("Pregnant guests");
    expect(rendered.html).toContain("Infants under 1 year");
    expect(rendered.html).toContain("Senior guests aged 60+");
    expect(rendered.html).toContain("Intoxicated guests");
    expect(rendered.html).toContain("100% charge, no refund, no date change.");
    // No JS or external stylesheets
    expect(rendered.html).not.toMatch(/<script/i);
    expect(rendered.html).not.toMatch(/<link[^>]+stylesheet/i);
  });

  it("2. renders a partially paid booking with verified deposit and accurate outstanding balance", () => {
    const booking = baseBooking({
      paymentStatus: "PARTIALLY_PAID",
      finalPrice: 5000,
      payments: [
        { id: "pay-1", amount: 1500, currency: "THB", method: "BANK_TRANSFER", status: "VERIFIED", refunds: [] },
        { id: "pay-2", amount: 3500, currency: "THB", method: "BANK_TRANSFER", status: "SUBMITTED", refunds: [] },
      ],
    });
    const data = extractBookingConfirmationData(booking, {
      name: "Alice Johnson",
      email: "alice@example.com",
    });
    const rendered = renderBookingConfirmationEmail(data);

    expect(data.payment.totalAmount).toBe(5000);
    expect(data.payment.amountPaid).toBe(1500);
    expect(data.payment.outstandingBalance).toBe(3500);
    expect(rendered.html).toContain("Partially Paid");
    expect(rendered.html).toContain("THB 5,000.00");
    expect(rendered.html).toContain("THB 1,500.00");
    expect(rendered.html).toContain("Outstanding Balance");
    expect(rendered.html).toContain("THB 3,500.00");
    expect(rendered.text).toContain("Outstanding Balance: THB 3,500.00");
  });

  it("3. renders a pending payment booking without assuming it is paid", () => {
    const booking = baseBooking({
      status: "PENDING",
      paymentStatus: "UNPAID",
      finalPrice: 3200,
      payments: [
        { id: "pay-init", amount: 3200, currency: "THB", method: "PAYPAL", status: "INITIATED", refunds: [] },
      ],
    });
    const data = extractBookingConfirmationData(booking, {
      name: "Alice Johnson",
      email: "alice@example.com",
    });
    const rendered = renderBookingConfirmationEmail(data);

    expect(data.payment.amountPaid).toBe(0);
    expect(data.payment.outstandingBalance).toBe(3200);
    expect(rendered.html).toContain("Pending Confirmation");
    expect(rendered.html).toContain("Pending Payment");
    expect(rendered.html).toContain("THB 0.00");
    expect(rendered.html).toContain("THB 3,200.00");
    expect(rendered.html).toContain("PayPal");
  });

  it("4. renders hotel/pickup details and self-transfer meeting point details accurately", () => {
    const pickupBooking = baseBooking();
    const pickupRendered = renderBookingConfirmationEmail(
      extractBookingConfirmationData(pickupBooking, { name: "Alice", email: "alice@example.com" }),
    );
    expect(pickupRendered.html).toContain("Shared Hotel Pickup");
    expect(pickupRendered.html).toContain("Patong Beach Resort &amp; Spa");
    expect(pickupRendered.html).toContain("Patong Beach");
    expect(pickupRendered.html).toContain("07:45 - 08:00");
    expect(pickupRendered.html).toContain("hotel lobby");

    const noTransferBooking = baseBooking({
      pickupLocation: null,
      metadata: {
        transferSnapshot: {
          transferMode: "NO_TRANSFER",
          pickupZoneId: null,
          pickupZoneName: null,
          pickupTime: "09:00 AM",
          appliedTransferPrice: 0,
          currency: "THB",
          meetingPoint: {
            name: "Rassada Pier Gate 2",
            address: "Rassada, Mueang Phuket",
            googleMapsUrl: "https://maps.google.com/?q=7.8804,98.4148",
          },
        },
      },
    });
    const selfRendered = renderBookingConfirmationEmail(
      extractBookingConfirmationData(noTransferBooking, { name: "Alice", email: "alice@example.com" }),
    );
    expect(selfRendered.html).toContain("No Transfer Needed (Own Transportation)");
    expect(selfRendered.html).toContain("Rassada Pier Gate 2");
    expect(selfRendered.html).toContain("https://maps.google.com/?q=7.8804,98.4148");
  });

  it("5. handles missing optional information gracefully without undefined or null text", () => {
    const minimalBooking = baseBooking({
      package: null,
      availability: null,
      pickupLocation: null,
      pickupZone: null,
      departureTime: null,
      timeSlot: null,
      notes: null,
      metadata: null,
      customer: { id: "cust-2", name: "Bob", email: "bob@example.com", phone: null, status: "active" },
      payments: [],
      paymentStatus: "UNPAID",
    });
    const rendered = renderBookingConfirmationEmail(
      extractBookingConfirmationData(minimalBooking, { name: "Bob", email: "bob@example.com" }),
    );
    expect(rendered.html).not.toContain("undefined");
    expect(rendered.html).not.toContain("null");
    expect(rendered.text).not.toContain("undefined");
    expect(rendered.text).not.toContain("null");
    expect(rendered.html).toContain("Bob");
    expect(rendered.html).toContain("bob@example.com");
  });

  it("6. renders guest categories (adults, children, infants) accurately", () => {
    const booking = baseBooking({
      notes: "Guests: 3 Adults, 2 Children, 1 Infant",
    });
    const data = extractBookingConfirmationData(booking, { name: "Alice", email: "alice@example.com" });
    const rendered = renderBookingConfirmationEmail(data);

    expect(data.guests.adults).toBe(3);
    expect(data.guests.children).toBe(2);
    expect(data.guests.infants).toBe(1);
    expect(data.guests.totalGuests).toBe(6);
    expect(rendered.html).toContain("6 Guests (3 Adults, 2 Children, 1 Infant)");
    expect(rendered.text).toContain("6 Guests (3 Adults, 2 Children, 1 Infant)");
  });

  it("7. never leaks internal financial data (net price, operator cost, commission, internal notes)", () => {
    const booking = baseBooking({
      netPriceSnapshot: 2800,
      basePrice: 4200,
      proposedPrice: 4100,
      internalNotes: "INTERNAL_SECRET_OPERATOR_NOTE_999",
      commission: { amount: 450 },
    });
    const rendered = renderBookingConfirmationEmail(
      extractBookingConfirmationData(booking, { name: "Alice", email: "alice@example.com" }),
    );

    for (const forbidden of [
      "2,800",
      "2800",
      "INTERNAL_SECRET_OPERATOR_NOTE_999",
      "netPrice",
      "Net Price",
      "operator cost",
      "commission",
    ]) {
      expect(rendered.html).not.toContain(forbidden);
      expect(rendered.text).not.toContain(forbidden);
    }
  });
});

describe("notifyBookingCreated duplicate prevention and reliability", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    repo.findSetting.mockResolvedValue(null);
    repo.findBookingRecipients.mockResolvedValue(baseBooking() as any);
    repo.findBookingForConfirmationEmail.mockResolvedValue(baseBooking() as any);
    repo.findActiveAdminUserIds.mockResolvedValue([]);
    send.mockResolvedValue({ success: true, messageId: "msg-confirm-1" });
  });

  it("prevents duplicate confirmation emails when idempotency record already exists", async () => {
    repo.hasConfirmationEmailBeenSent.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    await notificationService.notifyBookingCreated("a1b2c3d4-e5f6-7890-abcd-ef1234567890");
    await notificationService.notifyBookingCreated("a1b2c3d4-e5f6-7890-abcd-ef1234567890");

    expect(send).toHaveBeenCalledTimes(1);
    expect(repo.recordConfirmationEmailSent).toHaveBeenCalledTimes(1);
  });

  it("logs email failure without throwing or recording idempotency", async () => {
    repo.hasConfirmationEmailBeenSent.mockResolvedValue(false);
    send.mockRejectedValueOnce(new Error("SMTP timeout"));

    await expect(
      notificationService.notifyBookingCreated("a1b2c3d4-e5f6-7890-abcd-ef1234567890"),
    ).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalled();
    expect(repo.recordConfirmationEmailSent).not.toHaveBeenCalled();
  });

  it("aborts safely without sending an incomplete email when full booking lookup fails", async () => {
    repo.findSetting.mockResolvedValue({ id: "s1", event: "BOOKING_CONFIRMATION", enabled: true } as any);
    repo.findBookingRecipients.mockResolvedValue(baseBooking() as any);
    repo.findBookingForConfirmationEmail.mockRejectedValue(new Error("DB timeout"));

    await notificationService.notifyBookingCreated("a1b2c3d4-e5f6-7890-abcd-ef1234567890");

    expect(send).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
  });

  it("renders View My Booking CTA when guestAccessUrl is passed and labels unconfirmed pickup windows safely", () => {
    const booking = baseBooking({
      isGuest: true,
      departureTime: null,
      timeSlot: { name: "Morning Session", departureTime: null },
      notes: "Travel Date: 2026-12-28 | Guests: 2 Adults",
      metadata: {
        hotelName: "Patong Resort",
        hotelAddress: "123 Beach Rd, Patong",
        transferSnapshot: {
          transferMode: "STANDARD_PICKUP",
          pickupZoneName: "Patong Beach",
          pickupTime: null,
        },
      },
      pickupZone: {
        zoneName: "Patong Beach",
        morningPickupTime: "07:30 - 07:45",
        afternoonPickupTime: null,
      },
    });
    const data = extractBookingConfirmationData(
      booking,
      { name: "Grace Guest", email: "grace@example.com" },
      { guestAccessUrl: "https://phukettours.com/bookings/guest/secure-token-xyz" },
    );
    const rendered = renderBookingConfirmationEmail(data);

    expect(rendered.html).toContain("View My Booking");
    expect(rendered.html).toContain("https://phukettours.com/bookings/guest/secure-token-xyz");
    expect(rendered.html).toContain("Estimated Pickup Window (Unconfirmed)");
    expect(rendered.html).toContain("Morning: 07:30 - 07:45");
    expect(rendered.html).toContain("Morning Session");
    expect(rendered.html).toContain("123 Beach Rd, Patong");
  });
});
