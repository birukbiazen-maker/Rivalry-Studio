-- Precomputed feed ranking score. One unit of ln(engagement) is worth 12 hours of
-- freshness, so the order is stable over time and can be indexed: a post moves up
-- only when people react, comment or share. Final per-fan scores are computed in
-- the API from a small candidate set (PostsService.feed).
ALTER TABLE "posts" ADD COLUMN "hotScore" DOUBLE PRECISION NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION posts_hot_score() RETURNS trigger AS $$
BEGIN
  NEW."hotScore" := ln(1 + GREATEST(NEW."reactionCount", 0) + 2 * GREATEST(NEW."commentCount", 0) + 3 * GREATEST(NEW."shareCount", 0))
                    + extract(epoch FROM NEW."createdAt") / 43200.0;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER posts_hot_score
  BEFORE INSERT OR UPDATE OF "reactionCount", "commentCount", "shareCount", "createdAt", "hotScore" ON "posts"
  FOR EACH ROW EXECUTE FUNCTION posts_hot_score();

-- Existing posts (fires the trigger).
UPDATE "posts" SET "hotScore" = 0;

CREATE INDEX "posts_hotScore_idx" ON "posts"("hotScore" DESC);
CREATE INDEX "posts_projectId_idx" ON "posts"("projectId");
CREATE INDEX "content_projects_clubId_idx" ON "content_projects"("clubId");
CREATE INDEX "content_projects_rivalClubId_idx" ON "content_projects"("rivalClubId");
