import { z } from "zod";
import "dotenv/config";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(4000),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DATABASE_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(30000),
  DATABASE_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(5000),

  APP_BASE_URL: z.string().url(),
  FRONTEND_URL: z.string().url(),

  MAIL_FROM_ADDRESS: z.string().email(),
  MAILER_API_KEY: z.string().optional(),

  MEDIA_STORAGE_KEY: z.string().optional(),
  MEDIA_STORAGE_SECRET: z.string().optional(),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  CLOUDINARY_FOLDER: z.string().trim().min(1).default("asf/bible-studies/pending"),
  BIBLE_STUDY_IMPORT_RETENTION_DAYS: z.coerce.number().int().positive().default(7),

  COOKIE_SECRET: z.string().min(16, "COOKIE_SECRET must be at least 16 characters"),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),
  REMINDER_HORIZON_DAYS: z.coerce.number().int().positive().default(14),
  REMINDER_RECOVERY_WINDOW_MINUTES: z.coerce.number().int().nonnegative().default(5),
  REMINDER_WORKER_INTERVAL_SECONDS: z.coerce.number().int().min(1).max(60).default(60),
}).superRefine((value, ctx) => {
  if (value.NODE_ENV === "production" && !value.MAILER_API_KEY) {
    ctx.addIssue({
      code: "custom",
      path: ["MAILER_API_KEY"],
      message: "MAILER_API_KEY is required in production",
    });
  }
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("❌ Invalid environment variables:");
  console.error(parsed.error.flatten().fieldErrors);
  throw new Error("Environment validation failed. Check .env against .env.example.");
}

export const env = parsed.data;