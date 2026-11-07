-- Profile statistics (F-22): who was on a ticket when it was resolved or closed.

-- CreateEnum
CREATE TYPE "TicketOutcome" AS ENUM ('RESOLVED', 'CLOSED');

-- CreateTable
CREATE TABLE "TicketOutcomeMember" (
    "ticketId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "outcome" "TicketOutcome" NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketOutcomeMember_pkey" PRIMARY KEY ("ticketId","userId","outcome")
);

-- CreateIndex
CREATE INDEX "TicketOutcomeMember_userId_outcome_idx" ON "TicketOutcomeMember"("userId", "outcome");

-- AddForeignKey
ALTER TABLE "TicketOutcomeMember" ADD CONSTRAINT "TicketOutcomeMember_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketOutcomeMember" ADD CONSTRAINT "TicketOutcomeMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Fill in the tickets resolved or closed before this table existed. Who was on them back
-- then is not known any more, so their current people stand in: the personal assignees
-- and the current members of their groups. From now on the app records it at the moment.
INSERT INTO "TicketOutcomeMember" ("ticketId", "userId", "outcome", "recordedAt")
WITH "members" AS (
    SELECT "ticketId", "userId" FROM "TicketAssignee"
    UNION
    SELECT tg."ticketId", gm."userId"
    FROM "TicketGroup" tg JOIN "GroupMember" gm ON gm."groupId" = tg."groupId"
),
-- The first time each ticket was resolved (a reopened ticket can be resolved again).
"firstResolved" AS (
    SELECT "ticketId", MIN("createdAt") AS "at"
    FROM "TicketEvent"
    WHERE "type" = 'STATUS_CHANGED' AND "details"->>'to' = 'RESOLVED'
    GROUP BY "ticketId"
)
SELECT m."ticketId", m."userId", 'RESOLVED'::"TicketOutcome", f."at"
FROM "members" m JOIN "firstResolved" f ON f."ticketId" = m."ticketId";

INSERT INTO "TicketOutcomeMember" ("ticketId", "userId", "outcome", "recordedAt")
WITH "members" AS (
    SELECT "ticketId", "userId" FROM "TicketAssignee"
    UNION
    SELECT tg."ticketId", gm."userId"
    FROM "TicketGroup" tg JOIN "GroupMember" gm ON gm."groupId" = tg."groupId"
)
SELECT m."ticketId", m."userId", 'CLOSED'::"TicketOutcome", COALESCE(t."closedAt", t."updatedAt")
FROM "members" m JOIN "Ticket" t ON t."id" = m."ticketId"
WHERE t."status" = 'CLOSED';
