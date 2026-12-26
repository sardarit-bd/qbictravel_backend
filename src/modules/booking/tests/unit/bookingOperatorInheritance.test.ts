import { describe, it, expect, vi, beforeEach } from "vitest";
import * as bookingRepository from "../../bookingRepository.js";
import * as bookingService from "../../bookingService.js";
import * as operatorPaymentService from "../../../operatorPayment/operatorPaymentService.js";
import * as pricingService from "../../../pricing/pricingService.js";
import { prisma } from "../../../../lib/prisma.js";

vi.mock("../../bookingRepository.js");
vi.mock("../../../pricing/pricingService.js");
vi.mock("../../../notification/notificationService.js", () => ({
  notifyBookingCreated: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../../event/eventHub.js", () => ({
  dashboardEventHub: { publishEvent: vi.fn() },
  emitBookingEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../../../shared/logger/logger.js", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../../lib/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(),
    service: { findUnique: vi.fn(), update: vi.fn() },
    operator: { findUnique: vi.fn() },
    booking: { updateMany: vi.fn() },
    serviceAvailability: { upsert: vi.fn() },
  },
}));

const repo = vi.mocked(bookingRepository);

describe("Booking Operator Inheritance (Phase 5.1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.service.findUnique).mockResolvedValue({
      id: "svc-1",
      name: "Phi Phi Speedboat",
      operatorId: "op-sea-star",
      pricing: [{ basePrice: 3000, currency: "THB", netPrice: 1800, validFrom: null, validTo: null }],
    } as any);
    repo.createBooking.mockImplementation(async (input: any) => ({
      id: "bk-new-1",
      ...input,
      createdAt: new Date(),
      updatedAt: new Date(),
      service: { id: "svc-1", name: "Phi Phi Speedboat" },
      customer: { id: "cust-1", name: "Alice", email: "alice@test.com" },
    }) as any);
  });

  it("1. new booking inherits Service.operatorId when assigned", async () => {
    await bookingService.createBooking(
      { customerId: "cust-1", serviceId: "svc-1" } as any,
      false,
      "cust-1"
    );

    expect(repo.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        serviceId: "svc-1",
        operatorId: "op-sea-star",
      })
    );
  });

  it("2. new booking remains unassigned (null) when Service has no operator", async () => {
    vi.mocked(prisma.service.findUnique).mockResolvedValue({
      id: "svc-2",
      name: "Unassigned Tour",
      operatorId: null,
      pricing: [{ basePrice: 2000, currency: "THB", netPrice: 1200, validFrom: null, validTo: null }],
    } as any);

    await bookingService.createBooking(
      { customerId: "cust-1", serviceId: "svc-2" } as any,
      false,
      "cust-1"
    );

    expect(repo.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        serviceId: "svc-2",
        operatorId: null,
      })
    );
  });

  it("3. changing Service.operatorId later does NOT modify existing bookings", async () => {
    vi.mocked(prisma.service.findUnique).mockResolvedValue({
      id: "svc-1",
      name: "Phi Phi Speedboat",
      operatorId: "op-sea-star",
    } as any);
    vi.mocked(prisma.operator.findUnique).mockResolvedValue({
      id: "op-new",
      isActive: true,
    } as any);
    vi.mocked(prisma.service.update).mockResolvedValue({
      id: "svc-1",
      operatorId: "op-new",
    } as any);

    await operatorPaymentService.assignOperatorToService("svc-1", "op-new", {
      id: "admin-1",
      role: "admin",
    });

    expect(prisma.service.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "svc-1" },
        data: { operatorId: "op-new" },
      })
    );
    expect(prisma.booking.updateMany).not.toHaveBeenCalled();
  });
});
