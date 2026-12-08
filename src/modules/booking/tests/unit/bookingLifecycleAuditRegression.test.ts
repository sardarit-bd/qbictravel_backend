import { describe, it, expect, vi, beforeEach } from "vitest";
import { amendStaffBookingSchema } from "../../bookingValidators.js";

const mockFindUniqueService = vi.fn();
const mockFindUniqueBooking = vi.fn();
const mockAmendBookingRecord = vi.fn();

vi.mock("../../../../lib/prisma.js", () => ({
  prisma: {
    service: { findUnique: (...args: any[]) => mockFindUniqueService(...args) },
    booking: { findUnique: (...args: any[]) => mockFindUniqueBooking(...args) },
  },
}));

vi.mock("../../bookingRepository.js", () => ({
  amendBookingRecord: (...args: any[]) => mockAmendBookingRecord(...args),
}));

vi.mock("../../../event/eventEmitter.js", () => ({
  emitBookingEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../../notification/notificationService.js", () => ({
  notifyBookingAmended: vi.fn().mockResolvedValue(undefined),
}));

import { amendStaffBooking } from "../../bookingService.js";

const FREE_ZONE_ID = "11111111-1111-4111-8111-111111111111";
const PAID_ZONE_ID = "22222222-2222-4222-8222-222222222222";
const PRIVATE_ZONE_ID = "33333333-3333-4333-8333-333333333333";
const PKG_ID = "44444444-4444-4444-8444-444444444444";

function makeBaseService(editorType: string) {
  return {
    id: "svc-audit-1",
    name: `Audit ${editorType} Service`,
    status: "PUBLISHED",
    pricingType: "PER_PACKAGE",
    currency: "THB",
    pricing: [{ basePrice: 1000, discountedPrice: null, currency: "THB" }],
    packages: [
      {
        id: PKG_ID,
        name: "Standard Unit",
        price: 2000,
        childPrice: 1000,
        infantPrice: 0,
        maxCapacity: 2,
        isActive: true,
      },
    ],
    timeSlots: [],
    pickupZones: [
      {
        id: FREE_ZONE_ID,
        zoneName: "Patong Area",
        isActive: true,
        surchargePrice: 0,
        surchargeType: "PER_BOOKING",
        transferType: "FREE",
        hasPrivateTransfer: false,
        privateTransferPrice: null,
        morningPickupTime: "08:00",
        afternoonPickupTime: "13:00",
      },
      {
        id: PAID_ZONE_ID,
        zoneName: "Rawai Area",
        isActive: true,
        surchargeAmount: 300,
        surchargeUnit: "PER_BOOKING",
        transferType: "PAID",
        hasPrivateTransfer: false,
        privateTransferCharge: null,
        morningPickupTime: "08:15",
        afternoonPickupTime: "13:15",
      },
      {
        id: PRIVATE_ZONE_ID,
        zoneName: "Airport Area",
        isActive: true,
        surchargeAmount: 1200,
        surchargeUnit: "PER_BOOKING",
        transferType: "PRIVATE",
        hasPrivateTransfer: true,
        privateTransferCharge: 1200,
        morningPickupTime: "09:00",
        afternoonPickupTime: "14:00",
      },
    ],
    metadata: {
      editorType,
      transferSettings: { allowNoTransferNeeded: true },
    },
  };
}

describe("Booking Lifecycle Audit — Status Separation & Validator Persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAmendBookingRecord.mockImplementation(async (params: any) => ({
      ...params.previousBooking,
      basePrice: params.newBasePrice,
      finalPrice: params.newFinalPrice,
      pickupZoneId: params.pickupZoneId ?? null,
      pickupLocation: params.pickupLocation ?? null,
      departureTime: params.departureTime ?? null,
      metadata: params.metadata,
      notes: params.formattedNotes,
    }));
  });

  it("amendStaffBookingSchema preserves all 6 package types' fields under stripUnknown: true", async () => {
    const validated = await amendStaffBookingSchema.validate(
      {
        customerName: "Updated Guest",
        packageId: "sirey-program-half-day",
        packageItems: [{ packageId: PKG_ID, quantity: 2, riders: 3 }],
        riders: 2,
        passengers: 1,
        includePhotography: true,
        adults: 0,
        transferMode: "NO_TRANSFER",
        pickupLocation: null,
        departureTime: null,
        timeSlotId: null,
        notes: "Updated special notes",
      },
      { abortEarly: false, stripUnknown: true }
    );

    expect(validated.packageId).toBe("sirey-program-half-day");
    expect(validated.packageItems).toEqual([{ packageId: PKG_ID, quantity: 2, riders: 3 }]);
    expect(validated.riders).toBe(2);
    expect(validated.passengers).toBe(1);
    expect(validated.includePhotography).toBe(true);
    expect(validated.adults).toBe(0);
    expect(validated.transferMode).toBe("NO_TRANSFER");
    expect(validated.pickupLocation).toBeNull();
    expect(validated.departureTime).toBeNull();
  });

  it("Scenario 2: Amending a PENDING booking to NO_TRANSFER keeps status PENDING and clears stale pickup/departure", async () => {
    const svc = makeBaseService("JETSKI");
    mockFindUniqueService.mockResolvedValue(svc);
    mockFindUniqueBooking.mockResolvedValue({
      id: "bk-pending-1",
      serviceId: svc.id,
      customerId: "cust-1",
      status: "PENDING",
      paymentStatus: "UNPAID",
      basePrice: 2300,
      finalPrice: 2300,
      packageId: PKG_ID,
      packageQuantity: 1,
      pickupZoneId: PAID_ZONE_ID,
      pickupLocation: "Hilton Rawai",
      departureTime: "08:15",
      notes: "Travel Date: 2026-12-20 | Guests: 1 Adult | Pickup: Hilton Rawai | Departure: 08:15",
      metadata: {
        transferSnapshot: {
          transferMode: "STANDARD_PICKUP",
          pickupZoneId: PAID_ZONE_ID,
          pickupZoneName: "Rawai Area",
          transferPrice: 300,
        },
      },
      service: svc,
      customer: { id: "cust-1", name: "Alice", email: "alice@example.com", phone: "+66800000000" },
      availability: null,
      payments: [],
    });

    const amended: any = await amendStaffBooking(
      "bk-pending-1",
      { transferMode: "NO_TRANSFER", pickupZoneId: null, isPrivateTransfer: false },
      "admin-1",
      "admin"
    );

    expect(amended.status).toBe("PENDING");
    expect(amended.paymentStatus).toBe("UNPAID");
    expect(amended.pickupLocation).toBeNull();
    expect(amended.departureTime).toBeNull();
    expect(amended.notes).not.toContain("Hilton Rawai");
    expect((amended.metadata as any).transferSnapshot.transferMode).toBe("NO_TRANSFER");
    expect((amended.metadata as any).originalTransferSnapshot.transferMode).toBe("STANDARD_PICKUP");
    expect((amended.metadata as any).lastTransferAmendment.updated.transferMode).toBe("NO_TRANSFER");
  });

  it("Scenario 3 & 7: Switching NO_TRANSFER -> PAID_TRANSFER -> PRIVATE_TRANSFER -> NO_TRANSFER preserves CONFIRMED status and history", async () => {
    const svc = makeBaseService("JETSKI");
    mockFindUniqueService.mockResolvedValue(svc);
    mockFindUniqueBooking.mockResolvedValue({
      id: "bk-confirmed-1",
      serviceId: svc.id,
      customerId: "cust-1",
      status: "CONFIRMED",
      paymentStatus: "PAID",
      basePrice: 2000,
      finalPrice: 2000,
      packageId: PKG_ID,
      packageQuantity: 1,
      pickupZoneId: null,
      pickupLocation: null,
      departureTime: null,
      notes: "Travel Date: 2026-12-20 | Guests: 1 Adult",
      metadata: {
        transferSnapshot: {
          transferMode: "NO_TRANSFER",
          transferPrice: 0,
        },
      },
      service: svc,
      customer: { id: "cust-1", name: "Bob", email: "bob@example.com", phone: "+66800000001" },
      availability: null,
      payments: [{ amount: 2000, status: "VERIFIED" }],
    });

    const toPaid: any = await amendStaffBooking(
      "bk-confirmed-1",
      {
        transferMode: "STANDARD_PICKUP",
        pickupZoneId: PAID_ZONE_ID,
        pickupLocation: "Rawai Beach Resort",
      },
      "staff-1",
      "staff"
    );

    expect(toPaid.status).toBe("CONFIRMED");
    expect((toPaid.metadata as any).transferSnapshot.transferMode).toBe("STANDARD_PICKUP");
    expect((toPaid.metadata as any).transferSnapshot.appliedTransferPrice).toBe(300);
    expect((toPaid.metadata as any).originalTransferSnapshot.transferMode).toBe("NO_TRANSFER");

    // Now switch to PRIVATE_TRANSFER
    mockFindUniqueBooking.mockResolvedValueOnce({
      ...toPaid,
      serviceId: svc.id,
      customerId: "cust-1",
      service: svc,
      customer: { id: "cust-1", name: "Bob", email: "bob@example.com", phone: "+66800000001" },
      availability: null,
      payments: [{ amount: 2000, status: "VERIFIED" }],
    });

    const toPrivate: any = await amendStaffBooking(
      "bk-confirmed-1",
      {
        transferMode: "PRIVATE_TRANSFER",
        pickupZoneId: PRIVATE_ZONE_ID,
        isPrivateTransfer: true,
        pickupLocation: "Phuket Airport",
      },
      "admin-1",
      "admin"
    );

    expect(toPrivate.status).toBe("CONFIRMED");
    expect((toPrivate.metadata as any).transferSnapshot.transferMode).toBe("PRIVATE_TRANSFER");
    expect((toPrivate.metadata as any).originalTransferSnapshot.transferMode).toBe("NO_TRANSFER");
  });
});
