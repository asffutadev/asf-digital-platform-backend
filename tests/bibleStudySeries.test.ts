import { describe, it, expect, afterAll, vi } from "vitest";
import request from "supertest";
import { eq, inArray } from "drizzle-orm";
import { app } from "../src/app.js";
import { db } from "../src/db/index.js";
import { academicSessions, auditLogs, bibleStudies, bibleStudySeries, userExecutiveOffices, users } from "../src/db/schema/index.js";
import { logResponse } from "./helpers/logResponse.js";
import { isTuesday, generateWeeklySchedule } from "../src/utils/bibleStudySchedule.js";
import { registerWithOffice } from "./helpers/officeUser.js";

vi.setConfig({ testTimeout: 300_000 });

const testUserIds: string[] = [];
const testAcademicSessionId = `VITEST-${Date.now()}`;
afterAll(async () => {
  if (testUserIds.length > 0) {
    await db.delete(bibleStudies).where(inArray(bibleStudies.createdBy, testUserIds));
    await db.delete(bibleStudySeries).where(inArray(bibleStudySeries.createdBy, testUserIds));
    await db.delete(auditLogs).where(inArray(auditLogs.actorId, testUserIds));
    await db.delete(userExecutiveOffices).where(inArray(userExecutiveOffices.userId, testUserIds));
    await db.delete(users).where(inArray(users.id, testUserIds));
  }
  await db.delete(academicSessions).where(eq(academicSessions.id, testAcademicSessionId));
}, 120_000);


function mostRecentTuesday(): string {
  const now = new Date();
  const todayUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = todayUTC.getUTCDay();
  const diff = (day - 2 + 7) % 7;
  todayUTC.setUTCDate(todayUTC.getUTCDate() - diff);
  return todayUTC.toISOString().slice(0, 10);
}

function nextTuesday(): string {
  const recent = mostRecentTuesday();
  const d = new Date(recent + "T00:00:00.000Z");
  d.setUTCDate(d.getUTCDate() + 7);
  return d.toISOString().slice(0, 10);
}

function buildLesson(lessonNumber: number, overrides: Record<string, any> = {}) {
  return {
    lessonNumber,
    title: `Vitest Series Lesson ${lessonNumber}`,
    topic: `Vitest Series Topic ${lessonNumber}`,
    theme: "Vitest Test Theme",
    textRef: "John 3:16",
    memoryVerseRef: "John 3:16",
    memoryVerseText: "For God so loved the world...",
    aim: "To test the series creation flow end to end.",
    introduction: "This is a test lesson introduction.",
    studyGuide: ["Test question 1"],
    discussionQuestions: [],
    conclusion: "This is a test lesson conclusion.",
    prayerPoints: [],
    ...overrides,
  };
}

describe("Bible Study Series", () => {
  let adminCookie: string;
  let memberCookie: string;

  it("setup: a Publicity Coordinator + a plain member", async () => {
    await db.insert(academicSessions).values({
      id: testAcademicSessionId,
      name: "Vitest Series Session",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      isActive: false,
    });
    const publicity = await registerWithOffice("series-publicity", "publicity-coordinator");
    const member = await registerWithOffice("series-member");
    testUserIds.push(publicity.id, member.id);
    adminCookie = publicity.cookie;
    memberCookie = member.cookie;
  });

  it("Creating a series with a non-Tuesday startDate is rejected", async () => {
    const res = await request(app).post("/api/bible-study/series").set("Cookie", adminCookie).send({
      title: "Vitest Bad Start Date Series",
      startDate: "2026-09-16", // a Wednesday
      lessons: [buildLesson(1)],
    });
    logResponse("Bible Study Series", "Admin -> create series with non-Tuesday start (should fail)", res.status, res.body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("START_DATE_NOT_TUESDAY");
  });

  it("Creating a series with zero lessons is rejected at the schema level", async () => {
    const res = await request(app).post("/api/bible-study/series").set("Cookie", adminCookie).send({
      title: "Vitest Empty Series",
      startDate: mostRecentTuesday(),
      lessons: [],
    });
    logResponse("Bible Study Series", "Admin -> create series with no lessons (should fail)", res.status, res.body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("Creating a series with a broken lesson-number sequence is rejected", async () => {
    const res = await request(app).post("/api/bible-study/series").set("Cookie", adminCookie).send({
      title: "Vitest Broken Sequence Series",
      startDate: mostRecentTuesday(),
      lessons: [buildLesson(1), buildLesson(3)], // skips 2
    });
    logResponse("Bible Study Series", "Admin -> create series with broken sequence (should fail)", res.status, res.body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_LESSON_SEQUENCE");
  });

  it("Member is BLOCKED from creating a series (no permission)", async () => {
    const res = await request(app).post("/api/bible-study/series").set("Cookie", memberCookie).send({
      title: "Should Fail",
      startDate: mostRecentTuesday(),
      lessons: [buildLesson(1)],
    });
    logResponse("Bible Study Series", "Member -> create series (should be blocked)", res.status, res.body);
    expect(res.status).toBe(403);
  });

  let seriesId: string;
  let firstLessonId: string;
  let secondLessonId: string;
  let thirdLessonId: string;

  it("Admin creates a real 3-lesson series: dates match the generator, title falls back to topic when omitted", async () => {
    // const startDate = mostRecentTuesday();
        const startDate = nextTuesday();
        const expectedDates = generateWeeklySchedule(startDate, 3);

    const res = await request(app).post("/api/bible-study/series").set("Cookie", adminCookie).send({
      title: "Vitest Real Series",
      theme: "Vitest Series Theme",
      startDate,
      lessons: [
        buildLesson(1, {
          title: "Explicit Title For Lesson 1",
          studyHeading: "SERIES HEADING ONE",
          aims: ["Series aim one", "Series aim two"],
          foodForThought: "Series thought one.",
        }),
        buildLesson(2, { title: undefined }), // omit title on purpose
        buildLesson(3, { title: "Explicit Title For Lesson 3" }),
      ],
    });
    logResponse("Bible Study Series", "Admin -> create real series", res.status, res.body);
    expect(res.status).toBe(201);
    expect(res.body.data.series.title).toBe("Vitest Real Series");
    expect(res.body.data.lessons.length).toBe(3);

    const lessons = res.body.data.lessons.sort((a: any, b: any) => a.lessonNumber - b.lessonNumber);
    expect(lessons[0].scheduledDate).toBe(expectedDates[0]);
    expect(lessons[1].scheduledDate).toBe(expectedDates[1]);
    expect(lessons[2].scheduledDate).toBe(expectedDates[2]);

    expect(lessons[0].title).toBe("Explicit Title For Lesson 1");
    expect(lessons[1].title).toBe(lessons[1].topic); // fallback applied
    expect(lessons[2].title).toBe("Explicit Title For Lesson 3");
    expect(lessons[0]).toMatchObject({
      studyHeading: "SERIES HEADING ONE",
      aims: ["Series aim one", "Series aim two"],
      foodForThought: "Series thought one.",
    });

    expect(lessons.every((l: any) => l.publicationStatus === "draft")).toBe(true);

    seriesId = res.body.data.series.id;
    firstLessonId = lessons[0].id;
    secondLessonId = lessons[1].id;
    thirdLessonId = lessons[2].id;
  });

  it("updates series title, theme, and academic session; only Publicity can edit", async () => {
    const updated = await request(app)
      .patch(`/api/bible-study/series/${seriesId}`)
      .set("Cookie", adminCookie)
      .send({
        title: "Vitest Updated Series",
        theme: "Updated Test Theme",
        academicSessionId: testAcademicSessionId,
      });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({
      title: "Vitest Updated Series",
      theme: "Updated Test Theme",
      academicSessionId: testAcademicSessionId,
    });

    const clearedSession = await request(app)
      .patch(`/api/bible-study/series/${seriesId}`)
      .set("Cookie", adminCookie)
      .send({ academicSessionId: null });
    expect(clearedSession.status).toBe(200);
    expect(clearedSession.body.data.academicSessionId).toBeNull();

    const memberDenied = await request(app)
      .patch(`/api/bible-study/series/${seriesId}`)
      .set("Cookie", memberCookie)
      .send({ title: "Member cannot edit" });
    expect(memberDenied.status).toBe(403);

    const emptyUpdate = await request(app)
      .patch(`/api/bible-study/series/${seriesId}`)
      .set("Cookie", adminCookie)
      .send({});
    expect(emptyUpdate.status).toBe(400);

    const missing = await request(app)
      .patch("/api/bible-study/series/00000000-0000-0000-0000-000000000000")
      .set("Cookie", adminCookie)
      .send({ title: "Missing series" });
    expect(missing.status).toBe(404);
  });

  it("Member sees NO lessons in the series yet (all still draft)", async () => {
    const res = await request(app).get(`/api/bible-study/series/${seriesId}`).set("Cookie", memberCookie);
    logResponse("Bible Study Series", "Member -> GET series (all draft, should be empty)", res.status, res.body);
    expect(res.status).toBe(200);
    expect(res.body.data.lessons.length).toBe(0);
  });

  it("Admin sees all 3 draft lessons in the series", async () => {
    const res = await request(app).get(`/api/bible-study/series/${seriesId}`).set("Cookie", adminCookie);
    logResponse("Bible Study Series", "Admin -> GET series (should see all drafts)", res.status, res.body);
    expect(res.status).toBe(200);
    expect(res.body.data.lessons.length).toBe(3);
    const firstLesson = res.body.data.lessons.find((lesson: any) => lesson.id === firstLessonId);
    expect(firstLesson).toBeDefined();
    expect(firstLesson).toMatchObject({
      id: firstLessonId,
      studyHeading: "SERIES HEADING ONE",
      aims: ["Series aim one", "Series aim two"],
      foodForThought: "Series thought one.",
    });

    const listRes = await request(app).get("/api/bible-study?status=draft&limit=100").set("Cookie", adminCookie);
    expect(listRes.status).toBe(200);
    const listedLesson = listRes.body.data.find((lesson: any) => lesson.id === firstLessonId);
    expect(listedLesson).toBeDefined();
    expect(listedLesson).toMatchObject({
      id: firstLessonId,
      studyHeading: "SERIES HEADING ONE",
      aims: ["Series aim one", "Series aim two"],
      foodForThought: "Series thought one.",
    });

    const detailRes = await request(app).get(`/api/bible-study/${firstLessonId}`).set("Cookie", adminCookie);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data).toMatchObject({
      studyHeading: "SERIES HEADING ONE",
      aims: ["Series aim one", "Series aim two"],
      foodForThought: "Series thought one.",
    });
  });

  it("After publishing one lesson, the member sees exactly that one lesson", async () => {
    const publishRes = await request(app).patch(`/api/bible-study/${firstLessonId}/publish`).set("Cookie", adminCookie);
    logResponse("Bible Study Series", "Admin -> publish lesson 1", publishRes.status, publishRes.body);
    expect(publishRes.status).toBe(200);

    const res = await request(app).get(`/api/bible-study/series/${seriesId}`).set("Cookie", memberCookie);
    logResponse("Bible Study Series", "Member -> GET series (1 published)", res.status, res.body);
    expect(res.status).toBe(200);
    expect(res.body.data.lessons.length).toBe(1);
    expect(res.body.data.lessons[0].id).toBe(firstLessonId);
  });

  const todayStr = new Date().toISOString().slice(0, 10);
  const todayIsTuesday = isTuesday(todayStr);

  it.runIf(todayIsTuesday)("On a real Tuesday: a lesson scheduled for today is returned by /current once published", async () => {
    const res = await request(app).post("/api/bible-study/series").set("Cookie", adminCookie).send({
      title: "Vitest Today Series",
      startDate: todayStr,
      lessons: [buildLesson(1, { title: "Vitest Today Lesson" })],
    });
    expect(res.status).toBe(201);
    const todayLessonId = res.body.data.lessons[0].id;
    expect(res.body.data.lessons[0].scheduledDate).toBe(todayStr);

    const publishRes = await request(app).patch(`/api/bible-study/${todayLessonId}/publish`).set("Cookie", adminCookie);
    expect(publishRes.status).toBe(200);

    const currentRes = await request(app).get("/api/bible-study/current").set("Cookie", memberCookie);
    logResponse("Bible Study Series", "GET /current (today is Tuesday, should match)", currentRes.status, currentRes.body);
    expect(currentRes.status).toBe(200);
    expect(currentRes.body.data.id).toBe(todayLessonId);
    expect(currentRes.body.data.scheduledDate).toBe(todayStr);
  });

  it.runIf(!todayIsTuesday)("On a non-Tuesday: /current returns 404, no fallback to a past lesson", async () => {
    const res = await request(app).get("/api/bible-study/current").set("Cookie", memberCookie);
    logResponse("Bible Study Series", "GET /current (today is not Tuesday, expect 404)", res.status, res.body);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NO_CURRENT_STUDY");
  });

  it("The existing standalone (pre-series) study still works, unaffected", async () => {
    const standaloneLesson = {
      ...buildLesson(900_000 + Math.floor(Math.random() * 99_999)),
      title: "Vitest Standalone Lesson",
      studyDate: todayStr,
    };
    const created = await request(app)
      .post("/api/bible-study")
      .set("Cookie", adminCookie)
      .send(standaloneLesson);
    expect(created.status).toBe(201);
    const published = await request(app)
      .patch(`/api/bible-study/${created.body.data.id}/publish`)
      .set("Cookie", adminCookie);
    expect(published.status).toBe(200);

    const res = await request(app).get("/api/bible-study?limit=100").set("Cookie", memberCookie);
    logResponse("Bible Study Series", "Member -> GET /api/bible-study (standalone study check)", res.status, res.body);
    expect(res.status).toBe(200);
    const standalone = res.body.data.find((s: any) => s.id === created.body.data.id && !s.seriesId);
    expect(standalone).toBeDefined();
  });
});