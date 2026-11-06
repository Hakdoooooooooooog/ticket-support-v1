-- AlterTable
ALTER TABLE "system_settings" ADD COLUMN     "emailProvider" TEXT NOT NULL DEFAULT 'smtp',
ADD COLUMN     "sendgridApiKey" TEXT,
ADD COLUMN     "sendgridInviteTemplateId" TEXT,
ADD COLUMN     "sendgridResetTemplateId" TEXT,
ADD COLUMN     "sendgridVerifyTemplateId" TEXT;

-- CreateTable
CREATE TABLE "staged_registrations" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'CUSTOMER',
    "inviteCode" TEXT,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastSentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staged_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "staged_registrations_email_key" ON "staged_registrations"("email");

-- CreateIndex
CREATE INDEX "staged_registrations_email_expiresAt_idx" ON "staged_registrations"("email", "expiresAt");

-- CreateIndex
CREATE INDEX "staged_registrations_expiresAt_idx" ON "staged_registrations"("expiresAt");
