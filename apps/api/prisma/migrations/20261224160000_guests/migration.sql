-- Visitors can make one video before signing up: a guest row owns it until they do.
ALTER TABLE "users" ADD COLUMN "guest" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "claimedById" TEXT;

ALTER TABLE "users" ADD CONSTRAINT "users_claimedById_fkey" FOREIGN KEY ("claimedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "users_guest_createdAt_idx" ON "users"("guest", "createdAt");

-- Only a guest is ever claimed, and a guest never has a way to sign in.
ALTER TABLE "users" ADD CONSTRAINT "users_guest_check"
  CHECK (CASE WHEN "guest" THEN "passwordHash" IS NULL AND "emailVerifiedAt" IS NULL AND "role" = 'USER' ELSE "claimedById" IS NULL END);

-- The guest whose video the confirmed address brings along.
ALTER TABLE "email_verifications" ADD COLUMN "guestId" TEXT;

CREATE INDEX "email_verifications_guestId_idx" ON "email_verifications"("guestId");
