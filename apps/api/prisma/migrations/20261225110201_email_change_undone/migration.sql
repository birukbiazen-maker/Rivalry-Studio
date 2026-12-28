-- "undone": the old address took a confirmed change back.
ALTER TABLE "email_changes" DROP CONSTRAINT "email_changes_outcome_check";
ALTER TABLE "email_changes" ADD CONSTRAINT "email_changes_outcome_check" CHECK ("outcome" IS NULL OR "outcome" IN ('confirmed', 'cancelled', 'superseded', 'unavailable', 'undone'));
