-- Additive migration for QbicTravel Customer Communication System (Phase 1)
-- Adds BookingMessage table, MessageSenderRole enum, and nullable conversation closure fields on Booking.
-- Does not modify or delete any existing booking data.

-- CreateEnum
CREATE TYPE "MessageSenderRole" AS ENUM ('ADMIN', 'STAFF', 'CUSTOMER', 'GUEST');

-- AlterTable
ALTER TABLE "Booking"
ADD COLUMN "conversationClosedAt" TIMESTAMP(3),
ADD COLUMN "conversationClosedById" TEXT;

-- CreateTable
CREATE TABLE "BookingMessage" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "senderRole" "MessageSenderRole" NOT NULL,
    "senderUserId" TEXT,
    "senderName" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "readByAdminAt" TIMESTAMP(3),
    "readByCustomerAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BookingMessage_bookingId_createdAt_idx" ON "BookingMessage"("bookingId", "createdAt");

-- CreateIndex
CREATE INDEX "BookingMessage_bookingId_readByAdminAt_idx" ON "BookingMessage"("bookingId", "readByAdminAt");

-- CreateIndex
CREATE INDEX "BookingMessage_bookingId_readByCustomerAt_idx" ON "BookingMessage"("bookingId", "readByCustomerAt");

-- CreateIndex
CREATE INDEX "BookingMessage_senderUserId_idx" ON "BookingMessage"("senderUserId");

-- CreateIndex
CREATE INDEX "BookingMessage_createdAt_idx" ON "BookingMessage"("createdAt");

-- AddForeignKey
ALTER TABLE "BookingMessage" ADD CONSTRAINT "BookingMessage_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingMessage" ADD CONSTRAINT "BookingMessage_senderUserId_fkey" FOREIGN KEY ("senderUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
