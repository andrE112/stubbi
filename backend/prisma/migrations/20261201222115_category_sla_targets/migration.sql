-- CreateTable
CREATE TABLE "CategorySlaTarget" (
    "categoryId" INTEGER NOT NULL,
    "priority" "TicketPriority" NOT NULL,
    "responseMinutes" INTEGER NOT NULL,
    "resolutionMinutes" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CategorySlaTarget_pkey" PRIMARY KEY ("categoryId","priority")
);

-- AddForeignKey
ALTER TABLE "CategorySlaTarget" ADD CONSTRAINT "CategorySlaTarget_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;
