-- Team queues (F-24): a category can send its new tickets to a team (a group).

-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "teamId" INTEGER;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Group"("id") ON DELETE SET NULL ON UPDATE CASCADE;
