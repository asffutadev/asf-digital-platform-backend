import { describe, expect, it, vi } from "vitest";
import request from "supertest";

vi.mock("../src/modules/public/public.repository.js", () => ({
  listPrograms: vi.fn(),
  findProgram: vi.fn(),
  listPublicEvents: vi.fn().mockResolvedValue({ data: [], total: 0 }),
  getFeaturedPublicEvent: vi.fn().mockResolvedValue(null),
  listAnnouncements: vi.fn(),
  findAnnouncement: vi.fn(),
}));

import { app } from "../src/app.js";

describe("Public and private event route authorization", () => {
  it("serves public event endpoints anonymously", async () => {
    const upcoming = await request(app)
      .get("/api/public/events?filter=upcoming&page=1&limit=20");
    const featured = await request(app).get("/api/public/events/featured");

    expect(upcoming.status).toBe(200);
    expect(upcoming.body.data.events).toEqual([]);
    expect(upcoming.body.meta).toMatchObject({ page: 1, limit: 20, total: 0 });
    expect(upcoming.headers["cache-control"]).toContain("public");
    expect(featured.status).toBe(200);
    expect(featured.body.data).toBeNull();
    expect(featured.headers["cache-control"]).toContain("public");
  });

  it("keeps private event endpoints behind authentication", async () => {
    const list = await request(app).get("/api/events");
    const featured = await request(app).get("/api/events/featured");

    expect(list.status).toBe(401);
    expect(list.body.error.code).toBe("NO_SESSION");
    expect(featured.status).toBe(401);
    expect(featured.body.error.code).toBe("NO_SESSION");
  });
});
