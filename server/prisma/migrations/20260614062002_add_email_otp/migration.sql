-- AlterTable: add email OTP fields to users for MSG91-based email verification
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "emailOtp" TEXT,
                    ADD COLUMN IF NOT EXISTS "emailOtpExpiry" TIMESTAMP(3);
