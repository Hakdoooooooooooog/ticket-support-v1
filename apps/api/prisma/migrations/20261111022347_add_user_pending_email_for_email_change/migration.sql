-- AlterEnum
ALTER TYPE "VerificationPurpose" ADD VALUE 'EMAIL_CHANGE';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "pendingEmail" TEXT;
