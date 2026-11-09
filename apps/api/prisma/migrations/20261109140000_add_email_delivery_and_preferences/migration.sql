-- CreateEnum
CREATE TYPE "EmailDeliveryStatus" AS ENUM ('QUEUED', 'PROCESSING', 'RETRYING', 'SENT', 'FAILED', 'SUPPRESSED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "emailNotificationPreferences" JSONB,
ADD COLUMN     "emailNotificationsEnabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "email_delivery_logs" (
    "id" TEXT NOT NULL,
    "jobId" TEXT,
    "userId" TEXT,
    "ticketId" TEXT,
    "notificationId" TEXT,
    "recipientEmail" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "html" TEXT,
    "text" TEXT,
    "variables" JSONB,
    "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "isRetryable" BOOLEAN NOT NULL DEFAULT true,
    "transport" TEXT,
    "messageId" TEXT,
    "attemptsMade" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "lastError" TEXT,
    "nextRetryAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_delivery_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "email_delivery_logs_jobId_key" ON "email_delivery_logs"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "email_delivery_logs_notificationId_key" ON "email_delivery_logs"("notificationId");

-- CreateIndex
CREATE INDEX "email_delivery_logs_ticketId_createdAt_idx" ON "email_delivery_logs"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "email_delivery_logs_status_isRetryable_createdAt_idx" ON "email_delivery_logs"("status", "isRetryable", "createdAt");

-- CreateIndex
CREATE INDEX "email_delivery_logs_createdAt_idx" ON "email_delivery_logs"("createdAt");

-- AddForeignKey
ALTER TABLE "email_delivery_logs" ADD CONSTRAINT "email_delivery_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_delivery_logs" ADD CONSTRAINT "email_delivery_logs_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_delivery_logs" ADD CONSTRAINT "email_delivery_logs_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "notifications"("id") ON DELETE SET NULL ON UPDATE CASCADE;
