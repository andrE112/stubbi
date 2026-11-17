-- Knowledge base (F-19) and full-text search (Step 9).

-- CreateTable
CREATE TABLE "Article" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "categoryId" INTEGER NOT NULL,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "isInternal" BOOLEAN NOT NULL DEFAULT false,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Article_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Article_categoryId_idx" ON "Article"("categoryId");

-- AddForeignKey
ALTER TABLE "Article" ADD CONSTRAINT "Article_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Article" ADD CONSTRAINT "Article_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Article" ADD CONSTRAINT "Article_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Full-text search (docs/architecture.md "Full-text search"). PostgreSQL's English rules
-- turn a text into its words' stems ("printers" -> "printer") and leave out words like
-- "the". A GIN index on that lets a search find matching rows without reading them all.
-- The queries must use exactly the same expressions, or the index isn't used.
-- Prisma can't describe these indexes in schema.prisma; it leaves them alone (checked).
CREATE INDEX "Ticket_search_idx" ON "Ticket"
    USING GIN (to_tsvector('english', "title" || ' ' || "description"));
CREATE INDEX "Comment_search_idx" ON "Comment"
    USING GIN (to_tsvector('english', "body"));
CREATE INDEX "Article_search_idx" ON "Article"
    USING GIN (to_tsvector('english', "title" || ' ' || "body"));
