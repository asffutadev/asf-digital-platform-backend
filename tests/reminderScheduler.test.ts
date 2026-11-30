import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import {
  buildLagosServiceStart,
  lagosNow,
  reminderRecoveryState,
  REGULAR_REMINDER_OFFSETS,
  EVENT_REMINDER_OFFSETS,
  LAGOS_TIMEZONE,
  type Clock,
} from "../src/utils/lagosTime.js";
import { recurringServices } from "../src/config/recurringServices.config.js";
import { reminderWorkerCronExpression } from "../src/jobs/announcementScheduler.js";

describe("Lagos reminder scheduling", () => {
  it("calculates Tuesday 18:00 Lagos and its UTC instant", () => {
    const now = new Date("2026-11-24T10:00:00.000Z");
    const start = buildLagosServiceStart(now, 2, "18:00");
    const lagos = DateTime.fromJSDate(start, { zone: "utc" }).setZone(LAGOS_TIMEZONE);
    expect(lagos.toFormat("yyyy-MM-dd HH:mm")).toBe("2026-11-24 18:00");
    expect(lagos.offset).toBe(60);
    expect(start.toISOString()).toBe("2026-11-24T17:00:00.000Z");
  });

  it("calculates Thursday 18:00 and Sunday 08:00 Lagos", () => {
    const now = new Date("2026-11-23T10:00:00.000Z");
    expect(buildLagosServiceStart(now, 4, "18:00").toISOString()).toBe("2026-11-26T17:00:00.000Z");
    expect(buildLagosServiceStart(now, 0, "08:00").toISOString()).toBe("2026-11-29T07:00:00.000Z");
  });

  it("uses Lagos weekday and does not depend on process timezone", () => {
    const fakeClock: Clock = { now: () => new Date("2026-11-24T16:59:00.000Z") };
    const lagos = lagosNow(fakeClock);
    expect(lagos.toFormat("cccc HH:mm")).toBe("Tuesday 17:59");
    expect(lagos.offset).toBe(60);
  });

  it("provides all regular and event offsets", () => {
    expect([...REGULAR_REMINDER_OFFSETS]).toEqual([30, 10, 5, 0]);
    expect([...EVENT_REMINDER_OFFSETS]).toEqual([50, 40, 30, 0]);
  });

  it("has the approved recurring service configuration", () => {
    expect(recurringServices.map((item) => [item.name, item.dayOfWeek, item.time])).toEqual([
      ["Sunday Service", 0, "08:00"],
      ["Tuesday Bible Study", 2, "18:00"],
      ["Thursday Prayer Meeting", 4, "18:00"],
    ]);
  });

  it("maps the configured worker interval to the same cron cadence", () => {
    expect(reminderWorkerCronExpression(15)).toBe("*/15 * * * * *");
    expect(reminderWorkerCronExpression(60)).toBe("* * * * *");
    expect(() => reminderWorkerCronExpression(61)).toThrow(RangeError);
  });

  it("applies the exact five-minute recovery boundary", () => {
    const due = new Date("2026-11-24T17:30:00.000Z");
    expect(reminderRecoveryState(due, new Date("2026-11-24T17:30:00.000Z"))).toBe("eligible");
    expect(reminderRecoveryState(due, new Date("2026-11-24T17:35:00.000Z"))).toBe("eligible");
    expect(reminderRecoveryState(due, new Date("2026-11-24T17:35:00.001Z"))).toBe("expired");
    expect(reminderRecoveryState(due, new Date("2026-11-24T17:29:59.999Z"))).toBe("future");
  });
});
