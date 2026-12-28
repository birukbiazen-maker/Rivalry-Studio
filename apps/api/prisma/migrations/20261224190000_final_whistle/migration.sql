-- Match reminders and full-time messages: what each match's fans have been told.
ALTER TABLE "fixtures" ADD COLUMN "awarded" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "remindedFor" TIMESTAMP(3),
ADD COLUMN "resultSentAt" TIMESTAMP(3);
