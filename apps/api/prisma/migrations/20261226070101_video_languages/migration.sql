-- Mashups can be written and spoken in four more languages. The app itself, and the profiles
-- and saved voices that use the same type, stay with English and Amharic.
ALTER TYPE "Language" ADD VALUE IF NOT EXISTS 'om';
ALTER TYPE "Language" ADD VALUE IF NOT EXISTS 'ar';
ALTER TYPE "Language" ADD VALUE IF NOT EXISTS 'fr';
ALTER TYPE "Language" ADD VALUE IF NOT EXISTS 'es';
