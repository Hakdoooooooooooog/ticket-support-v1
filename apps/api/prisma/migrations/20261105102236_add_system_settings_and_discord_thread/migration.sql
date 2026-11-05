-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "discordThreadId" TEXT;

-- CreateTable
CREATE TABLE "system_settings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "maxActiveTicketsPerAgent" INTEGER NOT NULL DEFAULT 5,
    "autoAssignEnabled" BOOLEAN NOT NULL DEFAULT true,
    "offHoursSlaDeferralEnabled" BOOLEAN NOT NULL DEFAULT true,
    "autoEscalateOnBreachEnabled" BOOLEAN NOT NULL DEFAULT true,
    "discordEnabled" BOOLEAN NOT NULL DEFAULT false,
    "discordWebhookUrl" TEXT,
    "discordRedactPii" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("id")
);
