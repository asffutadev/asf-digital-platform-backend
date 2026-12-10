import { sql } from "drizzle-orm";
import {
  check,
  integer,
  jsonb,
  pgTable,
  smallint,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { mediaAssets } from "./mediaAssets.js";
import { users } from "./users.js";
import type { HolyEucharistContent } from "../../types/holyEucharist.js";

export const holyEucharistDocuments = pgTable(
  "holy_eucharist_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: varchar("slug", { length: 100 }).notNull().unique(),
    title: varchar("title", { length: 255 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

export const holyEucharistVersions = pgTable(
  "holy_eucharist_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => holyEucharistDocuments.id, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    status: varchar("status", { length: 20 }).$type<"draft" | "approved" | "published" | "archived">().notNull().default("draft"),
    content: jsonb("content").$type<HolyEucharistContent>().notNull(),
    extractionWarnings: jsonb("extraction_warnings").$type<string[]>().notNull().default([]),
    originalPdfAssetId: uuid("original_pdf_asset_id")
      .notNull()
      .references(() => mediaAssets.id, { onDelete: "restrict" }),
    sha256: varchar("sha256", { length: 64 }).notNull(),
    pageCount: integer("page_count").notNull(),
    createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
    approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "restrict" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("chk_holy_eucharist_version_status", sql`${table.status} IN ('draft', 'approved', 'published', 'archived')`),
    check("chk_holy_eucharist_version_number", sql`${table.version} > 0`),
    check("chk_holy_eucharist_page_count", sql`${table.pageCount} > 0`),
    uniqueIndex("uq_holy_eucharist_document_version").on(table.documentId, table.version),
    uniqueIndex("uq_holy_eucharist_single_published_version")
      .on(table.documentId)
      .where(sql`${table.status} = 'published'`),
  ],
);

export const holyEucharistActivation = pgTable(
  "holy_eucharist_activation",
  {
    id: smallint("id").primaryKey().default(1),
    enabledAt: timestamp("enabled_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "restrict" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("chk_holy_eucharist_activation_singleton", sql`${table.id} = 1`),
    check(
      "chk_holy_eucharist_activation_window",
      sql`(${table.enabledAt} IS NULL AND ${table.expiresAt} IS NULL) OR (${table.enabledAt} IS NOT NULL AND ${table.expiresAt} > ${table.enabledAt})`,
    ),
  ],
);
