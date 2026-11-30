import type { Request, Response, NextFunction } from "express";
import { AppError } from "../../errors/appError.js";
import { env } from "../../config/env.config.js";

const allowedOrigins = new Set([
  new URL(env.FRONTEND_URL).origin,
  "http://localhost:3000",
  "http://localhost:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  "http://127.0.0.1:3000",
]);

export function requireTrustedOrigin(req: Request, _res: Response, next: NextFunction) {
  const origin = req.get("origin");
  const referer = req.get("referer");
  let requestOrigin: string | undefined;

  try {
    const source = origin ?? referer;
    if (source) requestOrigin = new URL(source).origin;
  } catch {
    return next(AppError.forbidden("Request origin is not allowed", "CSRF_ORIGIN_REJECTED"));
  }

  if (!requestOrigin || !allowedOrigins.has(requestOrigin)) {
    return next(AppError.forbidden("Request origin is not allowed", "CSRF_ORIGIN_REJECTED"));
  }
  return next();
}
