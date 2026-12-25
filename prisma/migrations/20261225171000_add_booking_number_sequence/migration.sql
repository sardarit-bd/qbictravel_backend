-- Production-First Booking Number System (DTP1000) — Non-Destructive Additive Migration

CREATE SEQUENCE IF NOT EXISTS booking_number_seq
    START WITH 1000
    INCREMENT BY 1
    NO CYCLE;

ALTER TABLE "Booking" ADD COLUMN "bookingNumber" TEXT;

CREATE UNIQUE INDEX "Booking_bookingNumber_key" ON "Booking"("bookingNumber");

CREATE INDEX "Booking_bookingNumber_idx" ON "Booking"("bookingNumber");
