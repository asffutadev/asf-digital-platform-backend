import { describe, expect, it, vi } from "vitest";
import { requireTrustedOrigin } from "../src/modules/reminders/pushSubscriptionCsrf.js";

describe("push subscription CSRF origin validation", () => {
  it("allows a configured frontend origin", () => {
    const next = vi.fn();
    requireTrustedOrigin({ get: () => "http://localhost:3000" } as never, {} as never, next);
    expect(next).toHaveBeenCalledWith();
  });

  it("rejects cross-site and missing origins", () => {
    for (const origin of ["https://attacker.example", undefined]) {
      const next = vi.fn();
      requireTrustedOrigin({ get: (name: string) => name === "origin" ? origin : undefined } as never, {} as never, next);
      expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403, code: "CSRF_ORIGIN_REJECTED" });
    }
  });
});
