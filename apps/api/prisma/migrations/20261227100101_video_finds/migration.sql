-- What YouTube says about a linked video: its licence and its own title, and when that was read (kept for a month at most).
-- AlterTable
ALTER TABLE "video_sources" ADD COLUMN     "license" TEXT,
ADD COLUMN     "youtubeAt" TIMESTAMP(3),
ADD COLUMN     "youtubeTitle" TEXT;

-- The links there are were read when they were added. A name still like YouTube's own can't be told from one a creator typed: it stays.
UPDATE "video_sources" SET "youtubeAt" = "createdAt" WHERE "youtubeId" IS NOT NULL;

-- CreateIndex
CREATE INDEX "video_sources_youtubeAt_idx" ON "video_sources"("youtubeAt");
