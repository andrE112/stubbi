-- SLA (F-18): the targets per priority, and every ticket's deadlines.

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "firstRespondedAt" TIMESTAMP(3),
ADD COLUMN     "resolutionDueAt" TIMESTAMP(3),
ADD COLUMN     "responseDueAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SlaTarget" (
    "priority" "TicketPriority" NOT NULL,
    "responseMinutes" INTEGER NOT NULL,
    "resolutionMinutes" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SlaTarget_pkey" PRIMARY KEY ("priority")
);

-- CreateIndex
CREATE INDEX "Ticket_responseDueAt_idx" ON "Ticket"("responseDueAt");

-- CreateIndex
CREATE INDEX "Ticket_resolutionDueAt_idx" ON "Ticket"("resolutionDueAt");

-- The default targets (docs/vision-and-features.md §6), in minutes.
INSERT INTO "SlaTarget" ("priority", "responseMinutes", "resolutionMinutes", "updatedAt") VALUES
    ('URGENT', 60, 480, CURRENT_TIMESTAMP),
    ('HIGH', 240, 1440, CURRENT_TIMESTAMP),
    ('MEDIUM', 480, 4320, CURRENT_TIMESTAMP),
    ('LOW', 1440, 7200, CURRENT_TIMESTAMP);

-- Deadlines for the tickets that existed before: creation time plus the default targets
-- of their priority now.
UPDATE "Ticket" t
SET "responseDueAt" = t."createdAt" + make_interval(mins => s."responseMinutes"),
    "resolutionDueAt" = t."createdAt" + make_interval(mins => s."resolutionMinutes")
FROM "SlaTarget" s
WHERE s."priority" = t."priority";

-- Their first response: the first public comment by Support or Admin who is not the
-- ticket's requester (the same rule the app uses from now on).
UPDATE "Ticket" t
SET "firstRespondedAt" = first_reply."createdAt"
FROM (
    SELECT c."ticketId", MIN(c."createdAt") AS "createdAt"
    FROM "Comment" c
    JOIN "User" u ON u."id" = c."authorId"
    JOIN "Ticket" tk ON tk."id" = c."ticketId"
    WHERE c."isInternal" = false
      AND u."role" IN ('SUPPORT', 'ADMIN')
      AND c."authorId" <> tk."requesterId"
    GROUP BY c."ticketId"
) AS first_reply
WHERE first_reply."ticketId" = t."id";
