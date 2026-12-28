-- Penalty shootouts between two friends, and the videos made of them.
-- CreateEnum
CREATE TYPE "ShootoutStatus" AS ENUM ('OPEN', 'PLAYING', 'LEVEL', 'SUDDEN_DEATH', 'FINISHED', 'CANCELLED');

-- AlterTable
ALTER TABLE "content_projects" ADD COLUMN     "shootoutId" TEXT;

-- CreateTable
CREATE TABLE "shootouts" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "challengerId" TEXT NOT NULL,
    "invitedId" TEXT,
    "friendId" TEXT,
    "guestName" TEXT,
    "guestKeyHash" TEXT,
    "status" "ShootoutStatus" NOT NULL DEFAULT 'OPEN',
    "first" JSONB NOT NULL,
    "firstAnswers" JSONB NOT NULL DEFAULT '[]',
    "second" JSONB,
    "secondAnswers" JSONB NOT NULL DEFAULT '[]',
    "challengerGoals" INTEGER NOT NULL DEFAULT 0,
    "friendGoals" INTEGER NOT NULL DEFAULT 0,
    "winner" TEXT,
    "challengerSeen" INTEGER NOT NULL DEFAULT 0,
    "friendSeen" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shootouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shootouts_token_key" ON "shootouts"("token");

-- CreateIndex
CREATE INDEX "shootouts_challengerId_updatedAt_idx" ON "shootouts"("challengerId", "updatedAt");

-- CreateIndex
CREATE INDEX "shootouts_friendId_updatedAt_idx" ON "shootouts"("friendId", "updatedAt");

-- CreateIndex
CREATE INDEX "shootouts_invitedId_status_idx" ON "shootouts"("invitedId", "status");

-- CreateIndex
CREATE INDEX "shootouts_status_expiresAt_idx" ON "shootouts"("status", "expiresAt");

-- AddForeignKey
ALTER TABLE "content_projects" ADD CONSTRAINT "content_projects_shootoutId_fkey" FOREIGN KEY ("shootoutId") REFERENCES "shootouts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shootouts" ADD CONSTRAINT "shootouts_challengerId_fkey" FOREIGN KEY ("challengerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shootouts" ADD CONSTRAINT "shootouts_invitedId_fkey" FOREIGN KEY ("invitedId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shootouts" ADD CONSTRAINT "shootouts_friendId_fkey" FOREIGN KEY ("friendId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The winner is one of the two, once it is over.
ALTER TABLE "shootouts" ADD CONSTRAINT "shootouts_winner_check" CHECK ("winner" IS NULL OR ("winner" IN ('challenger', 'friend') AND "status" = 'FINISHED'));
