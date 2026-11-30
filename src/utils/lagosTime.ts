import { DateTime } from "luxon";

export const LAGOS_TIMEZONE = "Africa/Lagos";
export const REGULAR_REMINDER_OFFSETS = [30, 10, 5, 0] as const;
export const EVENT_REMINDER_OFFSETS = [50, 40, 30, 0] as const;

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

export function lagosNow(clock: Clock = systemClock): DateTime {
  return DateTime.fromJSDate(clock.now(), { zone: "utc" }).setZone(LAGOS_TIMEZONE);
}

export function nextLagosServiceStart(
  from: Date,
  dayOfWeek: number,
  time: string,
  timezone = LAGOS_TIMEZONE
): DateTime {
  const [hour, minute] = time.split(":").map(Number);
  let cursor = DateTime.fromJSDate(from, { zone: "utc" }).setZone(timezone).startOf("day");

  for (let day = 0; day < 8; day += 1) {
    const candidate = cursor.plus({ days: day }).set({
      hour,
      minute,
      second: 0,
      millisecond: 0,
    });
    const candidateJsDay = candidate.weekday % 7;
    if (candidateJsDay === dayOfWeek && candidate.toMillis() >= from.getTime()) {
      return candidate;
    }
  }

  throw new Error("Unable to calculate Lagos service occurrence");
}

export function buildLagosServiceStart(
  from: Date,
  dayOfWeek: number,
  time: string
): Date {
  return nextLagosServiceStart(from, dayOfWeek, time).toJSDate();
}

export function reminderRecoveryState(dueAt: Date, now: Date, windowMinutes = 5) {
  const lateness = now.getTime() - dueAt.getTime();
  if (lateness < 0) return "future";
  if (lateness <= windowMinutes * 60_000) return "eligible";
  return "expired";
}
