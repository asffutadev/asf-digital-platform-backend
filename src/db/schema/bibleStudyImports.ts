import { pgTable, uuid, varchar, text, integer, timestamp, jsonb, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users.js";
import { bibleStudySeries } from "./bibleStudySeries.js";

export const bibleStudyImports = pgTable(
  "bible_study_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    originalFilename: varchar("original_filename", { length: 255 }).notNull(),
    mimeType: varchar("mime_type", { length: 100 }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: varchar("sha256", { length: 64 }).notNull(),
    pageCount: integer("page_count").notNull(),
    extractedPayload: jsonb("extracted_payload").notNull(),
    reviewedPayload: jsonb("reviewed_payload"),
    archiveProvider: varchar("archive_provider", { length: 50 }),
    archivePublicId: varchar("archive_public_id", { length: 500 }),
    archiveUrl: text("archive_url"),
    archiveFormat: varchar("archive_format", { length: 50 }),
    archiveBytes: integer("archive_bytes"),
    status: varchar("status", { length: 50 }).notNull().default("processing"),
    createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "restrict" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    acceptedSeriesId: uuid("accepted_series_id").references(() => bibleStudySeries.id, { onDelete: "set null" }),
    rejectionReason: text("rejection_reason"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("chk_bible_study_import_status", sql`${table.status} IN ('processing','pending_review','accepted','rejected','expired')`),
    index("idx_bible_study_imports_status").on(table.status),
    index("idx_bible_study_imports_sha").on(table.sha256),
  ]
);
