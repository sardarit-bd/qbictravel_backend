import { describe, it, expect, vi, beforeEach } from "vitest";
import * as bookingRepository from "../../bookingRepository.js";
import { extractBookingConfirmationData } from "../../../notification/bookingConfirmationEmailTemplate.js";
import { prisma } from "../../../../lib/prisma.js";

vi.mock("../../../../lib/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(),
  },
}));

describe("Booking Number Sequence (DTP1000)", () => {
  let seqCounter = 1000;

  beforeEach(() => {
    vi.clearAllMocks();
    seqCounter = 1000;
  });

  const makeMockTx = () => ({
    $queryRaw: vi.fn().mockImplementation(async () => [{ seq: BigInt(seqCounter++) }]),
    booking: {
      create: vi.fn().mockImplementation(async ({ data }: any) => ({
        id: `uuid-${data.bookingNumber}`,
        ...data,
      })),
    },
    bookingHistory: {
      create: vi.fn().mockResolvedValue({}),
    },
  });

  it("1. generates sequential DTP1000, DTP1001, DTP1002 and ignores client-supplied bookingNumber", async () => {
    const tx = makeMockTx();
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    const baseInput: any = {
      customerId: "cust-1",
      serviceId: "svc-1",
      currency: "THB",
      basePrice: 1000,
      finalPrice: 1000,
      status: "PENDING",
      requiresApproval: false,
      bookingNumber: "DTP9999-TAMPERED",
    };

    const b1 = await bookingRepository.createBooking(baseInput);
    const b2 = await bookingRepository.createBooking(baseInput);
    const b3 = await bookingRepository.createBooking(baseInput);

    expect(b1.bookingNumber).toBe("DTP1000");
    expect(b2.bookingNumber).toBe("DTP1001");
    expect(b3.bookingNumber).toBe("DTP1002");
  });

  it("2. generates 12 unique booking numbers under concurrent creation", async () => {
    const tx = makeMockTx();
    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    const baseInput: any = {
      customerId: "cust-1",
      serviceId: "svc-1",
      currency: "THB",
      basePrice: 1000,
      finalPrice: 1000,
      status: "PENDING",
      requiresApproval: false,
    };

    const results = await Promise.all(
      Array.from({ length: 12 }, () => bookingRepository.createBooking(baseInput))
    );
    const numbers = results.map((r: any) => r.bookingNumber);
    expect(new Set(numbers).size).toBe(12);
    expect(numbers[0]).toBe("DTP1000");
    expect(numbers[11]).toBe("DTP1011");
  });

  it("3. confirmation email uses bookingNumber when present and falls back to UUID prefix for historical null", () => {
    const withNum = extractBookingConfirmationData(
      {
        id: "a1b2c3d4-0000-0000-0000-000000000000",
        bookingNumber: "DTP1000",
        status: "CONFIRMED",
        paymentStatus: "PAID",
        currency: "THB",
        finalPrice: 2000,
        service: { name: "Phi Phi" },
        payments: [],
      },
      { name: "Alice", email: "alice@test.com" }
    );
    expect(withNum.bookingReference).toBe("DTP1000");

    const historical = extractBookingConfirmationData(
      {
        id: "a1b2c3d4-0000-0000-0000-000000000000",
        bookingNumber: null,
        status: "CONFIRMED",
        paymentStatus: "PAID",
        currency: "THB",
        finalPrice: 2000,
        service: { name: "Phi Phi" },
        payments: [],
      },
      { name: "Alice", email: "alice@test.com" }
    );
    expect(historical.bookingReference).toBe("A1B2C3D4");
  });
});
