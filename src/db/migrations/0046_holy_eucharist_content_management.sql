CREATE TABLE "holy_eucharist_documents" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" varchar(100) NOT NULL UNIQUE,
  "title" varchar(255) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "holy_eucharist_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "document_id" uuid NOT NULL REFERENCES "holy_eucharist_documents"("id") ON DELETE RESTRICT,
  "version" integer NOT NULL,
  "status" varchar(20) DEFAULT 'draft' NOT NULL,
  "content" jsonb NOT NULL,
  "extraction_warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "original_pdf_asset_id" uuid NOT NULL REFERENCES "media_assets"("id") ON DELETE RESTRICT,
  "sha256" varchar(64) NOT NULL,
  "page_count" integer NOT NULL,
  "created_by" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "approved_by" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "approved_at" timestamp with time zone,
  "published_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_holy_eucharist_version_status" CHECK ("status" IN ('draft', 'approved', 'published', 'archived')),
  CONSTRAINT "chk_holy_eucharist_version_number" CHECK ("version" > 0),
  CONSTRAINT "chk_holy_eucharist_page_count" CHECK ("page_count" > 0)
);

CREATE UNIQUE INDEX "uq_holy_eucharist_document_version"
  ON "holy_eucharist_versions" ("document_id", "version");
CREATE UNIQUE INDEX "uq_holy_eucharist_single_published_version"
  ON "holy_eucharist_versions" ("document_id")
  WHERE "status" = 'published';

CREATE TABLE "holy_eucharist_activation" (
  "id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
  "enabled_at" timestamp with time zone,
  "expires_at" timestamp with time zone,
  "disabled_at" timestamp with time zone,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_holy_eucharist_activation_singleton" CHECK ("id" = 1),
  CONSTRAINT "chk_holy_eucharist_activation_window"
    CHECK (("enabled_at" IS NULL AND "expires_at" IS NULL) OR ("enabled_at" IS NOT NULL AND "expires_at" > "enabled_at"))
);
