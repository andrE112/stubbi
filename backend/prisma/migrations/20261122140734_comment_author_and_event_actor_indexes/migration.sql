-- Performance (Step 10): the profile statistics count a person's comments and reopenings.

-- CreateIndex
CREATE INDEX "Comment_authorId_isInternal_idx" ON "Comment"("authorId", "isInternal");

-- CreateIndex
CREATE INDEX "TicketEvent_actorId_idx" ON "TicketEvent"("actorId");
