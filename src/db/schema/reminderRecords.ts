import { pgTable, uuid, varchar, text, integer, timestamp, index, uniqueIndex, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const reminderRecords = pgTable(
  "reminder_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceType: varchar("source_type", { length: 20 }).notNull(),
    sourceId: varchar("source_id", { length: 255 }).notNull(),
    occurrenceId: varchar("occurrence_id", { length: 255 }).notNull(),
    scheduledStart: timestamp("scheduled_start", { withTimezone: true }).notNull(),
    offsetMinutes: integer("offset_minutes").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    skippedReason: text("skipped_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_reminder_identity").on(table.sourceType, table.sourceId, table.occurrenceId, table.offsetMinutes),
    index("idx_reminder_due_status").on(table.status, table.dueAt),
    index("idx_reminder_source_occurrence").on(table.sourceType, table.sourceId, table.occurrenceId),
    check("chk_reminder_source_type", sql`${table.sourceType} IN ('regular_service', 'special_event')`),
    check("chk_reminder_status", sql`${table.status} IN ('pending', 'processing', 'sent', 'failed', 'skipped')`),
  ]
);
