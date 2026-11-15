-- Satisfaction rating (F-23): the requester rates the solution with 1 to 5 stars, once.

-- AlterEnum
ALTER TYPE "TicketEventType" ADD VALUE 'RATED';

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "rating" INTEGER,
ADD COLUMN     "ratingComment" TEXT,
ADD COLUMN     "ratedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Ticket_ratedAt_idx" ON "Ticket"("ratedAt");

-- Only 1 to 5 stars. The API checks this too; the database makes sure nothing else
-- can ever store another value.
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_rating_check" CHECK ("rating" BETWEEN 1 AND 5);
