-- Getting a finished video ready for other platforms (its words and thumbnail), and where each video went.
-- AlterTable
ALTER TABLE "content_projects" ADD COLUMN     "cover" JSONB,
ADD COLUMN     "coverAssetId" TEXT,
ADD COLUMN     "posting" JSONB;

-- CreateTable
CREATE TABLE "video_exports" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "renderJobId" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "times" INTEGER NOT NULL DEFAULT 0,
    "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "url" TEXT,
    "youtubeId" TEXT,
    "views" INTEGER,
    "likes" INTEGER,
    "comments" INTEGER,
    "countsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "video_exports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "video_exports_userId_createdAt_idx" ON "video_exports"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "video_exports_countsAt_idx" ON "video_exports"("countsAt");

-- CreateIndex
CREATE UNIQUE INDEX "video_exports_renderJobId_target_key" ON "video_exports"("renderJobId", "target");

-- CreateIndex
CREATE UNIQUE INDEX "content_projects_coverAssetId_key" ON "content_projects"("coverAssetId");

-- CreateIndex
CREATE INDEX "render_jobs_userId_finishedAt_idx" ON "render_jobs"("userId", "finishedAt");

-- AddForeignKey
ALTER TABLE "content_projects" ADD CONSTRAINT "content_projects_coverAssetId_fkey" FOREIGN KEY ("coverAssetId") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_exports" ADD CONSTRAINT "video_exports_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_exports" ADD CONSTRAINT "video_exports_renderJobId_fkey" FOREIGN KEY ("renderJobId") REFERENCES "render_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

