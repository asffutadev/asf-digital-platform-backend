import { describe, it, expect } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { logResponse } from "./helpers/logResponse.js";

describe("Users (self-service profile)", () => {
  let memberCookie: string;
  let departmentId: string;

  it("setup: register member", async () => {
    const departments = await request(app).get("/api/departments");
    expect(departments.status).toBe(200);
    departmentId = departments.body.data[0].id;

    const res = await request(app).post("/api/auth/register").send({
      email: `vitest-users-${Date.now()}@example.com`,
      password: "vitestpass123",
      name: "Temiloluwa Afolabi",
      firstName: "Temiloluwa",
      lastName: "Afolabi",
      departmentId,
      gender: "Male",
      academicLevel: "100 Level",
    });
    logResponse("Users", "setup: register member", res.status, res.body);
    expect(res.status).toBe(201);
    memberCookie = res.headers["set-cookie"]![0].split(";")[0];
  });

  it("GET own profile", async () => {
    const res = await request(app).get("/api/users/profile").set("Cookie", memberCookie);
    logResponse("Users", "Member -> GET /api/users/profile", res.status, res.body);
    expect(res.status).toBe(200);
    expect(res.body.data.firstName).toBe("Temiloluwa");
    expect(res.body.data.lastName).toBe("Afolabi");
  });

  it("GET own profile includes departmentId and gender", async () => {
    const res = await request(app).get("/api/users/profile").set("Cookie", memberCookie);
    logResponse("Users", "Member -> GET profile (departmentId/gender)", res.status, res.body);
    expect(res.status).toBe(200);
    expect(res.body.data.departmentId).toBe(departmentId);
    expect(res.body.data.gender).toBe("Male");
  });

  it("derives name parts from the full name, including for legacy registrations", async () => {
    const registered = await request(app).post("/api/auth/register").send({
      email: `vitest-legacy-names-${Date.now()}@example.com`,
      password: "vitestpass123",
      name: "AFOLABI Temiloluwa",
      departmentId,
      gender: "Female",
      academicLevel: "100 Level",
    });
    expect(registered.status).toBe(201);
    expect(registered.body.data.firstName).toBe("AFOLABI");
    expect(registered.body.data.lastName).toBe("Temiloluwa");

    const legacyCookie = registered.headers["set-cookie"]![0].split(";")[0];
    const profile = await request(app).get("/api/users/profile").set("Cookie", legacyCookie);
    expect(profile.status).toBe(200);
    expect(profile.body.data.name).toBe("AFOLABI Temiloluwa");
    expect(profile.body.data.firstName).toBe("AFOLABI");
    expect(profile.body.data.lastName).toBe("Temiloluwa");
    expect(profile.body.data.gender).toBe("Female");
  });

  it("updates structured names without changing other profile fields", async () => {
    const updated = await request(app).put("/api/users/profile").set("Cookie", memberCookie).send({
      firstName: "Ada",
      lastName: "Okafor",
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.name).toBe("Ada Okafor");
    expect(updated.body.data.firstName).toBe("Ada");
    expect(updated.body.data.lastName).toBe("Okafor");
    expect(updated.body.data.gender).toBe("Male");
    expect(updated.body.data.departmentId).toBe(departmentId);

    const partial = await request(app).put("/api/users/profile").set("Cookie", memberCookie).send({
      firstName: "Temiloluwa",
    });
    expect(partial.status).toBe(200);
    expect(partial.body.data.name).toBe("Temiloluwa Okafor");
    expect(partial.body.data.firstName).toBe("Temiloluwa");
    expect(partial.body.data.lastName).toBe("Okafor");
  });

  it("does not allow profile updates to change gender", async () => {
    const genderChange = await request(app).put("/api/users/profile").set("Cookie", memberCookie).send({
      gender: "Female",
    });
    expect(genderChange.status).toBe(200);
    expect(genderChange.body.data.gender).toBe("Male");
  });

  it("GET own profile never includes the password hash", async () => {
    const res = await request(app).get("/api/users/profile").set("Cookie", memberCookie);
    logResponse("Users", "Member -> GET profile (check no passwordHash)", res.status, res.body);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");
    expect(JSON.stringify(res.body)).not.toContain("$2b$");
  });

  it("Member CANNOT self-edit their own subgroup (field should be silently ignored, not applied)", async () => {
    const res = await request(app).put("/api/users/profile").set("Cookie", memberCookie).send({
      subgroup: "Choir",
      name: "Vitest Users Test Updated",
    });
    logResponse("Users", "Member -> PUT profile, attempting to set own subgroup", res.status, res.body);
    expect(res.status).toBe(200);
    expect(res.body.data.subgroup).not.toBe("Choir");
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");
    expect(JSON.stringify(res.body)).not.toContain("$2b$");
  });

  it("Legitimate self-edit (name) succeeds", async () => {
    const res = await request(app).put("/api/users/profile").set("Cookie", memberCookie).send({
      name: "Vitest Renamed Successfully",
    });
    logResponse("Users", "Member -> PUT profile, legitimate name change", res.status, res.body);
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe("Vitest Renamed Successfully");
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");
    expect(JSON.stringify(res.body)).not.toContain("$2b$");
  });

  it("Tampered/garbage session cookie is rejected, not silently accepted", async () => {
    const res = await request(app).get("/api/users/profile").set("Cookie", "asf_session=totally-fake-tampered-value");
    logResponse("Users", "GET /api/users/profile with tampered cookie", res.status, res.body);
    expect(res.status).toBe(401);
  });

  it("Unauthenticated request to own profile is blocked", async () => {
    const res = await request(app).get("/api/users/profile");
    logResponse("Users", "No cookie -> GET /api/users/profile", res.status, res.body);
    expect(res.status).toBe(401);
  });
});