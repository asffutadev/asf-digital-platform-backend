import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { and, eq, inArray, like, or } from "drizzle-orm";
import { app } from "../src/app.js";
import { db } from "../src/db/index.js";
import {
  auditLogs,
  bibleStudies,
  bibleStudyImports,
  bibleStudySeries,
  mediaAssets,
  systemEvents,
  userExecutiveOffices,
  users,
} from "../src/db/schema/index.js";
import { cleanupExpiredBibleStudyImports } from "../src/modules/bible-study/bibleStudyImportCleanup.service.js";
import { createImport } from "../src/modules/bible-study/bibleStudy.service.js";
import { registerWithOffice } from "./helpers/officeUser.js";

const startDate = "2026-06-02";

describe("Bible Study import lifecycle", () => {
  let publicityUser: Awaited<ReturnType<typeof registerWithOffice>>;
  let memberUser: Awaited<ReturnType<typeof registerWithOffice>>;
  const importIds: string[] = [];

  async function createPendingImport(suffix: string, archivePublicId = `lifecycle/${suffix}`) {
    const row = await createImport({
      originalFilename: `${suffix}.pdf`,
      mimeType: "application/pdf",
      sizeBytes: 128,
      sha256: `${suffix.padEnd(64, "0").slice(0, 64)}`,
      pageCount: 3,
      extractedPayload: {
        document: {
          foreword: { title: "Foreword", text: "Foreword source" },
          preface: { title: "Preface", text: "Preface source" },
          introductoryStudy: { title: "Introduction", text: "Intro source" },
        },
        studies: [
          { lessonNumberGuess: 1, startPage: 7, endPage: 8, extracted: { lessonNumber: 1 } },
          { lessonNumberGuess: 2, startPage: 9, endPage: 10, extracted: { lessonNumber: 2 } },
        ],
      },
      archiveProvider: "cloudinary",
      archivePublicId,
      archiveUrl: `https://example.invalid/${suffix}.pdf`,
      archiveFormat: "pdf",
      archiveBytes: 128,
    }, publicityUser.id);
    importIds.push(row.import.id);
    return row.import;
  }

  function acceptedLesson(lessonNumber: number, sourcePageRange?: { startPage: number; endPage: number }) {
    return {
      lessonNumber,
      title: `Lesson ${lessonNumber}`,
      topic: `Topic ${lessonNumber}`,
      textRef: "John 3:16",
      memoryVerseRef: "John 3:16",
      memoryVerseText: "For God so loved the world.",
      aim: "To test preservation.",
      aims: ["Preserve the extracted aim."],
      introduction: "Introduction",
      studyGuide: ["First item"],
      nestedStudyGuide: [{
        marker: "1.",
        text: "Top-level question",
        level: 0,
        children: [{
          marker: "i.",
          text: "Nested question",
          level: 1,
          children: [],
        }],
      }],
      discussionQuestions: ["Discuss"],
      scriptureReferences: [{
        raw: "John 3:16",
        bookId: null,
        bookName: "John",
        chapter: 3,
        verseStart: 16,
        verseEnd: null,
        recognized: true,
        confidenceStatus: "high" as const,
        confidence: 1,
        translationLabel: null,
      }],
      conclusion: "Conclusion",
      prayerPoints: ["Pray for wisdom."],
      ...(sourcePageRange ? { sourcePageRange } : {}),
    };
  }

  beforeAll(async () => {
    publicityUser = await registerWithOffice("bs-lifecycle-publicity", "publicity-coordinator");
    memberUser = await registerWithOffice("bs-lifecycle-member");
  });

  afterAll(async () => {
    const userIds = [publicityUser?.id, memberUser?.id].filter((id): id is string => Boolean(id));
    if (userIds.length) {
      await db.delete(bibleStudies).where(inArray(bibleStudies.createdBy, userIds));
      await db.delete(bibleStudyImports).where(inArray(bibleStudyImports.id, importIds));
      await db.delete(bibleStudySeries).where(inArray(bibleStudySeries.createdBy, userIds));
      await db.delete(mediaAssets).where(inArray(mediaAssets.createdBy, userIds));
      await db.delete(auditLogs).where(inArray(auditLogs.actorId, userIds));
      await db.delete(userExecutiveOffices).where(inArray(userExecutiveOffices.userId, userIds));
      if (importIds.length) {
        await db.delete(systemEvents).where(or(...importIds.map((id) => like(systemEvents.message, `%${id}%`))));
      }
      await db.delete(users).where(inArray(users.id, userIds));
    }
  });

  it("supports listing, retrieving, reviewing, rejecting, validation and authorization", async () => {
    const pending = await createPendingImport("review");
    const list = await request(app)
      .get("/api/bible-study/imports?status=pending_review")
      .set("Cookie", publicityUser.cookie);
    expect(list.status).toBe(200);
    expect(list.body.data.some((row: { id: string }) => row.id === pending.id)).toBe(true);

    const detail = await request(app)
      .get(`/api/bible-study/imports/${pending.id}`)
      .set("Cookie", publicityUser.cookie);
    expect(detail.status).toBe(200);
    expect(detail.body.data.status).toBe("pending_review");

    const update = await request(app)
      .put(`/api/bible-study/imports/${pending.id}`)
      .set("Cookie", publicityUser.cookie)
      .send({ reviewedPayload: { title: "Reviewed title", notes: ["checked"] } });
    expect(update.status).toBe(200);
    expect(update.body.data.reviewedPayload.title).toBe("Reviewed title");

    const invalid = await request(app)
      .put(`/api/bible-study/imports/${pending.id}`)
      .set("Cookie", publicityUser.cookie)
      .send({ reviewedPayload: "not-an-object" });
    expect(invalid.status).toBe(400);

    const invalidAccept = await request(app)
      .post(`/api/bible-study/imports/${pending.id}/accept`)
      .set("Cookie", publicityUser.cookie)
      .send({});
    expect(invalidAccept.status).toBe(400);

    const rejectedImport = await createPendingImport("reject");
    const rejected = await request(app)
      .post(`/api/bible-study/imports/${rejectedImport.id}/reject`)
      .set("Cookie", publicityUser.cookie)
      .send({ reason: "Duplicate source document" });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.status).toBe("rejected");

    const missing = await request(app)
      .get("/api/bible-study/imports/00000000-0000-0000-0000-000000000000")
      .set("Cookie", publicityUser.cookie);
    expect(missing.status).toBe(404);

    const missingReject = await request(app)
      .post("/api/bible-study/imports/00000000-0000-0000-0000-000000000000/reject")
      .set("Cookie", publicityUser.cookie)
      .send({ reason: "Missing import" });
    expect(missingReject.status).toBe(404);

    const missingArchive = await request(app)
      .patch("/api/bible-study/series/00000000-0000-0000-0000-000000000000/archive")
      .set("Cookie", publicityUser.cookie);
    expect(missingArchive.status).toBe(404);

    const missingRestore = await request(app)
      .patch("/api/bible-study/series/00000000-0000-0000-0000-000000000000/restore")
      .set("Cookie", publicityUser.cookie);
    expect(missingRestore.status).toBe(404);

    const noSession = await request(app).get("/api/bible-study/imports");
    expect(noSession.status).toBe(401);

    const memberDenied = await request(app)
      .get("/api/bible-study/imports")
      .set("Cookie", memberUser.cookie);
    expect(memberDenied.status).toBe(403);

    const memberCannotArchive = await request(app)
      .patch("/api/bible-study/series/00000000-0000-0000-0000-000000000000/archive")
      .set("Cookie", memberUser.cookie);
    expect(memberCannotArchive.status).toBe(403);
  });

  it("attaches a recovered PDF archive to an existing pending duplicate", async () => {
    const sha256 = `archive-retry-${Date.now()}`.padEnd(64, "0").slice(0, 64);
    const initial = await createImport({
      originalFilename: "archive-retry.pdf",
      mimeType: "application/pdf",
      sizeBytes: 128,
      sha256,
      pageCount: 1,
      extractedPayload: { studies: [] },
    }, publicityUser.id);
    importIds.push(initial.import.id);
    expect(initial.import.archivePublicId).toBeNull();

    const retried = await createImport({
      originalFilename: "archive-retry.pdf",
      mimeType: "application/pdf",
      sizeBytes: 128,
      sha256,
      pageCount: 1,
      extractedPayload: { studies: [] },
      archiveProvider: "cloudinary",
      archivePublicId: "lifecycle/archive-retry",
      archiveUrl: "https://example.invalid/archive-retry.pdf",
      archiveFormat: "pdf",
      archiveBytes: 128,
    }, publicityUser.id);

    expect(retried.duplicate).toBe(true);
    expect(retried.import.id).toBe(initial.import.id);
    expect(retried.import).toMatchObject({
      status: "pending_review",
      archiveProvider: "cloudinary",
      archivePublicId: "lifecycle/archive-retry",
      archiveUrl: "https://example.invalid/archive-retry.pdf",
    });
  });

  it("accepts atomically, is idempotent under retry, and preserves lesson/document data through restore", async () => {
    const pending = await createPendingImport("accept");
    const review = await request(app)
      .put(`/api/bible-study/imports/${pending.id}`)
      .set("Cookie", publicityUser.cookie)
      .send({ reviewedPayload: { reviewerNote: "Reviewed without changing page ranges." } });
    expect(review.status).toBe(200);
    const acceptBody = {
      title: "Test import series",
      theme: "Faith",
      startDate,
      lessons: [
        acceptedLesson(1),
        acceptedLesson(2),
      ],
    };

    const [first, retry] = await Promise.all([
      request(app).post(`/api/bible-study/imports/${pending.id}/accept`).set("Cookie", publicityUser.cookie).send(acceptBody),
      request(app).post(`/api/bible-study/imports/${pending.id}/accept`).set("Cookie", publicityUser.cookie).send(acceptBody),
    ]);
    expect(first.status).toBe(201);
    expect(retry.status).toBe(201);
    const acceptedResponse = [first, retry].find((response) => response.body.data.duplicate === false)!;
    const duplicateResponse = [first, retry].find((response) => response.body.data.duplicate === true)!;
    expect(acceptedResponse.body.data.acceptedSeriesId).toBe(duplicateResponse.body.data.acceptedSeriesId);
    expect(acceptedResponse.body.data.lessons).toHaveLength(2);
    const seriesId = acceptedResponse.body.data.acceptedSeriesId as string;
    const savedLessons = acceptedResponse.body.data.lessons as Array<Record<string, any>>;
    expect(savedLessons.map((lesson) => lesson.scheduledDate)).toEqual(["2026-06-02", "2026-06-09"]);
    expect(savedLessons[0]).toMatchObject({
      sourcePageRange: { startPage: 7, endPage: 8 },
      nestedStudyGuide: acceptBody.lessons[0].nestedStudyGuide,
      prayerPoints: ["Pray for wisdom."],
      theme: "Faith",
      publicationStatus: "draft",
    });
    expect(savedLessons[0].outlineAssetId).toBeTruthy();

    const acceptedImport = await request(app)
      .get(`/api/bible-study/imports/${pending.id}`)
      .set("Cookie", publicityUser.cookie);
    expect(acceptedImport.body.data).toMatchObject({
      status: "accepted",
      acceptedSeriesId: seriesId,
      archivePublicId: "lifecycle/accept",
      extractedPayload: {
        document: {
          foreword: { text: "Foreword source" },
          preface: { text: "Preface source" },
          introductoryStudy: { text: "Intro source" },
        },
      },
    });

    const publish = await request(app)
      .patch(`/api/bible-study/${savedLessons[0].id}/publish`)
      .set("Cookie", publicityUser.cookie);
    expect(publish.status).toBe(200);

    const archive = await request(app)
      .patch(`/api/bible-study/series/${seriesId}/archive`)
      .set("Cookie", publicityUser.cookie);
    expect(archive.body.data.status).toBe("Archived");

    const restore = await request(app)
      .patch(`/api/bible-study/series/${seriesId}/restore`)
      .set("Cookie", publicityUser.cookie);
    expect(restore.body.data.status).toBe("Active");

    await db.update(bibleStudyImports)
      .set({ expiresAt: new Date("2020-01-01T00:00:00Z") })
      .where(eq(bibleStudyImports.id, pending.id));
    await cleanupExpiredBibleStudyImports(new Date());
    const retainedAccepted = await db.query.bibleStudyImports.findFirst({
      where: eq(bibleStudyImports.id, pending.id),
    });
    expect(retainedAccepted?.status).toBe("accepted");
    expect(await db.query.bibleStudySeries.findFirst({ where: eq(bibleStudySeries.id, seriesId) })).toBeDefined();

    const series = await request(app)
      .get(`/api/bible-study/series/${seriesId}`)
      .set("Cookie", publicityUser.cookie);
    expect(series.status).toBe(200);
    expect(series.body.data.lessons.map((lesson: { publicationStatus: string }) => lesson.publicationStatus))
      .toEqual(["published", "draft"]);
    expect(series.body.data.lessons[0].outlineAssetId).toBe(savedLessons[0].outlineAssetId);

    const originalPdf = await request(app)
      .get(`/api/bible-study/${savedLessons[0].id}/original-pdf`)
      .set("Cookie", memberUser.cookie);
    expect(originalPdf.status).toBe(200);
    expect(originalPdf.body.data).toMatchObject({
      originalFilename: "accept.pdf",
      mimeType: "application/pdf",
      pageProvenance: { startPage: 7, endPage: 8 },
    });

    const seriesList = await request(app)
      .get("/api/bible-study/series")
      .set("Cookie", memberUser.cookie);
    expect(seriesList.status).toBe(200);
    expect(seriesList.body.data.some((row: { id: string }) => row.id === seriesId)).toBe(true);
  });

  it("rolls back failed acceptance and retains the import for retry", async () => {
    const pending = await createPendingImport("rollback");
    const response = await request(app)
      .post(`/api/bible-study/imports/${pending.id}/accept`)
      .set("Cookie", publicityUser.cookie)
      .send({
        title: "Rollback test",
        theme: "Rollback test theme",
        startDate,
        academicSessionId: "missing-test-session",
        lessons: [acceptedLesson(1, { startPage: 1, endPage: 1 })],
      });
    expect(response.status).toBe(500);

    const currentImport = await request(app)
      .get(`/api/bible-study/imports/${pending.id}`)
      .set("Cookie", publicityUser.cookie);
    expect(currentImport.body.data.status).toBe("pending_review");
    expect(currentImport.body.data.acceptedSeriesId).toBeNull();
    const orphanSeries = await db.select({ id: bibleStudySeries.id })
      .from(bibleStudySeries)
      .where(and(eq(bibleStudySeries.title, "Rollback test"), eq(bibleStudySeries.createdBy, publicityUser.id)));
    expect(orphanSeries).toHaveLength(0);
    const orphanAsset = await db.query.mediaAssets.findFirst({
      where: eq(mediaAssets.publicId, "lifecycle/rollback"),
    });
    expect(orphanAsset).toBeUndefined();
  });

  it("expires only eligible imports and keeps referenced or accepted documents", async () => {
    const referencedPublicId = "lifecycle/referenced";
    const [referencedAsset] = await db.insert(mediaAssets).values({
      provider: "cloudinary",
      publicId: referencedPublicId,
      secureUrl: "https://example.invalid/referenced.pdf",
      resourceType: "raw",
      format: "pdf",
      originalFilename: "referenced.pdf",
      mimeType: "application/pdf",
      bytes: 128,
      width: null,
      height: null,
      category: "Document",
      createdBy: publicityUser.id,
    }).returning({ id: mediaAssets.id });
    const stale = await createPendingImport("stale", referencedPublicId);
    const blockedAssetDeletion = await request(app)
      .delete(`/api/media/assets/${referencedAsset.id}`)
      .set("Cookie", publicityUser.cookie);
    expect(blockedAssetDeletion.status).toBe(409);
    expect(blockedAssetDeletion.body.error.code).toBe("MEDIA_ASSET_IN_USE");
    expect(await db.query.mediaAssets.findFirst({ where: eq(mediaAssets.id, referencedAsset.id) })).toBeDefined();

    const accepted = await createPendingImport("accepted-retention");
    await db.update(bibleStudyImports)
      .set({ status: "accepted", expiresAt: new Date("2020-01-01T00:00:00Z") })
      .where(eq(bibleStudyImports.id, accepted.id));
    await db.update(bibleStudyImports)
      .set({ expiresAt: new Date("2020-01-01T00:00:00Z") })
      .where(eq(bibleStudyImports.id, stale.id));

    const cleanedCount = await cleanupExpiredBibleStudyImports(new Date());
    expect(cleanedCount).toBeGreaterThanOrEqual(1);

    const staleRow = await db.query.bibleStudyImports.findFirst({ where: eq(bibleStudyImports.id, stale.id) });
    expect(staleRow).toMatchObject({
      status: "expired",
      extractedPayload: {},
      archivePublicId: null,
    });
    const retainedAsset = await db.query.mediaAssets.findFirst({ where: eq(mediaAssets.publicId, referencedPublicId) });
    expect(retainedAsset).toBeDefined();
    const acceptedRow = await db.query.bibleStudyImports.findFirst({ where: eq(bibleStudyImports.id, accepted.id) });
    expect(acceptedRow?.status).toBe("accepted");

    const cleanupLog = await db.select({ id: systemEvents.id })
      .from(systemEvents)
      .where(like(systemEvents.message, `%${stale.id}%`));
    expect(cleanupLog.length).toBeGreaterThan(0);
  });
});
