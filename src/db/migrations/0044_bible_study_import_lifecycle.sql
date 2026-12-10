ALTER TABLE "bible_studies" ADD COLUMN IF NOT EXISTS "nested_study_guide" jsonb DEFAULT '[]'::jsonb NOT NULL;

CREATE TABLE IF NOT EXISTS "bible_study_imports" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "original_filename" varchar(255) NOT NULL,
  "mime_type" varchar(100) NOT NULL,
  "size_bytes" integer NOT NULL,
  "sha256" varchar(64) NOT NULL,
  "page_count" integer NOT NULL,
  "extracted_payload" jsonb NOT NULL,
  "reviewed_payload" jsonb,
  "archive_provider" varchar(50),
  "archive_public_id" varchar(500),
  "archive_url" text,
  "archive_format" varchar(50),
  "archive_bytes" integer,
  "status" varchar(50) DEFAULT 'processing' NOT NULL,
  "created_by" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "reviewed_by" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "reviewed_at" timestamp with time zone,
  "accepted_series_id" uuid REFERENCES "bible_study_series"("id") ON DELETE SET NULL,
  "rejection_reason" text,
  "expires_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_bible_study_import_status" CHECK ("status" IN ('processing','pending_review','accepted','rejected','expired'))
);

CREATE INDEX IF NOT EXISTS "idx_bible_study_imports_status" ON "bible_study_imports" ("status");
CREATE INDEX IF NOT EXISTS "idx_bible_study_imports_sha" ON "bible_study_imports" ("sha256");

ALTER TABLE "bible_study_series" DROP CONSTRAINT IF EXISTS "chk_series_status";
ALTER TABLE "bible_study_series"
  ADD CONSTRAINT "chk_series_status" CHECK ("status" IN ('Draft','Active','Completed','Archived'));
