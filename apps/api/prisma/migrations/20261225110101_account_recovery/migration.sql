-- The old address can take back a change of email that was already confirmed.
ALTER TABLE "email_changes" ADD COLUMN "oldEmail" TEXT, ADD COLUMN "undoTokenHash" TEXT;
CREATE UNIQUE INDEX "email_changes_undoTokenHash_key" ON "email_changes"("undoTokenHash");

-- What was typed at the sign-up a confirmation link belongs to: the link confirms that sign-up,
-- not one that somebody else made with the same address before.
ALTER TABLE "email_verifications" ADD COLUMN "signUp" JSONB;
