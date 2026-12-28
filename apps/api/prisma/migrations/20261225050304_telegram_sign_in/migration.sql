-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "telegramAt" TIMESTAMP(3),
ADD COLUMN     "telegramAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "telegramStatus" TEXT;

-- AlterTable
ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;

-- CreateTable
CREATE TABLE "telegram_accounts" (
    "userId" TEXT NOT NULL,
    "telegramId" TEXT NOT NULL,
    "name" TEXT,
    "username" TEXT,
    "messages" BOOLEAN NOT NULL DEFAULT true,
    "refusedAt" TIMESTAMP(3),
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_accounts_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "telegram_accounts_telegramId_key" ON "telegram_accounts"("telegramId");

-- CreateIndex
CREATE INDEX "notifications_telegramStatus_createdAt_idx" ON "notifications"("telegramStatus", "createdAt");

-- AddForeignKey
ALTER TABLE "telegram_accounts" ADD CONSTRAINT "telegram_accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
