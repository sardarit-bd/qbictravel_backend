-- Phase 1: Accounting & Operator Payment Database Foundation (Non-Destructive)

-- CreateEnum
CREATE TYPE "OperatorPaymentStatus" AS ENUM ('UNPAID', 'PARTIALLY_PAID', 'PAID');

-- CreateEnum
CREATE TYPE "OperatorPaymentRecordStatus" AS ENUM ('COMPLETED', 'VOIDED');

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "operatorId" TEXT,
ADD COLUMN     "operatorPaymentStatus" "OperatorPaymentStatus" NOT NULL DEFAULT 'UNPAID';

-- AlterTable
ALTER TABLE "Service" ADD COLUMN     "operatorId" TEXT;

-- CreateTable
CREATE TABLE "OperatorPayment" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'THB',
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "paymentDate" TIMESTAMP(3) NOT NULL,
    "status" "OperatorPaymentRecordStatus" NOT NULL DEFAULT 'COMPLETED',
    "notes" TEXT,
    "paidById" TEXT NOT NULL,
    "voidedById" TEXT,
    "voidReason" TEXT,
    "voidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OperatorPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OperatorPaymentAllocation" (
    "id" TEXT NOT NULL,
    "operatorPaymentId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OperatorPaymentAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OperatorPayment_operatorId_idx" ON "OperatorPayment"("operatorId");

-- CreateIndex
CREATE INDEX "OperatorPayment_paymentDate_idx" ON "OperatorPayment"("paymentDate");

-- CreateIndex
CREATE INDEX "OperatorPayment_status_idx" ON "OperatorPayment"("status");

-- CreateIndex
CREATE INDEX "OperatorPayment_paidById_idx" ON "OperatorPayment"("paidById");

-- CreateIndex
CREATE INDEX "OperatorPaymentAllocation_bookingId_idx" ON "OperatorPaymentAllocation"("bookingId");

-- CreateIndex
CREATE INDEX "OperatorPaymentAllocation_operatorPaymentId_idx" ON "OperatorPaymentAllocation"("operatorPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "OperatorPaymentAllocation_operatorPaymentId_bookingId_key" ON "OperatorPaymentAllocation"("operatorPaymentId", "bookingId");

-- CreateIndex
CREATE INDEX "Booking_operatorId_idx" ON "Booking"("operatorId");

-- CreateIndex
CREATE INDEX "Booking_operatorPaymentStatus_idx" ON "Booking"("operatorPaymentStatus");

-- CreateIndex
CREATE INDEX "Service_operatorId_idx" ON "Service"("operatorId");

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatorPayment" ADD CONSTRAINT "OperatorPayment_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatorPayment" ADD CONSTRAINT "OperatorPayment_paidById_fkey" FOREIGN KEY ("paidById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatorPayment" ADD CONSTRAINT "OperatorPayment_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatorPaymentAllocation" ADD CONSTRAINT "OperatorPaymentAllocation_operatorPaymentId_fkey" FOREIGN KEY ("operatorPaymentId") REFERENCES "OperatorPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatorPaymentAllocation" ADD CONSTRAINT "OperatorPaymentAllocation_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Service" ADD CONSTRAINT "Service_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE SET NULL ON UPDATE CASCADE;
