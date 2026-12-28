-- The second sign-in step of admins and moderators (docs/SECURITY.md).
ALTER TABLE "sessions" ADD COLUMN "secondStepAt" TIMESTAMP(3);

CREATE TABLE "second_steps" (
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "lastPeriod" INTEGER NOT NULL,
    "backupCodes" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "second_steps_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "second_steps" ADD CONSTRAINT "second_steps_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
