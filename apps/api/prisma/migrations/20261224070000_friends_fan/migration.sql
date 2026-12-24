-- A friend's fan as the rival in one video: the invitation, and the friend's yes.
-- CreateEnum
CREATE TYPE "FanInviteStatus" AS ENUM ('PENDING', 'ACCEPTED', 'LEFT', 'CANCELLED');

-- CreateTable
CREATE TABLE "fan_invites" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "liveProjectId" TEXT,
    "friendId" TEXT,
    "status" "FanInviteStatus" NOT NULL DEFAULT 'PENDING',
    "rivalVoiceId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "renderedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fan_invites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fan_invites_token_key" ON "fan_invites"("token");

-- CreateIndex
CREATE UNIQUE INDEX "fan_invites_liveProjectId_key" ON "fan_invites"("liveProjectId");

-- CreateIndex
CREATE INDEX "fan_invites_projectId_status_idx" ON "fan_invites"("projectId", "status");

-- CreateIndex
CREATE INDEX "fan_invites_friendId_status_idx" ON "fan_invites"("friendId", "status");

-- AddForeignKey
ALTER TABLE "fan_invites" ADD CONSTRAINT "fan_invites_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "content_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fan_invites" ADD CONSTRAINT "fan_invites_friendId_fkey" FOREIGN KEY ("friendId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
