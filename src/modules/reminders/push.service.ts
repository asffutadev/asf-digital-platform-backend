import webpush from "web-push";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { pushSubscriptions, reminderRecords } from "../../db/schema/index.js";
import { env } from "../../config/env.config.js";

export function validateAndConfigureVapid() {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return false;
  webpush.setVapidDetails(
    env.VAPID_SUBJECT || "mailto:admin@localhost",
    env.VAPID_PUBLIC_KEY,
    env.VAPID_PRIVATE_KEY
  );
  return true;
}

export function getVapidPublicKey() {
  return env.VAPID_PUBLIC_KEY ?? null;
}

function safeDestination(sourceType: string, sourceId: string) {
  if (sourceType === "special_event") return `/events/${sourceId}`;
  return "/events/schedule";
}

export async function sendReminderToSubscriptions(reminder: typeof reminderRecords.$inferSelect) {
  if (!validateAndConfigureVapid()) return { configured: false, sent: 0 };

  const subscriptions = await db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.status, "active"));

  let sent = 0;
  for (const subscription of subscriptions) {
    const body = reminder.offsetMinutes === 0
      ? "The scheduled service or programme has started."
      : `Starts in ${reminder.offsetMinutes} minutes.`;
    try {
      await webpush.sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        },
        JSON.stringify({
          title: reminder.sourceType === "regular_service" ? "Church Service" : "Church Programme",
          body,
          icon: "/icons/icon-192.png",
          badge: "/icons/icon-192.png",
          tag: `${reminder.sourceType}:${reminder.sourceId}:${reminder.occurrenceId}:${reminder.offsetMinutes}`,
          url: safeDestination(reminder.sourceType, reminder.sourceId),
        }),
        { TTL: 300 }
      );
      sent += 1;
      await db.update(pushSubscriptions).set({
        lastSuccessfulDeliveryAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(pushSubscriptions.id, subscription.id));
    } catch (error: any) {
      const statusCode = error?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await db.update(pushSubscriptions).set({
          status: "invalid",
          updatedAt: new Date(),
        }).where(eq(pushSubscriptions.id, subscription.id));
        continue;
      }
      throw error;
    }
  }
  return { configured: true, sent };
}
