-- AlterTable
ALTER TABLE "content_projects" ADD COLUMN     "teaseFriendId" TEXT,
ADD COLUMN     "teaseLeagueId" TEXT,
ADD COLUMN     "teaseWeek" TEXT;

-- AlterTable
ALTER TABLE "leagues" ADD COLUMN     "guessRemindedFor" TEXT;

-- CreateTable
CREATE TABLE "prediction_leagues" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "competitionId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "toldWeek" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prediction_leagues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prediction_league_members" (
    "leagueId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "teasing" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "prediction_league_members_pkey" PRIMARY KEY ("leagueId","userId")
);

-- CreateTable
CREATE TABLE "predictions" (
    "userId" TEXT NOT NULL,
    "fixtureId" TEXT NOT NULL,
    "homeScore" INTEGER NOT NULL,
    "awayScore" INTEGER NOT NULL,
    "guessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "predictions_pkey" PRIMARY KEY ("userId","fixtureId")
);

-- CreateIndex
CREATE UNIQUE INDEX "prediction_leagues_token_key" ON "prediction_leagues"("token");

-- CreateIndex
CREATE INDEX "prediction_leagues_competitionId_toldWeek_idx" ON "prediction_leagues"("competitionId", "toldWeek");

-- CreateIndex
CREATE INDEX "prediction_leagues_ownerId_idx" ON "prediction_leagues"("ownerId");

-- CreateIndex
CREATE INDEX "prediction_league_members_userId_idx" ON "prediction_league_members"("userId");

-- CreateIndex
CREATE INDEX "predictions_fixtureId_idx" ON "predictions"("fixtureId");

-- AddForeignKey
ALTER TABLE "content_projects" ADD CONSTRAINT "content_projects_teaseLeagueId_fkey" FOREIGN KEY ("teaseLeagueId") REFERENCES "prediction_leagues"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_projects" ADD CONSTRAINT "content_projects_teaseFriendId_fkey" FOREIGN KEY ("teaseFriendId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prediction_leagues" ADD CONSTRAINT "prediction_leagues_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "leagues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prediction_leagues" ADD CONSTRAINT "prediction_leagues_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prediction_league_members" ADD CONSTRAINT "prediction_league_members_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "prediction_leagues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prediction_league_members" ADD CONSTRAINT "prediction_league_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_fixtureId_fkey" FOREIGN KEY ("fixtureId") REFERENCES "fixtures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Only scores a football match can have (the app allows the same).
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_scores_check" CHECK ("homeScore" BETWEEN 0 AND 15 AND "awayScore" BETWEEN 0 AND 15);
