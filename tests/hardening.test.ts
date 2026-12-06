import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";

describe("Production hardening", () => {
  it("exposes liveness health endpoint", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("rejects a cross-origin mutating request", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", "https://evil.example")
      .send({ email: "nobody@example.com", password: "not-a-real-password" });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("CSRF_ORIGIN_REJECTED");
  });

  it("limits JSON request bodies", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ password: "x".repeat(2 * 1024 * 1024) });
    expect([413, 400]).toContain(res.status);
  });
});
