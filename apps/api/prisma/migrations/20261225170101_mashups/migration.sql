-- Smart clip mashups: the creator's own videos, the moments found in them, and timelines cut from those.
-- CreateEnum
CREATE TYPE "VideoSourceType" AS ENUM ('YOUTUBE', 'UPLOAD', 'RECORDING');

-- CreateEnum
CREATE TYPE "VideoSourceStatus" AS ENUM ('NEEDS_FILE', 'UPLOADING', 'PREPARING', 'READY', 'FAILED');

-- AlterTable
ALTER TABLE "content_projects" ADD COLUMN     "mashup" JSONB,
ADD COLUMN     "timelineVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "content_scenes" ADD COLUMN     "clipOptions" JSONB,
ADD COLUMN     "momentId" TEXT,
ADD COLUMN     "sourceFromMs" INTEGER,
ADD COLUMN     "sourceId" TEXT;

-- CreateTable
CREATE TABLE "video_sources" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "type" "VideoSourceType" NOT NULL,
    "status" "VideoSourceStatus" NOT NULL,
    "order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "role" TEXT,
    "youtubeId" TEXT,
    "channel" TEXT,
    "thumbnailUrl" TEXT,
    "externalMs" INTEGER,
    "fileName" TEXT,
    "fileBytes" INTEGER,
    "uploadId" TEXT,
    "parts" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "rightsAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "hasSound" BOOLEAN NOT NULL DEFAULT false,
    "videoAssetId" TEXT,
    "thumbnailAssetId" TEXT,
    "analysis" JSONB,
    "error" TEXT,
    "jobId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "video_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_moments" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "startMs" INTEGER NOT NULL,
    "endMs" INTEGER NOT NULL,
    "peakMs" INTEGER NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'other',
    "emotion" TEXT NOT NULL DEFAULT 'unknown',
    "description" TEXT NOT NULL DEFAULT '',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "participants" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "transcript" TEXT NOT NULL DEFAULT '',
    "comedy" INTEGER NOT NULL,
    "confidence" INTEGER NOT NULL,
    "signals" JSONB NOT NULL,
    "evidence" TEXT NOT NULL DEFAULT 'signals',
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "thumbnailAssetId" TEXT,

    CONSTRAINT "source_moments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "video_sources_videoAssetId_key" ON "video_sources"("videoAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "video_sources_thumbnailAssetId_key" ON "video_sources"("thumbnailAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "video_sources_jobId_key" ON "video_sources"("jobId");

-- CreateIndex
CREATE INDEX "video_sources_projectId_order_idx" ON "video_sources"("projectId", "order");

-- CreateIndex
CREATE INDEX "video_sources_status_updatedAt_idx" ON "video_sources"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "source_moments_thumbnailAssetId_key" ON "source_moments"("thumbnailAssetId");

-- CreateIndex
CREATE INDEX "source_moments_sourceId_startMs_idx" ON "source_moments"("sourceId", "startMs");

-- CreateIndex
CREATE INDEX "content_scenes_sourceId_idx" ON "content_scenes"("sourceId");

-- CreateIndex
CREATE INDEX "content_scenes_momentId_idx" ON "content_scenes"("momentId");

-- AddForeignKey
ALTER TABLE "content_scenes" ADD CONSTRAINT "content_scenes_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "video_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_scenes" ADD CONSTRAINT "content_scenes_momentId_fkey" FOREIGN KEY ("momentId") REFERENCES "source_moments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_sources" ADD CONSTRAINT "video_sources_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "content_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_sources" ADD CONSTRAINT "video_sources_videoAssetId_fkey" FOREIGN KEY ("videoAssetId") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_sources" ADD CONSTRAINT "video_sources_thumbnailAssetId_fkey" FOREIGN KEY ("thumbnailAssetId") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_sources" ADD CONSTRAINT "video_sources_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "generation_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_moments" ADD CONSTRAINT "source_moments_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "video_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_moments" ADD CONSTRAINT "source_moments_thumbnailAssetId_fkey" FOREIGN KEY ("thumbnailAssetId") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A mashup's clip says which video it is cut from and where; no other scene does.
ALTER TABLE "content_scenes" ADD CONSTRAINT "content_scenes_source_check" CHECK (("sourceId" IS NULL) = ("sourceFromMs" IS NULL));
-- A moment is a stretch of time.
ALTER TABLE "source_moments" ADD CONSTRAINT "source_moments_time_check" CHECK ("startMs" >= 0 AND "startMs" <= "peakMs" AND "peakMs" <= "endMs");
