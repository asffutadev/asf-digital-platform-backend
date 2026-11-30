import { and, eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { pushSubscriptions } from "../../db/schema/index.js";
import { AppError } from "../../errors/appError.js";
import type { PushSubscriptionInput } from "./pushSubscriptions.validation.js";

export async function upsertSubscription(userId: string, input: PushSubscriptionInput) {
  const [row] = await db
    .insert(pushSubscriptions)
    .values({
      userId,
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      deviceLabel: input.deviceLabel ?? null,
      status: "active",
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: {
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        deviceLabel: input.deviceLabel ?? null,
        status: "active",
        updatedAt: new Date(),
      },
      setWhere: eq(pushSubscriptions.userId, userId),
    })
    .returning();
  if (!row) {
    throw AppError.conflict("This browser subscription is already registered to another account", "SUBSCRIPTION_OWNED_BY_ANOTHER_USER");
  }
  return row ?? null;
}

export async function listSubscriptions(userId: string) {
  return db.select({
    id: pushSubscriptions.id,
    endpoint: pushSubscriptions.endpoint,
    status: pushSubscriptions.status,
    deviceLabel: pushSubscriptions.deviceLabel,
    lastSuccessfulDeliveryAt: pushSubscriptions.lastSuccessfulDeliveryAt,
    createdAt: pushSubscriptions.createdAt,
    updatedAt: pushSubscriptions.updatedAt,
  }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
}

export async function disableSubscription(userId: string, endpoint?: string) {
  const conditions = [eq(pushSubscriptions.userId, userId)];
  if (endpoint) conditions.push(eq(pushSubscriptions.endpoint, endpoint));
  const result = await db
    .update(pushSubscriptions)
    .set({ status: "disabled", updatedAt: new Date() })
    .where(and(...conditions))
    .returning({ id: pushSubscriptions.id });
  return result.length;
}
