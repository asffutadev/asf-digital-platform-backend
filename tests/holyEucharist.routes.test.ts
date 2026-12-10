import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { and, eq, inArray } from "drizzle-orm";

const mediaMocks = vi.hoisted(() => ({
  upload: vi.fn(),
  delete: vi.fn(),
}));

vi.mock("../src/modules/media/providers/index.js", () => ({
  mediaProvider: { upload: mediaMocks.upload, delete: mediaMocks.delete },
}));

import { app } from "../src/app.js";
import { db } from "../src/db/index.js";
import {
  auditLogs,
  holyEucharistActivation,
  holyEucharistDocuments,
  holyEucharistVersions,
  mediaAssets,
  userExecutiveOffices,
  users,
} from "../src/db/schema/index.js";
import { registerWithOffice } from "./helpers/officeUser.js";

const documentSlug = "anglican-holy-communion";
const pdfPath = join(process.cwd(), "scripts", "anglican-holy-communion.pdf");

function reviewedContent() {
  const node = (text: string, order: number) => ({
    id: randomUUID(),
    type: "text" as const,
    text,
    order,
    sourcePageRange: { startPage: 2, endPage: 2 },
    seasonTags: [],
    needsReview: false,
    reviewNotes: [],
  });
  return {
    schemaVersion: 1 as const,
    sections: [{
      id: randomUUID(),
      title: "Test reviewed order",
      kind: "main_order" as const,
      order: 0,
      sourcePageRange: { startPage: 2, endPage: 2 },
      seasonTags: [],
      nodes: [{
        id: randomUUID(),
        type: "alternative_group" as const,
        label: "Test alternatives",
        order: 0,
        sourcePageRange: { startPage: 2, endPage: 2 },
        seasonTags: [],
        needsReview: false,
        reviewNotes: [],
        branches: [
          { id: randomUUID(), label: "Primary", order: 0, enabled: true, primary: true, nodes: [node("Primary response", 0)] },
          { id: randomUUID(), label: "Disabled alternative", order: 1, enabled: false, primary: false, nodes: [node("Preserved response", 0)] },
        ],
      }],
    }],
  };
}

describe("Holy Eucharist lifecycle routes on the isolated test database", () => {
  let publicityUser: Awaited<ReturnType<typeof registerWithOffice>> | undefined;
  let memberUser: Awaited<ReturnType<typeof registerWithOffice>> | undefined;
  let documentIsOwned = false;
  let activationWasInitiallyAbsent = false;
  let documentId: string | undefined;
  const createdVersionIds: string[] = [];

  beforeAll(async () => {
    const [existingDocument] = await db
      .select({ id: holyEucharistDocuments.id })
      .from(holyEucharistDocuments)
      .where(eq(holyEucharistDocuments.slug, documentSlug))
      .limit(1);
    const [existingActivation] = await db
      .select({ id: holyEucharistActivation.id })
      .from(holyEucharistActivation)
      .where(eq(holyEucharistActivation.id, 1))
      .limit(1);
    expect(existingDocument).toBeUndefined();
    expect(existingActivation).toBeUndefined();
    documentIsOwned = true;
    activationWasInitiallyAbsent = true;

    publicityUser = await registerWithOffice("holy-eucharist", "publicity-coordinator");
    memberUser = await registerWithOffice("holy-eucharist-member");

    mediaMocks.upload.mockImplementation(async ({ filename, checksumSha256 }) => ({
      provider: "cloudinary",
      publicId: `vitest/holy-eucharist/${randomUUID()}`,
      secureUrl: `https://media.example.invalid/${encodeURIComponent(filename)}`,
      resourceType: "raw",
      format: "pdf",
      bytes: 1024,
      width: null,
      height: null,
      checksumSha256,
    }));
    mediaMocks.delete.mockResolvedValue(undefined);
  });

  afterAll(async () => {
    const userIds = [publicityUser?.id, memberUser?.id].filter((id): id is string => Boolean(id));
    if (activationWasInitiallyAbsent && userIds.length) {
      await db.delete(holyEucharistActivation).where(and(
        eq(holyEucharistActivation.id, 1),
        inArray(holyEucharistActivation.updatedBy, userIds),
      ));
    }

    if (documentIsOwned && documentId && createdVersionIds.length) {
      const versions = await db
        .select({ id: holyEucharistVersions.id, assetId: holyEucharistVersions.originalPdfAssetId })
        .from(holyEucharistVersions)
        .where(inArray(holyEucharistVersions.id, createdVersionIds));
      if (versions.length && userIds.length) {
        await db.delete(auditLogs).where(and(
          inArray(auditLogs.actorId, userIds),
          eq(auditLogs.targetType, "holy_eucharist_version"),
        ));
      }
      if (versions.length) {
        await db.delete(holyEucharistVersions).where(inArray(
          holyEucharistVersions.id,
          versions.map((version) => version.id),
        ));
        await db.delete(mediaAssets).where(inArray(
          mediaAssets.id,
          versions.map((version) => version.assetId),
        ));
      }
      const [remainingVersion] = await db
        .select({ id: holyEucharistVersions.id })
        .from(holyEucharistVersions)
        .where(eq(holyEucharistVersions.documentId, documentId))
        .limit(1);
      if (!remainingVersion) {
        await db.delete(holyEucharistDocuments).where(eq(holyEucharistDocuments.id, documentId));
      }
    }

    if (userIds.length) {
      await db.delete(auditLogs).where(inArray(auditLogs.actorId, userIds));
      await db.delete(userExecutiveOffices).where(inArray(userExecutiveOffices.userId, userIds));
      await db.delete(users).where(inArray(users.id, userIds));
    }
  });

  it("validates access and input, persists a draft transactionally, and completes review/publication/activation", async () => {
    const publicityCookie = publicityUser!.cookie;
    const memberCookie = memberUser!.cookie;

    const unauthenticatedList = await request(app).get("/api/holy-eucharist/admin/versions");
    expect(unauthenticatedList.status).toBe(401);
    const unauthenticatedMember = await request(app).get("/api/holy-eucharist/");
    expect(unauthenticatedMember.status).toBe(401);
    const unauthenticatedAvailability = await request(app).get("/api/holy-eucharist/availability");
    expect(unauthenticatedAvailability.status).toBe(401);

    const missingAdminActivation = await request(app)
      .get("/api/holy-eucharist/admin/activation")
      .set("Cookie", publicityCookie);
    expect(missingAdminActivation.status).toBe(200);
    expect(missingAdminActivation.body.data.available).toBe(false);

    const memberDenied = await request(app)
      .get("/api/holy-eucharist/admin/versions")
      .set("Cookie", memberCookie);
    expect(memberDenied.status).toBe(403);

    const invalidList = await request(app)
      .get("/api/holy-eucharist/admin/versions?page=0")
      .set("Cookie", publicityCookie);
    expect(invalidList.status).toBe(400);

    const missingFile = await request(app)
      .post("/api/holy-eucharist/admin/versions")
      .set("Cookie", publicityCookie);
    expect(missingFile.status).toBe(400);
    expect(missingFile.body.error.code).toBe("NO_FILE");

    const invalidPdf = await request(app)
      .post("/api/holy-eucharist/admin/versions")
      .set("Cookie", publicityCookie)
      .attach("file", Buffer.from("not a PDF"), {
        filename: "invalid.pdf",
        contentType: "application/pdf",
      });
    expect(invalidPdf.status).toBe(400);
    expect(invalidPdf.body.error.code).toBe("INVALID_PDF");

    const originalUpload = mediaMocks.upload.getMockImplementation();
    mediaMocks.upload.mockImplementationOnce(async () => ({
      provider: "cloudinary",
      publicId: `vitest/holy-eucharist/rollback/${randomUUID()}`,
      secureUrl: "https://media.example.invalid/rollback.pdf",
      resourceType: "raw",
      format: "x".repeat(60),
      bytes: 1024,
      width: null,
      height: null,
    }));
    const failedImport = await (async () => {
      const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
      try {
        return await request(app)
          .post("/api/holy-eucharist/admin/versions")
          .set("Cookie", publicityCookie)
          .attach("file", pdfPath);
      } finally {
        errorLog.mockRestore();
      }
    })();
    expect(failedImport.status).toBe(500);
    expect(mediaMocks.delete).toHaveBeenCalledTimes(1);
    const [documentAfterRollback] = await db
      .select({ id: holyEucharistDocuments.id })
      .from(holyEucharistDocuments)
      .where(eq(holyEucharistDocuments.slug, documentSlug))
      .limit(1);
    expect(documentAfterRollback).toBeUndefined();
    const assetsAfterRollback = await db
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(eq(mediaAssets.createdBy, publicityUser!.id));
    expect(assetsAfterRollback).toHaveLength(0);
    if (originalUpload) mediaMocks.upload.mockImplementation(originalUpload);

    const imported = await request(app)
      .post("/api/holy-eucharist/admin/versions")
      .set("Cookie", publicityCookie)
      .attach("file", pdfPath);
    expect(imported.status).toBe(201);
    const versionId = imported.body.data.version.id as string;
    documentId = imported.body.data.version.document.id as string;
    createdVersionIds.push(versionId);
    expect(imported.body.data.version).toMatchObject({
      status: "draft",
      pageCount: 29,
      originalPdf: { resourceType: "raw", mimeType: "application/pdf" },
    });

    const listed = await request(app)
      .get("/api/holy-eucharist/admin/versions?page=1&limit=20")
      .set("Cookie", publicityCookie);
    expect(listed.status).toBe(200);
    expect(listed.body.data.some((row: { id: string }) => row.id === versionId)).toBe(true);

    const retrieved = await request(app)
      .get(`/api/holy-eucharist/admin/versions/${versionId}`)
      .set("Cookie", publicityCookie);
    expect(retrieved.status).toBe(200);
    expect(retrieved.body.data.originalPdf.url).toContain("anglican-holy-communion.pdf");

    const invalidId = await request(app)
      .get("/api/holy-eucharist/admin/versions/not-a-uuid")
      .set("Cookie", publicityCookie);
    expect(invalidId.status).toBe(400);

    const missingVersion = await request(app)
      .get("/api/holy-eucharist/admin/versions/00000000-0000-4000-8000-000000000000")
      .set("Cookie", publicityCookie);
    expect(missingVersion.status).toBe(404);
    const missingRevision = await request(app)
      .post("/api/holy-eucharist/admin/versions/00000000-0000-4000-8000-000000000000/revise")
      .set("Cookie", publicityCookie);
    expect(missingRevision.status).toBe(404);

    const invalidContent = await request(app)
      .put(`/api/holy-eucharist/admin/versions/${versionId}`)
      .set("Cookie", publicityCookie)
      .send({ content: { schemaVersion: 1, sections: [] } });
    expect(invalidContent.status).toBe(400);

    const approvalWithUnresolvedExtraction = await request(app)
      .post(`/api/holy-eucharist/admin/versions/${versionId}/approve`)
      .set("Cookie", publicityCookie);
    expect(approvalWithUnresolvedExtraction.status).toBe(409);
    expect(approvalWithUnresolvedExtraction.body.error.code).toBe("HOLY_EUCHARIST_REVIEW_REQUIRED");

    const updated = await request(app)
      .put(`/api/holy-eucharist/admin/versions/${versionId}`)
      .set("Cookie", publicityCookie)
      .send({ content: reviewedContent() });
    expect(updated.status).toBe(200);
    expect(updated.body.data.content.sections[0].nodes[0].branches).toHaveLength(2);

    const invalidApproval = await request(app)
      .post(`/api/holy-eucharist/admin/versions/${versionId}/publish`)
      .set("Cookie", publicityCookie);
    expect(invalidApproval.status).toBe(409);
    expect(invalidApproval.body.error.code).toBe("HOLY_EUCHARIST_VERSION_NOT_PUBLISHABLE");

    const enableBeforePublish = await request(app)
      .put("/api/holy-eucharist/admin/activation")
      .set("Cookie", publicityCookie)
      .send({ enabled: true });
    expect(enableBeforePublish.status).toBe(409);
    expect(enableBeforePublish.body.error.code).toBe("HOLY_EUCHARIST_NOT_PUBLISHED");

    const invalidActivation = await request(app)
      .put("/api/holy-eucharist/admin/activation")
      .set("Cookie", publicityCookie)
      .send({ enabled: true, expiresAt: "2099-01-01T00:00:00Z" });
    expect(invalidActivation.status).toBe(400);

    const approved = await request(app)
      .post(`/api/holy-eucharist/admin/versions/${versionId}/approve`)
      .set("Cookie", publicityCookie);
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe("approved");

    const published = await request(app)
      .post(`/api/holy-eucharist/admin/versions/${versionId}/publish`)
      .set("Cookie", publicityCookie);
    expect(published.status).toBe(200);
    expect(published.body.data.status).toBe("published");

    const editPublishedVersion = await request(app)
      .put(`/api/holy-eucharist/admin/versions/${versionId}`)
      .set("Cookie", publicityCookie)
      .send({ content: reviewedContent() });
    expect(editPublishedVersion.status).toBe(409);
    expect(editPublishedVersion.body.error.code).toBe("HOLY_EUCHARIST_VERSION_NOT_EDITABLE");

    const unavailableBeforeActivation = await request(app)
      .get("/api/holy-eucharist/")
      .set("Cookie", memberCookie);
    expect(unavailableBeforeActivation.status).toBe(503);

    const activation = await request(app)
      .put("/api/holy-eucharist/admin/activation")
      .set("Cookie", publicityCookie)
      .send({ enabled: true });
    expect(activation.status).toBe(200);
    const enabledAt = new Date(activation.body.data.enabledAt).getTime();
    const expiresAt = new Date(activation.body.data.expiresAt).getTime();
    expect(activation.body.data.available).toBe(true);
    expect(expiresAt - enabledAt).toBe(48 * 60 * 60 * 1000);
    const availability = await request(app)
      .get("/api/holy-eucharist/availability")
      .set("Cookie", memberCookie);
    expect(availability.status).toBe(200);
    expect(availability.body.data.available).toBe(true);

    const memberContent = await request(app)
      .get("/api/holy-eucharist/")
      .set("Cookie", memberCookie);
    expect(memberContent.status).toBe(200);
    expect(memberContent.body.data.content.sections[0].nodes[0].branches.map(
      (branch: { label: string }) => branch.label,
    )).toEqual(["Primary"]);

    const revised = await request(app)
      .post(`/api/holy-eucharist/admin/versions/${versionId}/revise`)
      .set("Cookie", publicityCookie);
    expect(revised.status).toBe(201);
    const revisedId = revised.body.data.id as string;
    createdVersionIds.push(revisedId);
    expect(revised.body.data.originalPdf.id).toBe(imported.body.data.version.originalPdf.id);

    const updateRevision = await request(app)
      .put(`/api/holy-eucharist/admin/versions/${revisedId}`)
      .set("Cookie", publicityCookie)
      .send({ content: reviewedContent() });
    expect(updateRevision.status).toBe(200);

    const approveRevision = await request(app)
      .post(`/api/holy-eucharist/admin/versions/${revisedId}/approve`)
      .set("Cookie", publicityCookie);
    expect(approveRevision.status).toBe(200);
    const publishRevision = await request(app)
      .post(`/api/holy-eucharist/admin/versions/${revisedId}/publish`)
      .set("Cookie", publicityCookie);
    expect(publishRevision.status).toBe(200);

    const archivedPreviousVersion = await request(app)
      .get(`/api/holy-eucharist/admin/versions/${versionId}`)
      .set("Cookie", publicityCookie);
    expect(archivedPreviousVersion.body.data.status).toBe("archived");

    const disabled = await request(app)
      .put("/api/holy-eucharist/admin/activation")
      .set("Cookie", publicityCookie)
      .send({ enabled: false });
    expect(disabled.status).toBe(200);
    expect(disabled.body.data.available).toBe(false);
    const unavailableAfterDisable = await request(app)
      .get("/api/holy-eucharist/")
      .set("Cookie", memberCookie);
    expect(unavailableAfterDisable.status).toBe(503);
  });
});
