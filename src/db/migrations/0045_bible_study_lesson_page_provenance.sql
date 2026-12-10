ALTER TABLE "bible_studies"
  ADD COLUMN IF NOT EXISTS "source_page_range" jsonb;
