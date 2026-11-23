-- AlterTable
ALTER TABLE "system_settings" ADD COLUMN     "maxActiveTicketsPerCustomer" INTEGER NOT NULL DEFAULT 5;

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "csatCommunicationRating" INTEGER,
ADD COLUMN     "csatResolutionRating" INTEGER,
ADD COLUMN     "csatResponseRating" INTEGER,
ADD COLUMN     "escalationOverriddenAt" TIMESTAMP(3),
ADD COLUMN     "escalationOverriddenById" TEXT,
ADD COLUMN     "escalationOverrideReason" TEXT,
ADD COLUMN     "lastReopenedAt" TIMESTAMP(3),
ADD COLUMN     "reopenCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "resolvedById" TEXT,
ADD COLUMN     "slaPauseCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "slaPausedTotalMinutes" INTEGER NOT NULL DEFAULT 0;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
