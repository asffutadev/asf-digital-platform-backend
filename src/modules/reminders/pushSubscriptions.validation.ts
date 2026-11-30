import { z } from "zod";

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2048),
  keys: z.object({
    p256dh: z.string().min(20).max(512),
    auth: z.string().min(10).max(256),
  }),
  deviceLabel: z.string().trim().max(100).optional(),
});

export const disablePushSubscriptionsSchema = z.object({
  endpoint: z.string().url().max(2048).optional(),
}).strict();

export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;
