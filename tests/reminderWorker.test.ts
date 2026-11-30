import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  selectResults: [] as unknown[][],
  insertResults: [] as unknown[][],
  updates: [] as unknown[],
  poolResults: [] as unknown[][],
  selectCount: 0,
  updateCount: 0,
  insertCount: 0,
  claimSql: [] as string[],
  claimParams: [] as unknown[][],
  updateSets: [] as unknown[],
  clientQuery: vi.fn(),
  connect: vi.fn(),
  createAnnouncement: vi.fn(),
  sendReminder: vi.fn(),
}));

vi.mock("../src/db/index.js", () => {
  const makeBuilder = (rows: unknown[]) => {
    const builder: any = {
      from: () => builder,
      values: () => builder,
      onConflictDoNothing: () => builder,
      set: (value: unknown) => {
        mocks.updateSets.push(value);
        return builder;
      },
      where: () => builder,
      limit: () => builder,
      returning: () => Promise.resolve(rows),
      then: (resolve: (value: unknown[]) => unknown, reject: (error: unknown) => unknown) =>
        Promise.resolve(rows).then(resolve, reject),
    };
    return builder;
  };
  mocks.clientQuery.mockImplementation(async (sql: string, params: unknown[]) => {
    if (sql.includes("SELECT id FROM reminder_records")) {
      mocks.claimSql.push(sql);
      mocks.claimParams.push(params);
      return { rows: mocks.poolResults.shift() ?? [] };
    }
    return { rows: [] };
  });
  mocks.connect.mockResolvedValue({
    query: mocks.clientQuery,
    release: vi.fn(),
  });
  return {
    db: {
      select: vi.fn(() => makeBuilder(mocks.selectResults.shift() ?? [])),
      insert: vi.fn(() => makeBuilder(mocks.insertResults.shift() ?? [])),
      update: vi.fn(() => {
        mocks.updateCount += 1;
        return makeBuilder([]);
      }),
    },
    pool: { connect: mocks.connect },
  };
});

vi.mock("../src/config/env.config.js", () => ({
  env: {
    REMINDER_HORIZON_DAYS: 14,
    REMINDER_RECOVERY_WINDOW_MINUTES: 5,
  },
}));
vi.mock("../src/modules/announcements/announcements.service.js", () => ({
  createAnnouncement: mocks.createAnnouncement,
}));
vi.mock("../src/modules/reminders/push.service.js", () => ({
  sendReminderToSubscriptions: mocks.sendReminder,
}));

import {
  claimDueReminder,
  processDueReminders,
  reconcileReminders,
  recoverExpiredReminders,
} from "../src/modules/reminders/reminder.service.js";

describe("reminder worker recovery and reconciliation", () => {
  beforeEach(() => {
    mocks.selectResults = [];
    mocks.insertResults = [];
    mocks.poolResults = [];
    mocks.claimSql = [];
    mocks.claimParams = [];
    mocks.updateSets = [];
    mocks.updateCount = 0;
    mocks.clientQuery.mockClear();
    mocks.connect.mockClear();
    mocks.createAnnouncement.mockReset();
    mocks.sendReminder.mockReset();
  });

  it("reclaims a reminder after a worker crashes immediately after claiming it", async () => {
    const claimedAt = new Date("2026-11-24T17:31:00.000Z");
    const recoveredAt = new Date(claimedAt.getTime() + 60_000);
    mocks.poolResults = [[{ id: "crashed-claim" }]];
    await expect(claimDueReminder({ now: () => claimedAt })).resolves.toBe("crashed-claim");

    await recoverExpiredReminders({ now: () => recoveredAt });
    expect(mocks.updateSets[0]).toMatchObject({ status: "pending", claimedAt: null });

    mocks.poolResults = [[{ id: "crashed-claim" }]];
    await expect(claimDueReminder({ now: () => recoveredAt })).resolves.toBe("crashed-claim");
    expect(mocks.claimSql[0]).toContain("FOR UPDATE SKIP LOCKED");
    expect(mocks.claimSql[0]).toContain("due_at >= $2");
    expect(mocks.claimParams[1][1]).toEqual(new Date(recoveredAt.getTime() - 5 * 60_000));
  });

  it("only lets one concurrent claim query return the same due reminder", async () => {
    mocks.poolResults = [[{ id: "one-reminder" }], []];
    const claims = await Promise.all([
      claimDueReminder({ now: () => new Date("2026-11-24T17:31:00.000Z") }),
      claimDueReminder({ now: () => new Date("2026-11-24T17:31:00.000Z") }),
    ]);
    expect(claims.filter(Boolean)).toEqual(["one-reminder"]);
    expect(mocks.claimSql).toHaveLength(2);
    expect(mocks.claimSql.every((query) => query.includes("SKIP LOCKED"))).toBe(true);
  });

  it("marks cancelled and rescheduled event reminders skipped without deleting history", async () => {
    const cancelledStart = new Date("2026-12-01T10:00:00.000Z");
    const rescheduledStart = new Date("2026-12-02T10:00:00.000Z");
    const oldOccurrence = "2026-12-01T10:00:00Z";
    mocks.selectResults = [
      [],
      [],
      [
        { id: "cancelled-event", status: "Cancelled", startTime: cancelledStart },
        { id: "rescheduled-event", status: "Active", startTime: rescheduledStart },
      ],
      [
        { id: "cancelled-reminder", sourceId: "cancelled-event", occurrenceId: oldOccurrence },
        { id: "rescheduled-reminder", sourceId: "rescheduled-event", occurrenceId: oldOccurrence },
        { id: "deleted-event-reminder", sourceId: "deleted-event", occurrenceId: oldOccurrence },
      ],
    ];

    await reconcileReminders({ now: () => new Date("2026-11-24T17:00:00.000Z") });

    expect(mocks.updateSets).toEqual(expect.arrayContaining([
      expect.objectContaining({ status: "skipped", skippedReason: "event is no longer active" }),
      expect.objectContaining({ status: "skipped", skippedReason: "event rescheduled" }),
    ]));
    expect(mocks.updateSets.filter((value: any) => value.skippedReason === "event is no longer active")).toHaveLength(2);
    expect(mocks.updateCount).toBe(3);
  });

  it("preserves sent event history during lifecycle reconciliation", async () => {
    mocks.selectResults = [
      [],
      [],
      [{ id: "sent-event", status: "Cancelled", startTime: new Date("2026-12-01T10:00:00.000Z") }],
      [],
    ];
    await reconcileReminders({ now: () => new Date("2026-11-24T17:00:00.000Z") });
    expect(mocks.updateSets).toEqual([]);
  });

  it("does not deliver a claimed reminder after reconciliation has made it obsolete", async () => {
    const reminder = {
      id: "obsolete-claim",
      sourceType: "regular_service",
      sourceId: "sunday-service",
      occurrenceId: "2026-11-29T07:00:00Z",
      offsetMinutes: 5,
      status: "processing",
    };
    mocks.selectResults = [
      [],
      [],
      [],
      [],
      [reminder],
      [],
    ];
    mocks.poolResults = [[{ id: reminder.id }], []];

    await processDueReminders({ now: () => new Date("2026-11-29T06:55:00.000Z") });

    expect(mocks.createAnnouncement).not.toHaveBeenCalled();
    expect(mocks.sendReminder).not.toHaveBeenCalled();
  });
});
