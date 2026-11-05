-- Several assignees per ticket: the single Ticket.assigneeId column becomes the table
-- TicketAssignee (one row per ticket and person). Written by hand in this order so that
-- existing assignments are copied over before the old column is dropped.

-- CreateTable
CREATE TABLE "TicketAssignee" (
    "ticketId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketAssignee_pkey" PRIMARY KEY ("ticketId","userId")
);

-- CreateIndex
CREATE INDEX "TicketAssignee_userId_idx" ON "TicketAssignee"("userId");

-- AddForeignKey
ALTER TABLE "TicketAssignee" ADD CONSTRAINT "TicketAssignee_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketAssignee" ADD CONSTRAINT "TicketAssignee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Copy every existing assignment. The ticket's last update is the best guess for when it
-- was assigned.
INSERT INTO "TicketAssignee" ("ticketId", "userId", "assignedAt")
SELECT "id", "assigneeId", "updatedAt" FROM "Ticket" WHERE "assigneeId" IS NOT NULL;

-- DropForeignKey
ALTER TABLE "Ticket" DROP CONSTRAINT "Ticket_assigneeId_fkey";

-- DropIndex
DROP INDEX "Ticket_assigneeId_idx";

-- AlterTable
ALTER TABLE "Ticket" DROP COLUMN "assigneeId";
