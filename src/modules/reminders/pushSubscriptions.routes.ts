import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth.js";
import { requireTrustedOrigin } from "./pushSubscriptionCsrf.js";
import { vapidPublicKey, putSubscription, list, removeSubscription } from "./pushSubscriptions.controller.js";

export const pushSubscriptionsRouter = Router();

pushSubscriptionsRouter.get("/vapid-public-key", vapidPublicKey);
pushSubscriptionsRouter.put("/", requireAuth, requireTrustedOrigin, putSubscription);
pushSubscriptionsRouter.get("/", requireAuth, list);
pushSubscriptionsRouter.delete("/", requireAuth, requireTrustedOrigin, removeSubscription);
