import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { logResponse } from "./helpers/logResponse.js";

describe("Auth", () => {
  const testEmail = `vitest-${Date.now()}@example.com`;
  const testPassword = "vitestpass123";
  let sessionCookie: string;
  let departmentId: string;

  beforeAll(async () => {
    const res = await request(app).get("/api/departments");
    logResponse("Auth", "GET /api/departments (setup)", res.status, res.body);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    departmentId = res.body.data[0].id;
  });

  it("POST /api/auth/register", async () => {
    const res = await request(app).post("/api/auth/register").send({
      email: testEmail,
      password: testPassword,
      name: "Temiloluwa Afolabi",
      firstName: "Temiloluwa",
      lastName: "Afolabi",
      departmentId,
      gender: "Male",
      academicLevel: "100 Level",
    });
    logResponse("Auth", "POST /api/auth/register", res.status, res.body);
    expect(res.status).toBe(201);
    expect(res.body.data.roles).toContain("Member");
    expect(res.body.data.departmentId).toBe(departmentId);
    expect(res.body.data.gender).toBe("Male");
    expect(res.body.data.firstName).toBe("Temiloluwa");
    expect(res.body.data.lastName).toBe("Afolabi");
    const verificationUrl: string | undefined = res.body.data.devMagicLinkUrl;
    expect(verificationUrl).toBeDefined();
    const token = new URL(verificationUrl!).searchParams.get("token");
    expect(token).toBeTruthy();
    const verified = await request(app).post("/api/auth/verify").send({ token });
    expect(verified.status).toBe(200);
    expect(verified.body.data.firstName).toBe("Temiloluwa");
    expect(verified.body.data.lastName).toBe("Afolabi");
    expect(verified.body.data.gender).toBe("Male");
    const rawCookie = res.headers["set-cookie"]?.[0];
    expect(rawCookie).toBeDefined();
    sessionCookie = rawCookie!.split(";")[0];
  });

  it("POST /api/auth/register enforces the 8-character password minimum", async () => {
    const shortPassword = await request(app).post("/api/auth/register").send({
      email: `vitest-short-password-${Date.now()}@example.com`,
      password: "Abcd123",
      name: "Short Password",
      departmentId,
      gender: "Male",
      academicLevel: "100 Level",
    });
    expect(shortPassword.status).toBe(400);
    expect(shortPassword.body.error.code).toBe("VALIDATION_ERROR");

    const validPassword = await request(app).post("/api/auth/register").send({
      email: `vitest-valid-password-${Date.now()}@example.com`,
      password: "Abcd1234",
      name: "Valid Password",
      departmentId,
      gender: "Female",
      academicLevel: "100 Level",
    });
    expect(validPassword.status).toBe(201);
    expect(validPassword.body.data.firstName).toBe("Valid");
    expect(validPassword.body.data.lastName).toBe("Password");
  });

  it("POST /api/auth/register (missing gender rejected)", async () => {
    const res = await request(app).post("/api/auth/register").send({
      email: `vitest-nogender-${Date.now()}@example.com`,
      password: testPassword,
      name: "Vitest No Gender",
      departmentId,
      academicLevel: "100 Level",
    });
    logResponse("Auth", "POST /api/auth/register (missing gender)", res.status, res.body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("POST /api/auth/register (missing departmentId rejected)", async () => {
    const res = await request(app).post("/api/auth/register").send({
      email: `vitest-nodept-${Date.now()}@example.com`,
      password: testPassword,
      name: "Vitest No Department",
      gender: "Female",
      academicLevel: "100 Level",
    });
    logResponse("Auth", "POST /api/auth/register (missing departmentId)", res.status, res.body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("POST /api/auth/register (non-existent departmentId rejected cleanly)", async () => {
    const res = await request(app).post("/api/auth/register").send({
      email: `vitest-fakedept-${Date.now()}@example.com`,
      password: testPassword,
      name: "Vitest Fake Department",
      departmentId: "fake-dept-that-does-not-exist",
      gender: "Male",
      academicLevel: "100 Level",
    });
    logResponse("Auth", "POST /api/auth/register (fake departmentId)", res.status, res.body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_DEPARTMENT");
  });

  it("GET /api/auth/me (session from register)", async () => {
    const res = await request(app).get("/api/auth/me").set("Cookie", sessionCookie);
    logResponse("Auth", "GET /api/auth/me", res.status, res.body);
    expect(res.status).toBe(200);
    expect(res.body.data.email).toBe(testEmail);
    expect(res.body.data.departmentId).toBe(departmentId);
    expect(res.body.data.gender).toBe("Male");
    expect(res.body.data.firstName).toBe("Temiloluwa");
    expect(res.body.data.lastName).toBe("Afolabi");
  });

    it("GET /api/auth/me includes resolved executiveOffices/dashboards/capabilities", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: "president-test@example.com", password: "PresidentTest2026x" });
    expect(login.status).toBe(200);
    const presCookie = login.headers["set-cookie"]![0].split(";")[0];

    const res = await request(app).get("/api/auth/me").set("Cookie", presCookie);
    logResponse("Auth", "President -> GET /api/auth/me (authorization context)", res.status, res.body);
    expect(res.status).toBe(200);
    expect(res.body.data.executiveOffices).toContainEqual({ id: "president", name: "President" });
    expect(res.body.data.dashboards).toContain("president");
    expect(res.body.data.capabilities).toEqual([]);
  });

  it("POST /api/auth/login (correct password)", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: testEmail, password: testPassword });
    logResponse("Auth", "POST /api/auth/login", res.status, res.body);
    expect(res.status).toBe(200);
    expect(res.body.data.departmentId).toBe(departmentId);
    expect(res.body.data.gender).toBe("Male");
    expect(res.body.data.firstName).toBe("Temiloluwa");
    expect(res.body.data.lastName).toBe("Afolabi");
  });

  it("POST /api/auth/login (wrong password rejected)", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: testEmail, password: "wrongpassword" });
    logResponse("Auth", "POST /api/auth/login (wrong password)", res.status, res.body);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("POST /api/auth/magic-link", async () => {
    const res = await request(app).post("/api/auth/magic-link").send({ email: testEmail });
    logResponse("Auth", "POST /api/auth/magic-link", res.status, res.body);
    expect(res.status).toBe(200);
  });

  it("POST /api/auth/logout", async () => {
    const res = await request(app).post("/api/auth/logout").set("Cookie", sessionCookie);
    logResponse("Auth", "POST /api/auth/logout", res.status, res.body);
    expect(res.status).toBe(200);
  });

  it("GET /api/auth/me (revoked after logout)", async () => {
    const res = await request(app).get("/api/auth/me").set("Cookie", sessionCookie);
    logResponse("Auth", "GET /api/auth/me (after logout)", res.status, res.body);
    expect(res.status).toBe(401);
  });
});