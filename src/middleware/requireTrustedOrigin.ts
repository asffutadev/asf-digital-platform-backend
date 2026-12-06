import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.config.js";
import { AppError } from "../errors/appError.js";

export function requireTrustedOrigin(req: Request, _res: Response, next: NextFunction) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    return next();
  }

  const source = req.get("origin") ?? req.get("referer");
  if (!source) {
    return next();
  }

  try {
    if (new URL(source).origin !== new URL(env.FRONTEND_URL).origin) {
      throw new Error("untrusted origin");
    }
  } catch {
    return next(AppError.forbidden("Request origin is not allowed", "CSRF_ORIGIN_REJECTED"));
  }

  return next();
}
