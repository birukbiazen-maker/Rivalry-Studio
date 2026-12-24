-- A scene can be a conversation between the fan and a rival (who says what, in order).
ALTER TABLE "content_scenes" ADD COLUMN "lines" JSONB;

-- How a voice-over sounds over time (loudness, and when each line is spoken): the characters' mouths follow it.
ALTER TABLE "media_assets" ADD COLUMN "speech" JSONB;
