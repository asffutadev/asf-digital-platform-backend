import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  returnedRows: [] as unknown[],
  conflictOptions: [] as unknown[],
  updateWhere: [] as unknown[],
  updatedValues: [] as unknown[],
}));

vi.mock("../src/db/index.js", () => ({
  db: {
    insert: vi.fn(() => {
      const builder: any = {
        values: () => builder,
        onConflictDoUpdate: (options: unknown) => {
          mocks.conflictOptions.push(options);
          return builder;
        },
        returning: () => Promise.resolve(mocks.returnedRows),
      };
      return builder;
    }),
    update: vi.fn(() => {
      const builder: any = {
        set: (values: unknown) => {
          mocks.updatedValues.push(values);
          return builder;
        },
        where: (where: unknown) => {
          mocks.updateWhere.push(where);
          return builder;
        },
        returning: () => Promise.resolve([{ id: "sub-1" }]),
      };
      return builder;
    }),
  },
}));

import { upsertSubscription, disableSubscription } from "../src/modules/reminders/pushSubscriptions.service.js";
import { disablePushSubscriptionsSchema } from "../src/modules/reminders/pushSubscriptions.validation.js";

describe("push subscription management", () => {
  beforeEach(() => {
    mocks.returnedRows = [];
    mocks.conflictOptions = [];
    mocks.updateWhere = [];
    mocks.updatedValues = [];
  });

  it("does not reassign an endpoint owned by another user", async () => {
    await expect(upsertSubscription("user-b", {
      endpoint: "https://push.example.invalid/endpoint",
      keys: { p256dh: "public", auth: "secret" },
    })).rejects.toMatchObject({ statusCode: 409, code: "SUBSCRIPTION_OWNED_BY_ANOTHER_USER" });

    const options = mocks.conflictOptions[0] as { set: Record<string, unknown>; setWhere: unknown };
    expect(options.set).not.toHaveProperty("userId");
    expect(options.setWhere).toBeDefined();
  });

  it("supports disabling one endpoint or all of a user's subscriptions", async () => {
    expect(disablePushSubscriptionsSchema.safeParse({}).success).toBe(true);
    expect(disablePushSubscriptionsSchema.safeParse({
      endpoint: "https://push.example.invalid/one",
    }).success).toBe(true);
    expect(disablePushSubscriptionsSchema.safeParse({ endpoint: 123 }).success).toBe(false);

    await disableSubscription("user-a", "https://push.example.invalid/one");
    await disableSubscription("user-a");

    expect(mocks.updatedValues).toEqual([
      expect.objectContaining({ status: "disabled" }),
      expect.objectContaining({ status: "disabled" }),
    ]);
    expect(mocks.updateWhere).toHaveLength(2);
    expect(mocks.updateWhere[0]).not.toBe(mocks.updateWhere[1]);
  });
});
