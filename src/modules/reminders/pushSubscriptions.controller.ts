import type { Request, Response, NextFunction } from "express";
import { AppError } from "../../errors/appError.js";
import { sendSuccess } from "../../utils/apiResponse.js";
import { getVapidPublicKey } from "./push.service.js";
import { disablePushSubscriptionsSchema, pushSubscriptionSchema } from "./pushSubscriptions.validation.js";
import * as service from "./pushSubscriptions.service.js";

export async function vapidPublicKey(_req: Request, res: Response) {
  const publicKey = getVapidPublicKey();
  if (!publicKey) {
    return res.status(503).json({
      success: false,
      error: { code: "VAPID_NOT_CONFIGURED", message: "Browser push is not configured" },
    });
  }
  return sendSuccess(res, { publicKey });
}

export async function putSubscription(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw AppError.unauthorized("Not authenticated", "NO_SESSION");
    const parsed = pushSubscriptionSchema.safeParse(req.body);
    if (!parsed.success) throw AppError.badRequest("Invalid push subscription", "INVALID_PUSH_SUBSCRIPTION");
    const row = await service.upsertSubscription(req.user.id, parsed.data);
    return sendSuccess(res, {
      id: row?.id,
      status: row?.status,
      endpoint: row?.endpoint,
    });
  } catch (error) {
    next(error);
  }
}

export async function list(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw AppError.unauthorized("Not authenticated", "NO_SESSION");
    const rows = await service.listSubscriptions(req.user.id);
    return sendSuccess(res, { subscriptions: rows });
  } catch (error) {
    next(error);
  }
}

export async function removeSubscription(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw AppError.unauthorized("Not authenticated", "NO_SESSION");
    const parsed = disablePushSubscriptionsSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw AppError.badRequest("Invalid subscription removal request", "INVALID_PUSH_SUBSCRIPTION");
    const count = await service.disableSubscription(req.user.id, parsed.data.endpoint);
    return sendSuccess(res, { disabled: count });
  } catch (error) {
    next(error);
  }
}
