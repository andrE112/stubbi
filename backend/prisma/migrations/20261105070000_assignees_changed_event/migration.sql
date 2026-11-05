-- The history entry for several assignees: one ASSIGNEES_CHANGED entry lists who was added
-- and who was removed. Old ASSIGNED entries stay as they are.

-- AlterEnum
ALTER TYPE "TicketEventType" ADD VALUE 'ASSIGNEES_CHANGED';
