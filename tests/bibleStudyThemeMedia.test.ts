import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { app } from "../src/app.js";
import { db } from "../src/db/index.js";
import { auditLogs, mediaAssets, mediaPlacements, userExecutiveOffices, users } from "../src/db/schema/index.js";
import { mediaProvider } from "../src/modules/media/providers/index.js";
import { registerWithOffice } from "./helpers/officeUser.js";

vi.setConfig({ testTimeout: 300_000 });

const SAMPLE_IMAGE = path.resolve("tests/fixtures/sample-image.jpg");
const BIBLE_STUDY_THEME_KEY = "public.bible-study.theme";
const testPlacementKey = `test.bible-study-theme-${randomUUID()}`;
const testUserIds: string[] = [];
const uploadedAssetIds: string[] = [];
let publicityCookie: string;
let memberCookie: string;

let uploadCount = 0;
const uploadSpy = vi.spyOn(mediaProvider, "upload").mockImplementation(async (input) => {
  const suffix = ++uploadCount;
  return {
    provider: "cloudinary",
    publicId: `vitest/bible-study-theme-${suffix}-${randomUUID()}`,
    secureUrl: `https://res.cloudinary.com/test/image/upload/bible-study-theme-${suffix}.jpg`,
    resourceType: input.resourceType,
    format: "jpg",
    bytes: 1024,
    width: 640,
    height: 480,
  };
});

beforeAll(async () => {
  await db.insert(mediaPlacements).values({
    key: testPlacementKey,
    label: "Vitest Bible Study theme",
    description: "Isolated placement used by the Bible Study theme media test",
  });
  const publicity = await registerWithOffice("theme-publicity", "publicity-coordinator");
  const member = await registerWithOffice("theme-member");
  testUserIds.push(publicity.id, member.id);
  publicityCookie = publicity.cookie;
  memberCookie = member.cookie;
});

afterAll(async () => {
  uploadSpy.mockRestore();
  await db.update(mediaPlacements)
    .set({ currentAssetId: null, assignedBy: null })
    .where(eq(mediaPlacements.key, testPlacementKey));
  await db.delete(mediaPlacements).where(eq(mediaPlacements.key, testPlacementKey));
  if (uploadedAssetIds.length > 0) {
    await db.delete(mediaAssets).where(inArray(mediaAssets.id, uploadedAssetIds));
  }
  if (testUserIds.length > 0) {
    await db.delete(auditLogs).where(inArray(auditLogs.actorId, testUserIds));
    await db.delete(userExecutiveOffices).where(inArray(userExecutiveOffices.userId, testUserIds));
    await db.delete(users).where(inArray(users.id, testUserIds));
  }
});

describe("Bible Study theme media placement", () => {
  it("provisions the public theme slot without assigning or changing an asset", async () => {
    const placement = await request(app).get(`/api/media/placements/${BIBLE_STUDY_THEME_KEY}`);
    expect(placement.status).toBe(200);
    expect(placement.body.data).toMatchObject({
      key: BIBLE_STUDY_THEME_KEY,
      asset: null,
    });
  });

  it("uploads through the backend provider, replaces the assignment, then unassigns without deleting assets", async () => {
    const firstUpload = await request(app)
      .post("/api/media/assets")
      .set("Cookie", publicityCookie)
      .attach("file", SAMPLE_IMAGE)
      .field("altText", "First test theme image");
    expect(firstUpload.status).toBe(201);
    const firstAssetId = firstUpload.body.data.id as string;
    uploadedAssetIds.push(firstAssetId);

    const memberAssignment = await request(app)
      .put(`/api/media/placements/${testPlacementKey}`)
      .set("Cookie", memberCookie)
      .send({ assetId: firstAssetId });
    expect(memberAssignment.status).toBe(403);

    const firstAssignment = await request(app)
      .put(`/api/media/placements/${testPlacementKey}`)
      .set("Cookie", publicityCookie)
      .send({ assetId: firstAssetId });
    expect(firstAssignment.status).toBe(200);
    expect(firstAssignment.body.data.asset.id).toBe(firstAssetId);

    const secondUpload = await request(app)
      .post("/api/media/assets")
      .set("Cookie", publicityCookie)
      .attach("file", SAMPLE_IMAGE)
      .field("altText", "Replacement test theme image");
    expect(secondUpload.status).toBe(201);
    const secondAssetId = secondUpload.body.data.id as string;
    uploadedAssetIds.push(secondAssetId);

    const replacement = await request(app)
      .put(`/api/media/placements/${testPlacementKey}`)
      .set("Cookie", publicityCookie)
      .send({ assetId: secondAssetId });
    expect(replacement.status).toBe(200);
    expect(replacement.body.data.asset.id).toBe(secondAssetId);

    const blockedAssetDeletion = await request(app)
      .delete(`/api/media/assets/${secondAssetId}`)
      .set("Cookie", publicityCookie);
    expect(blockedAssetDeletion.status).toBe(409);
    expect(blockedAssetDeletion.body.error.code).toBe("MEDIA_ASSET_IN_USE");

    const memberRemoval = await request(app)
      .delete(`/api/media/placements/${testPlacementKey}`)
      .set("Cookie", memberCookie);
    expect(memberRemoval.status).toBe(403);

    const removal = await request(app)
      .delete(`/api/media/placements/${testPlacementKey}`)
      .set("Cookie", publicityCookie);
    expect(removal.status).toBe(200);
    expect(removal.body.data).toMatchObject({ key: testPlacementKey, asset: null });

    for (const assetId of [firstAssetId, secondAssetId]) {
      const asset = await request(app)
        .get(`/api/media/assets/${assetId}`)
        .set("Cookie", publicityCookie);
      expect(asset.status).toBe(200);
      expect(asset.body.data.id).toBe(assetId);
    }

    expect(uploadSpy).toHaveBeenCalledTimes(2);
    expect(uploadSpy.mock.calls[0][0].resourceType).toBe("image");
  });
});
