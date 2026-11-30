import { pgTable, uuid, text, varchar, timestamp, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users.js";

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    deviceLabel: varchar("device_label", { length: 100 }),
    lastSuccessfulDeliveryAt: timestamp("last_successful_delivery_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_push_subscriptions_user_status").on(table.userId, table.status),
    check("chk_push_subscription_status", sql`${table.status} IN ('active', 'disabled', 'invalid')`),
  ]
);
