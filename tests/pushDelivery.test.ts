import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendNotification: vi.fn(),
  updateSets: [] as unknown[],
  activeSubscriptions: [{
    id: "subscription-1",
    endpoint: "https://push.example.invalid/endpoint",
    p256dh: "public",
    auth: "secret",
  }],
}));

vi.mock("../src/config/env.config.js", () => ({
  env: {
    VAPID_PUBLIC_KEY: "public-key",
    VAPID_PRIVATE_KEY: "private-key",
    VAPID_SUBJECT: "mailto:push@example.invalid",
  },
}));
vi.mock("web-push", () => ({
  default: {
    setVapidDetails: vi.fn(),
    sendNotification: mocks.sendNotification,
  },
}));
vi.mock("../src/db/index.js", () => {
  const makeBuilder = (rows: unknown[]) => {
    const builder: any = {
      from: () => builder,
      where: () => builder,
      set: (value: unknown) => {
        mocks.updateSets.push(value);
        return builder;
      },
      then: (resolve: (value: unknown[]) => unknown, reject: (error: unknown) => unknown) =>
        Promise.resolve(rows).then(resolve, reject),
    };
    return builder;
  };
  return {
    db: {
      select: vi.fn(() => makeBuilder(mocks.activeSubscriptions)),
      update: vi.fn(() => makeBuilder([])),
    },
  };
});

import { sendReminderToSubscriptions } from "../src/modules/reminders/push.service.js";

const reminder = {
  id: "reminder-1",
  sourceType: "regular_service",
  sourceId: "sunday-service",
  occurrenceId: "2026-11-29T07:00:00Z",
  offsetMinutes: 5,
} as never;

describe("push delivery failures", () => {
  beforeEach(() => {
    mocks.updateSets = [];
    mocks.sendNotification.mockReset();
  });

  it("deactivates expired endpoints after a provider 410 response", async () => {
    mocks.sendNotification.mockRejectedValueOnce({ statusCode: 410 });
    await expect(sendReminderToSubscriptions(reminder)).resolves.toMatchObject({ configured: true, sent: 0 });
    expect(mocks.updateSets).toContainEqual(expect.objectContaining({ status: "invalid" }));
  });

  it("surfaces transient provider errors so the reminder can be retried", async () => {
    mocks.sendNotification.mockRejectedValueOnce(new Error("temporary provider failure"));
    await expect(sendReminderToSubscriptions(reminder)).rejects.toThrow("temporary provider failure");
  });
});
