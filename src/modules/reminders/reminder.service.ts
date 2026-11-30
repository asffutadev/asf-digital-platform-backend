import { and, eq, gte, lt, lte, inArray } from "drizzle-orm";
import { DateTime } from "luxon";
import { db, pool } from "../../db/index.js";
import { reminderRecords, events } from "../../db/schema/index.js";
import { env } from "../../config/env.config.js";
import { recurringServices } from "../../config/recurringServices.config.js";
import {
  systemClock,
  lagosNow,
  REGULAR_REMINDER_OFFSETS,
  EVENT_REMINDER_OFFSETS,
  LAGOS_TIMEZONE,
  type Clock,
} from "../../utils/lagosTime.js";
import { createAnnouncement } from "../announcements/announcements.service.js";
import { sendReminderToSubscriptions } from "./push.service.js";

export const REMINDER_CLAIM_LEASE_MS = 60_000;

export async function reconcileReminders(clock: Clock = systemClock) {
  const now = clock.now();
  const horizonDays = env.REMINDER_HORIZON_DAYS;
  const horizon = lagosNow(clock).plus({ days: horizonDays });

  for (const service of recurringServices) {
    if (!service.enabled) continue;
    let cursor = lagosNow(clock).startOf("day");
    while (cursor <= horizon) {
      if (cursor.weekday % 7 === service.dayOfWeek) {
        const [hour, minute] = service.time.split(":").map(Number);
        const start = cursor.set({ hour, minute, second: 0, millisecond: 0 });
        if (start.toMillis() >= now.getTime()) {
          const occurrenceId = start.toUTC().toISO({ suppressMilliseconds: true })!;
          for (const offset of REGULAR_REMINDER_OFFSETS) {
            await db.insert(reminderRecords).values({
              sourceType: "regular_service",
              sourceId: service.id,
              occurrenceId,
              scheduledStart: start.toUTC().toJSDate(),
              offsetMinutes: offset,
              dueAt: start.minus({ minutes: offset }).toUTC().toJSDate(),
            }).onConflictDoNothing();
          }
        }
      }
      cursor = cursor.plus({ days: 1 }).startOf("day");
    }
  }

  const eligibleEvents = await db
    .select({ id: events.id, startTime: events.startTime, status: events.status })
    .from(events)
    .where(and(
      eq(events.status, "Active"),
      gte(events.startTime, now),
      lte(events.startTime, horizon.toUTC().toJSDate())
    ));

  for (const event of eligibleEvents) {
    const start = DateTime.fromJSDate(event.startTime, { zone: "utc" }).setZone(LAGOS_TIMEZONE);
    const occurrenceId = start.toUTC().toISO({ suppressMilliseconds: true })!;
    for (const offset of EVENT_REMINDER_OFFSETS) {
      await db.insert(reminderRecords).values({
        sourceType: "special_event",
        sourceId: event.id,
        occurrenceId,
        scheduledStart: start.toUTC().toJSDate(),
        offsetMinutes: offset,
        dueAt: start.minus({ minutes: offset }).toUTC().toJSDate(),
      }).onConflictDoNothing();
    }
  }

  const recurringById = new Map(recurringServices.map((service) => [service.id, service]));
  const recurringRows = await db
    .select({ id: reminderRecords.id, sourceId: reminderRecords.sourceId, occurrenceId: reminderRecords.occurrenceId })
    .from(reminderRecords)
    .where(and(
      eq(reminderRecords.sourceType, "regular_service"),
      inArray(reminderRecords.status, ["pending", "processing", "failed"])
    ));
  for (const reminder of recurringRows) {
    const service = recurringById.get(reminder.sourceId);
    const occurrence = DateTime.fromISO(reminder.occurrenceId, { zone: "utc" }).setZone(LAGOS_TIMEZONE);
    const scheduleMatches = Boolean(
      service?.enabled &&
      occurrence.isValid &&
      occurrence.weekday % 7 === service.dayOfWeek &&
      occurrence.toFormat("HH:mm") === service.time
    );
    if (!scheduleMatches) {
      await db.update(reminderRecords).set({
        status: "skipped",
        skippedReason: "recurring service schedule changed or disabled",
        claimedAt: null,
        updatedAt: now,
      }).where(and(
        eq(reminderRecords.id, reminder.id),
        inArray(reminderRecords.status, ["pending", "processing", "failed"])
      ));
    }
  }

  // Reconcile reschedules/cancellations without removing reminder history.
  const [eventRows, eventReminders] = await Promise.all([
    db.select({ id: events.id, startTime: events.startTime, status: events.status }).from(events),
    db.select({
      id: reminderRecords.id,
      sourceId: reminderRecords.sourceId,
      occurrenceId: reminderRecords.occurrenceId,
    }).from(reminderRecords).where(and(
      eq(reminderRecords.sourceType, "special_event"),
      inArray(reminderRecords.status, ["pending", "processing", "failed"])
    )),
  ]);
  const eventsById = new Map(eventRows.map((event) => [event.id, event]));
  for (const reminder of eventReminders) {
    const event = eventsById.get(reminder.sourceId);
    const validStart = event?.status === "Active"
      ? DateTime.fromJSDate(event.startTime, { zone: "utc" }).toUTC().toISO({ suppressMilliseconds: true })
      : null;
    if (!event || event.status !== "Active" || reminder.occurrenceId !== validStart) {
      await db.update(reminderRecords).set({
        status: "skipped",
        skippedReason: !event || event.status !== "Active" ? "event is no longer active" : "event rescheduled",
        claimedAt: null,
        updatedAt: now,
      }).where(and(
        eq(reminderRecords.id, reminder.id),
        inArray(reminderRecords.status, ["pending", "processing", "failed"])
      ));
    }
  }
}

export async function recoverExpiredReminders(clock: Clock = systemClock) {
  const now = clock.now();
  const recoveryWindowMs = env.REMINDER_RECOVERY_WINDOW_MINUTES * 60_000;
  const expiredCutoff = new Date(now.getTime() - recoveryWindowMs);

  await db
    .update(reminderRecords)
    .set({ status: "pending", claimedAt: null, updatedAt: now })
    .where(and(
      eq(reminderRecords.status, "processing"),
      lte(reminderRecords.claimedAt, new Date(now.getTime() - Math.min(REMINDER_CLAIM_LEASE_MS, recoveryWindowMs)))
    ));

  await db
    .update(reminderRecords)
    .set({ status: "skipped", skippedReason: "expired outside recovery window", updatedAt: now })
    .where(and(
      inArray(reminderRecords.status, ["pending", "failed"]),
      lt(reminderRecords.dueAt, expiredCutoff)
    ));
}

export async function claimDueReminder(clock: Clock = systemClock): Promise<string | null> {
  const now = clock.now();
  const earliest = new Date(now.getTime() - env.REMINDER_RECOVERY_WINDOW_MINUTES * 60_000);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `SELECT id FROM reminder_records
       WHERE status IN ('pending', 'failed')
         AND due_at <= $1 AND due_at >= $2 AND attempts < 3
       ORDER BY due_at ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED`,
      [now, earliest]
    );
    if (!result.rows.length) {
      await client.query("COMMIT");
      return null;
    }
    const id = result.rows[0].id as string;
    await client.query(
      `UPDATE reminder_records
       SET status = 'processing', claimed_at = $1, attempts = attempts + 1, updated_at = $1
       WHERE id = $2`,
      [now, id]
    );
    await client.query("COMMIT");
    return id;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function processDueReminders(clock: Clock = systemClock) {
  await reconcileReminders(clock);
  await recoverExpiredReminders(clock);
  let processed = 0;
  while (processed < 25) {
    const id = await claimDueReminder(clock);
    if (!id) break;
    processed += 1;
    const [reminder] = await db.select().from(reminderRecords).where(and(
      eq(reminderRecords.id, id),
      eq(reminderRecords.status, "processing")
    )).limit(1);
    if (!reminder) continue;
    try {
      let isCurrent = false;
      if (reminder.sourceType === "regular_service") {
        const service = recurringServices.find((item) => item.id === reminder.sourceId && item.enabled);
        const occurrence = DateTime.fromISO(reminder.occurrenceId, { zone: "utc" }).setZone(LAGOS_TIMEZONE);
        isCurrent = Boolean(
          service &&
          occurrence.isValid &&
          occurrence.weekday % 7 === service.dayOfWeek &&
          occurrence.toFormat("HH:mm") === service.time
        );
      } else {
        const [event] = await db.select({ startTime: events.startTime, status: events.status })
          .from(events)
          .where(eq(events.id, reminder.sourceId))
          .limit(1);
        isCurrent = Boolean(
          event?.status === "Active" &&
          DateTime.fromJSDate(event.startTime, { zone: "utc" }).toUTC().toISO({ suppressMilliseconds: true }) === reminder.occurrenceId
        );
      }
      if (!isCurrent) {
        await db.update(reminderRecords).set({
          status: "skipped",
          skippedReason: "source schedule is no longer current",
          claimedAt: null,
          updatedAt: clock.now(),
        }).where(and(eq(reminderRecords.id, id), eq(reminderRecords.status, "processing")));
        continue;
      }
      const [stillProcessing] = await db.select({ id: reminderRecords.id })
        .from(reminderRecords)
        .where(and(eq(reminderRecords.id, id), eq(reminderRecords.status, "processing")))
        .limit(1);
      if (!stillProcessing) continue;
      await createAnnouncement({
        title: reminder.sourceType === "regular_service"
          ? "Church Service Starting Soon"
          : "Church Programme Starting Soon",
        message: reminder.offsetMinutes === 0
          ? "The scheduled service or programme has started."
          : `The scheduled service or programme starts in ${reminder.offsetMinutes} minutes.`,
        category: "Urgent",
        priority: "Urgent",
        isUrgent: true,
        isPublic: false,
        attachmentAssetIds: [],
        audience: { gender: [], subgroups: [], levels: [] },
      }, null, reminder.id);
      await sendReminderToSubscriptions(reminder);
      await db.update(reminderRecords).set({
        status: "sent",
        sentAt: clock.now(),
        claimedAt: null,
        lastError: null,
        updatedAt: clock.now(),
      }).where(and(eq(reminderRecords.id, id), eq(reminderRecords.status, "processing")));
    } catch (error) {
      await db.update(reminderRecords).set({
        status: "failed",
        claimedAt: null,
        lastError: error instanceof Error ? error.message.slice(0, 1000) : "push delivery failed",
        updatedAt: clock.now(),
      }).where(and(eq(reminderRecords.id, id), eq(reminderRecords.status, "processing")));
    }
  }
  return processed;
}
