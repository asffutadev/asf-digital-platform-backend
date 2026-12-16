import { describe, it, expect, afterAll, vi } from "vitest";
import request from "supertest";
import path from "path";
import { app } from "../src/app.js";
import { logResponse } from "./helpers/logResponse.js";
import { registerWithOffice, removeOfficesOf } from "./helpers/officeUser.js";
import { db } from "../src/db/index.js";
import { eq, inArray, or } from "drizzle-orm";
import { auditLogs, bibleStudies, bibleStudyImports, bibleStudySeries, mediaAssets, users } from "../src/db/schema/index.js";

vi.setConfig({ testTimeout: 300_000 });

const SAMPLE_PDF = path.resolve("tests/fixtures/sample-bible-study.pdf");
const testUserIds: string[] = [];
interface ExtractedBibleStudy {
  extracted: {
    studyGuide: string[];
    aims: string[];
    studyHeading: string;
    foodForThought: string | null;
    memoryVerseRef: string;
    memoryVerseText: string;
    scriptureReferences: Array<{ raw: string; recognized: boolean }>;
  };
}

afterAll(async () => {
  if (testUserIds.length === 0) return;
  await removeOfficesOf(testUserIds);
  await db.delete(bibleStudies).where(inArray(bibleStudies.createdBy, testUserIds));
  await db.delete(bibleStudyImports).where(or(
    inArray(bibleStudyImports.createdBy, testUserIds),
    inArray(bibleStudyImports.reviewedBy, testUserIds),
  ));
  await db.delete(bibleStudySeries).where(inArray(bibleStudySeries.createdBy, testUserIds));
  await db.delete(mediaAssets).where(inArray(mediaAssets.createdBy, testUserIds));
  await db.delete(auditLogs).where(inArray(auditLogs.actorId, testUserIds));
  await db.delete(users).where(inArray(users.id, testUserIds));
}, 120_000);

describe("Bible Study", () => {
  let adminCookie: string; // the Publicity Coordinator
  let memberCookie: string;

  it("setup: a Publicity Coordinator + a plain member", async () => {
    const publicity = await registerWithOffice("bs-publicity", "publicity-coordinator");
    testUserIds.push(publicity.id);
    const member = await registerWithOffice("bs-member");
    testUserIds.push(member.id);
    adminCookie = publicity.cookie;
    memberCookie = member.cookie;
  });

  it("GET /api/bible-study (member view, published only)", async () => {
    const res = await request(app).get("/api/bible-study").set("Cookie", memberCookie);
    logResponse("Bible Study", "Member -> GET /api/bible-study", res.status, res.body);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it("GET /api/bible-study/current returns 200 or 404, never a crash", async () => {
    const res = await request(app).get("/api/bible-study/current").set("Cookie", memberCookie);
    logResponse("Bible Study", "GET /api/bible-study/current", res.status, res.body);
    expect([200, 404]).toContain(res.status);
  });

  it("Creates a lesson and reads back studyHeading, aims, and foodForThought", async () => {
    const lesson = {
      lessonNumber: 900000 + Math.floor(Math.random() * 9999),
      title: "Round Three Persistence Lesson",
      studyHeading: "ROUND THREE HEADING",
      topic: "Persistence topic",
      theme: "Persistence theme",
      studyDate: "2026-11-17",
      textRef: "John 3:16",
      memoryVerseRef: "John 3:16",
      memoryVerseText: "For God so loved the world.",
      aim: "To verify extracted fields persist.",
      aims: ["To verify the heading.", "To verify the aims.", "To verify the thought."],
      introduction: "Persistence test introduction.",
      studyGuide: ["Persistence guide item."],
      discussionQuestions: [],
      conclusion: "Persistence test conclusion.",
      prayerPoints: [],
      foodForThought: "Persistence test thought.",
    };
    const createRes = await request(app).post("/api/bible-study").set("Cookie", adminCookie).send(lesson);
    logResponse("Bible Study", "Admin -> create persistence lesson", createRes.status, createRes.body);
    expect(createRes.status).toBe(201);
    expect(createRes.body.data).toMatchObject({
      studyHeading: lesson.studyHeading,
      aims: lesson.aims,
      foodForThought: lesson.foodForThought,
    });

    const detailRes = await request(app).get(`/api/bible-study/${createRes.body.data.id}`).set("Cookie", adminCookie);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data).toMatchObject({
      studyHeading: lesson.studyHeading,
      aims: lesson.aims,
      foodForThought: lesson.foodForThought,
    });

    const listRes = await request(app).get("/api/bible-study?status=draft&limit=100").set("Cookie", adminCookie);
    expect(listRes.status).toBe(200);
    const createdRow = listRes.body.data.find((row: any) => row.id === createRes.body.data.id);
    expect(createdRow).toBeDefined();
    expect(createdRow).toMatchObject({
      id: createRes.body.data.id,
      studyHeading: lesson.studyHeading,
      aims: lesson.aims,
      foodForThought: lesson.foodForThought,
    });
  });

  it("Member is BLOCKED from uploading an outline PDF (no permission)", async () => {
    const res = await request(app)
      .post("/api/bible-study/upload-outline")
      .set("Cookie", memberCookie)
      .attach("file", SAMPLE_PDF);
    logResponse("Bible Study", "Member -> upload outline (should be blocked)", res.status, res.body);
    expect(res.status).toBe(403);
  });

  it("Admin CAN upload a real PDF outline and gets extracted studies back", async () => {
    const res = await request(app)
      .post("/api/bible-study/upload-outline")
      .set("Cookie", adminCookie)
      .attach("file", SAMPLE_PDF);
    logResponse("Bible Study", "Admin -> upload real PDF outline", res.status, res.body);
    expect(res.status).toBe(200);
    const studies: ExtractedBibleStudy[] = res.body.data.studies;
    expect(res.body.data.studiesFound).toBe(5);
    expect(studies).toHaveLength(5);
    expect(res.body.data.document.introductoryStudy).toBeNull();
    expect(studies.map(({ extracted }) => extracted.studyGuide.length)).toEqual([4, 3, 3, 3, 3]);
    expect(studies.map(({ extracted }) => extracted.aims.length)).toEqual([3, 3, 2, 3, 3]);
    expect(studies.map(({ extracted }) => extracted.studyHeading)).toEqual([
      "1ST SUNDAY AFTER TRINITY, JUNE 7 2026",
      "2ND SUNDAY AFTER TRINITY, JUNE 14 2026",
      "3RD SUNDAY AFTER TRINITY, JUNE 21 2026",
      "4TH SUNDAY AFTER TRINITY, JUNE 28 2026",
      "5TH SUNDAY AFTER TRINITY, JULY 5 2026",
    ]);
    expect(studies.map(({ extracted }) => extracted.foodForThought !== null)).toEqual([true, true, false, false, true]);
    expect(studies.map(({ extracted }) => extracted.memoryVerseRef)).toEqual([
      "Matthew 13:8",
      "James 5:8",
      "John 15:2",
      "Jeremiah 17:8",
      "John 15:16",
    ]);
    expect(studies.map(({ extracted }) => extracted.memoryVerseText)).toEqual([
      "But the seed that fell on good soil produced a harvest, some yielding a hundred, some sixty, some thirty times what was sown.",
      "You too, be patient and strengthen your hearts, for the coming of the Lord draws near.",
      "Every branch that bears no fruit He removes, and every branch that bears fruit He trims clean so it may bear even more.",
      "He shall be like a tree planted by the waters, spreading out its roots, unafraid when the heat comes, for its leaves stay green.",
      "You did not choose Me, but I chose you and appointed you to go and bear fruit, fruit that will remain.",
    ]);
    for (const { extracted } of studies) {
      expect(extracted.memoryVerseText).not.toMatch(/---|TO LEARN:/i);
    }
    expect(studies[2].extracted.scriptureReferences).toEqual(
      expect.arrayContaining([expect.objectContaining({ raw: "Xzq 9:3", recognized: false })]),
    );
  });

  it("saves a pending review for the complete 26-page manual without creating lessons", async () => {
    const completePdf = path.resolve("tests/fixtures/truimphant believeer.pdf");
    const res = await request(app)
      .post("/api/bible-study/upload-outline")
      .set("Cookie", adminCookie)
      .attach("file", completePdf);
    logResponse("Bible Study", "Admin -> preview complete 26-page manual", res.status, res.body);
    expect(res.status).toBe(200);
    expect(res.body.data.document.pageCount).toBe(26);
    expect(res.body.data.document.foreword.pageRange).toEqual({ startPage: 1, endPage: 2 });
    expect(res.body.data.document.preface.pageRange).toEqual({ startPage: 3, endPage: 4 });
    expect(res.body.data.document.introductoryStudy.pageRange).toEqual({ startPage: 5, endPage: 6 });
    expect(res.body.data.studiesFound).toBe(12);
    expect(res.body.data.studies.map((study: any) => study.lessonNumberGuess)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(res.body.data.persistence).toEqual({ previewOnly: true, uploadToNeon: false, importRecordSaved: true, cloudinarySave: false });
    expect(res.body.data.outlineAsset).toBeUndefined();
    expect(res.body.data.importId).toBeTruthy();
    const savedImport = await db.query.bibleStudyImports.findFirst({
      where: eq(bibleStudyImports.id, res.body.data.importId),
    });
    expect(savedImport).toMatchObject({
      status: "pending_review",
      originalFilename: "truimphant believeer.pdf",
    });
  });

  it("Uploading a non-PDF file is rejected", async () => {
    const fakeFile = Buffer.from("not a real pdf");
    const res = await request(app)
      .post("/api/bible-study/upload-outline")
      .set("Cookie", adminCookie)
      .attach("file", fakeFile, "fake.pdf");
    logResponse("Bible Study", "Admin -> upload fake PDF", res.status, res.body);
    expect(res.status).toBe(400);
  });

  it("Uploading with no file at all is rejected cleanly", async () => {
    const res = await request(app).post("/api/bible-study/upload-outline").set("Cookie", adminCookie);
    logResponse("Bible Study", "Admin -> upload with no file", res.status, res.body);
    expect(res.status).toBe(400);
  });

  it("rejects PDFs larger than 10 MB with a payload-too-large response", async () => {
    const res = await request(app)
      .post("/api/bible-study/upload-outline")
      .set("Cookie", adminCookie)
      .attach("file", Buffer.alloc(10 * 1024 * 1024 + 1), {
        filename: "too-large.pdf",
        contentType: "application/pdf",
      });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("Requesting a study by a fake/nonexistent ID returns 404, not a crash", async () => {
    const res = await request(app).get("/api/bible-study/00000000-0000-0000-0000-000000000000").set("Cookie", memberCookie);
    logResponse("Bible Study", "GET fake study ID", res.status, res.body);
    expect([404, 400]).toContain(res.status);
  });
});