import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  insertResults: [] as unknown[][],
  selectResults: [] as unknown[][],
  insertedValues: [] as unknown[],
  conflictTargets: [] as unknown[],
}));

vi.mock("../src/db/index.js", () => {
  const makeBuilder = (rows: unknown[]) => {
    const builder: any = {
      values: (value: unknown) => {
        mocks.insertedValues.push(value);
        return builder;
      },
      onConflictDoNothing: (input: unknown) => {
        mocks.conflictTargets.push(input);
        return builder;
      },
      from: () => builder,
      leftJoin: () => builder,
      where: () => builder,
      limit: () => builder,
      returning: () => Promise.resolve(rows),
      then: (resolve: (value: unknown[]) => unknown, reject: (error: unknown) => unknown) =>
        Promise.resolve(rows).then(resolve, reject),
    };
    return builder;
  };
  return {
    db: {
      insert: vi.fn(() => makeBuilder(mocks.insertResults.shift() ?? [])),
      select: vi.fn(() => makeBuilder(mocks.selectResults.shift() ?? [])),
    },
  };
});

import { createAnnouncement } from "../src/modules/announcements/announcements.repository.js";

describe("reminder announcement idempotency", () => {
  beforeEach(() => {
    mocks.insertResults = [];
    mocks.selectResults = [];
    mocks.insertedValues = [];
    mocks.conflictTargets = [];
  });

  it("returns the existing announcement when a failed-push reminder is retried", async () => {
    const announcement = { id: "announcement-1", reminderRecordId: "reminder-1" };
    const joinedRow = { announcement, imageAssetUrl: null };
    mocks.insertResults = [[{ id: "announcement-1" }], []];
    mocks.selectResults = [
      [joinedRow],
      [{ id: "announcement-1" }],
      [joinedRow],
    ];
    const input = {
      title: "Reminder",
      message: "Starting soon",
      category: "Urgent",
      priority: "Urgent",
      isUrgent: true,
      isPublic: false,
      attachmentAssetIds: [],
      audience: { gender: [], subgroups: [], levels: [] },
      reminderRecordId: "reminder-1",
    };

    const first = await createAnnouncement(input as never);
    const retry = await createAnnouncement(input as never);

    expect(first).toEqual(joinedRow);
    expect(retry).toEqual(joinedRow);
    expect(mocks.insertedValues).toHaveLength(2);
    expect(mocks.insertedValues.every((value: any) => value.reminderRecordId === "reminder-1")).toBe(true);
    expect(mocks.conflictTargets).toHaveLength(2);
  });
});
