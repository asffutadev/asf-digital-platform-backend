import cron from "node-cron";
import { env } from "../config/env.config.js";
import { processDueReminders, reconcileReminders } from "../modules/reminders/reminder.service.js";
import { logSystemEvent } from "../utils/systemEventLogger.js";

export let lastSchedulerRunAt: Date | null = null;

export function reminderWorkerCronExpression(intervalSeconds: number) {
  if (!Number.isInteger(intervalSeconds) || intervalSeconds < 1 || intervalSeconds > 60) {
    throw new RangeError("REMINDER_WORKER_INTERVAL_SECONDS must be between 1 and 60");
  }
  return intervalSeconds < 60 ? `*/${intervalSeconds} * * * * *` : "* * * * *";
}

export function startAnnouncementScheduler() {
  const run = async () => {
    lastSchedulerRunAt = new Date();
    try {
      await reconcileReminders();
      const processed = await processDueReminders();
      if (processed > 0) {
        await logSystemEvent({
          component: "Reminder Worker",
          severity: "Success",
          event: "Reminder batch processed",
          message: `${processed} due reminder(s) processed`,
        });
      }
    } catch (error) {
      await logSystemEvent({
        component: "Reminder Worker",
        severity: "Error",
        event: "Reminder worker failed",
        message: error instanceof Error ? error.message.slice(0, 500) : "Unknown reminder worker error",
      });
    }
  };

  const cronExpression = reminderWorkerCronExpression(env.REMINDER_WORKER_INTERVAL_SECONDS);
  cron.schedule(cronExpression, run, { timezone: "Africa/Lagos" });
  void run();

  console.log("Announcement scheduler started");
}