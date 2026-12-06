import { pgTable, uuid, varchar, text, timestamp, index, check, boolean, jsonb } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users.js";
import { mediaAssets } from "./mediaAssets.js";

export type EventAudience = {
  memberOnly?: boolean;
  executiveOnly?: boolean;
  restricted?: boolean;
  gender?: string[];
  subgroups?: string[];
  levels?: string[];
};

export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: varchar("title", { length: 255 }).notNull(),
    category: varchar("category", { length: 50 }).notNull().default("Fellowship"),
    description: text("description"),
    location: varchar("location", { length: 255 }),
    startTime: timestamp("start_time", { withTimezone: true }).notNull(),
    endTime: timestamp("end_time", { withTimezone: true }),
    speaker: varchar("speaker", { length: 255 }),
    speakerRole: varchar("speaker_role", { length: 255 }),
    mode: varchar("mode", { length: 20 }).notNull().default("In-Person"),
    theme: varchar("theme", { length: 255 }),
    imageUrl: text("image_url"),
    imageAssetId: uuid("image_asset_id").references(() => mediaAssets.id, { onDelete: "set null" }),
    status: varchar("status", { length: 20 }).notNull().default("Draft"),
    isPublic: boolean("is_public").notNull().default(false),
    isFeatured: boolean("is_featured").notNull().default(false),
    audience: jsonb("audience").$type<EventAudience>().notNull().default({
      memberOnly: false,
      executiveOnly: false,
      restricted: false,
      gender: [],
      subgroups: [],
      levels: [],
    }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_events_start_time").on(table.startTime),
    index("idx_events_status").on(table.status),
    index("idx_events_status_start_time").on(table.status, table.startTime),
    check("chk_events_status", sql`${table.status} IN ('Draft', 'Active', 'Cancelled')`),
    check("chk_events_mode", sql`${table.mode} IN ('In-Person', 'Online / Zoom', 'Hybrid')`),
    check(
      "chk_events_category",
      sql`${table.category} IN ('Bible Study', 'Prayer', 'Worship', 'Outreach', 'Fellowship', 'Special Program', 'Administrative')`
    ),
  ]
);