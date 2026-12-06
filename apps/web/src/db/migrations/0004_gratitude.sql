-- Gratitude entry next to the daily reflection. Additive only.
BEGIN;

ALTER TABLE "daily_notes" ADD COLUMN IF NOT EXISTS "gratitude" text;

COMMIT;
