-- A scene's AI video clip (an MP4 from an AI video service); its picture is then the clip's poster frame.
ALTER TABLE "content_scenes" ADD COLUMN "clipAssetId" TEXT;

ALTER TABLE "content_scenes" ADD CONSTRAINT "content_scenes_clipAssetId_fkey" FOREIGN KEY ("clipAssetId") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
