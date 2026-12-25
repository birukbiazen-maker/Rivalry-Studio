-- AlterTable
ALTER TABLE "content_projects" ADD COLUMN     "replyToId" TEXT;

-- AlterTable
ALTER TABLE "posts" ADD COLUMN     "forUserId" TEXT,
ADD COLUMN     "replyToId" TEXT,
ADD COLUMN     "turnPassedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "posts_replyToId_createdAt_idx" ON "posts"("replyToId", "createdAt");

-- CreateIndex
CREATE INDEX "posts_forUserId_createdAt_idx" ON "posts"("forUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "posts" ADD CONSTRAINT "posts_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "posts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "posts" ADD CONSTRAINT "posts_forUserId_fkey" FOREIGN KEY ("forUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_projects" ADD CONSTRAINT "content_projects_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "posts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
