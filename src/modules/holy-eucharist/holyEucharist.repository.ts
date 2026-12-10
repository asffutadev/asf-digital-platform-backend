import { and, asc, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import type { Transaction } from "../../db/index.js";
import {
  auditLogs,
  holyEucharistActivation,
  holyEucharistDocuments,
  holyEucharistVersions,
  mediaAssets,
} from "../../db/schema/index.js";
import type { HolyEucharistContent } from "../../types/holyEucharist.js";
import { collectHolyEucharistReviewIssues } from "./holyEucharist.validation.js";

type Executor = typeof db | Transaction;

export const HOLY_EUCHARIST_DOCUMENT_SLUG = "anglican-holy-communion";
export const HOLY_EUCHARIST_DOCUMENT_TITLE = "The Order for Holy Communion or the Eucharist";

export async function getVersionById(executor: Executor, id: string, lock = false) {
  const query = executor.select().from(holyEucharistVersions).where(eq(holyEucharistVersions.id, id)).limit(1);
  const [version] = lock ? await query.for("update") : await query;
  return version ?? null;
}

export async function getAdminVersion(id: string) {
  const [row] = await db
    .select({ version: holyEucharistVersions, document: holyEucharistDocuments, asset: mediaAssets })
    .from(holyEucharistVersions)
    .innerJoin(holyEucharistDocuments, eq(holyEucharistVersions.documentId, holyEucharistDocuments.id))
    .innerJoin(mediaAssets, eq(holyEucharistVersions.originalPdfAssetId, mediaAssets.id))
    .where(eq(holyEucharistVersions.id, id))
    .limit(1);
  return row ?? null;
}

export async function listAdminVersions(page: number, limit: number) {
  const offset = (page - 1) * limit;
  const [rows, totalRows] = await Promise.all([
    db
      .select({ version: holyEucharistVersions, document: holyEucharistDocuments, asset: mediaAssets })
      .from(holyEucharistVersions)
      .innerJoin(holyEucharistDocuments, eq(holyEucharistVersions.documentId, holyEucharistDocuments.id))
      .innerJoin(mediaAssets, eq(holyEucharistVersions.originalPdfAssetId, mediaAssets.id))
      .orderBy(desc(holyEucharistVersions.version))
      .limit(limit)
      .offset(offset),
    db.select({ count: count() }).from(holyEucharistVersions),
  ]);
  return { rows, total: Number(totalRows[0]?.count ?? 0) };
}

export async function createVersion(input: {
  media: {
    provider: string;
    publicId: string;
    secureUrl: string;
    resourceType: string;
    format: string;
    originalFilename: string;
    mimeType: string;
    bytes: number;
    sha256: string;
  };
  content: HolyEucharistContent;
  extractionWarnings: string[];
  pageCount: number;
  createdBy: string;
}) {
  return db.transaction(async (tx) => {
    const [document] = await tx
      .insert(holyEucharistDocuments)
      .values({ slug: HOLY_EUCHARIST_DOCUMENT_SLUG, title: HOLY_EUCHARIST_DOCUMENT_TITLE })
      .onConflictDoUpdate({
        target: holyEucharistDocuments.slug,
        set: { updatedAt: new Date() },
      })
      .returning();

    const [lockedDocument] = await tx
      .select()
      .from(holyEucharistDocuments)
      .where(eq(holyEucharistDocuments.id, document.id))
      .for("update");
    const [latest] = await tx
      .select({ version: sql<number>`coalesce(max(${holyEucharistVersions.version}), 0)` })
      .from(holyEucharistVersions)
      .where(eq(holyEucharistVersions.documentId, lockedDocument.id));
    const [asset] = await tx
      .insert(mediaAssets)
      .values({
        provider: input.media.provider,
        publicId: input.media.publicId,
        secureUrl: input.media.secureUrl,
        resourceType: input.media.resourceType,
        format: input.media.format,
        originalFilename: input.media.originalFilename,
        mimeType: input.media.mimeType,
        bytes: input.media.bytes,
        category: "Holy Eucharist",
        tags: ["holy-eucharist", "source-pdf"],
        createdBy: input.createdBy,
      })
      .returning();
    const [version] = await tx
      .insert(holyEucharistVersions)
      .values({
        documentId: lockedDocument.id,
        version: Number(latest?.version ?? 0) + 1,
        status: "draft",
        content: input.content,
        extractionWarnings: input.extractionWarnings,
        originalPdfAssetId: asset.id,
        sha256: input.media.sha256,
        pageCount: input.pageCount,
        createdBy: input.createdBy,
      })
      .returning();
    await tx.insert(auditLogs).values({
      actorId: input.createdBy,
      action: "holy_eucharist.import",
      targetType: "holy_eucharist_version",
      targetId: version.id,
      metadata: { version: version.version, pageCount: version.pageCount, sha256: version.sha256 },
    });
    return { version, document: lockedDocument, asset };
  });
}

export async function reviseVersion(sourceId: string, actorId: string) {
  return db.transaction(async (tx) => {
    const source = await getVersionById(tx, sourceId, true);
    if (!source) return null;
    const [document] = await tx
      .select()
      .from(holyEucharistDocuments)
      .where(eq(holyEucharistDocuments.id, source.documentId))
      .for("update");
    const [latest] = await tx
      .select({ version: sql<number>`coalesce(max(${holyEucharistVersions.version}), 0)` })
      .from(holyEucharistVersions)
      .where(eq(holyEucharistVersions.documentId, document.id));
    const [version] = await tx
      .insert(holyEucharistVersions)
      .values({
        documentId: document.id,
        version: Number(latest?.version ?? 0) + 1,
        status: "draft",
        content: source.content,
        extractionWarnings: source.extractionWarnings,
        originalPdfAssetId: source.originalPdfAssetId,
        sha256: source.sha256,
        pageCount: source.pageCount,
        createdBy: actorId,
      })
      .returning();
    await tx.insert(auditLogs).values({
      actorId,
      action: "holy_eucharist.revise",
      targetType: "holy_eucharist_version",
      targetId: version.id,
      metadata: { sourceVersionId: source.id, version: version.version },
    });
    return version;
  });
}

export async function updateVersionContent(id: string, content: HolyEucharistContent, actorId: string) {
  return db.transaction(async (tx) => {
    const current = await getVersionById(tx, id, true);
    if (!current) return null;
    if (current.status !== "draft") return { conflict: true as const };
    const [version] = await tx
      .update(holyEucharistVersions)
      .set({ content, updatedAt: new Date() })
      .where(eq(holyEucharistVersions.id, id))
      .returning();
    await tx.insert(auditLogs).values({
      actorId,
      action: "holy_eucharist.review_update",
      targetType: "holy_eucharist_version",
      targetId: id,
      metadata: { version: current.version },
    });
    return { version };
  });
}

export async function transitionVersion(id: string, actorId: string, action: "approve" | "publish") {
  return db.transaction(async (tx) => {
    const current = await getVersionById(tx, id, true);
    if (!current) return null;
    const expectedStatus = action === "approve" ? "draft" : "approved";
    if (current.status !== expectedStatus) return { conflict: current.status } as const;

    if (action === "approve") {
      const reviewIssues = collectHolyEucharistReviewIssues(current.content);
      if (current.content.sections.some((section) => section.nodes.length === 0)) {
        reviewIssues.push("Every section must contain reviewed content before approval.");
      }
      if (reviewIssues.length) return { reviewIssues } as const;
      const now = new Date();
      const [version] = await tx
        .update(holyEucharistVersions)
        .set({ status: "approved", approvedBy: actorId, approvedAt: now, updatedAt: now })
        .where(eq(holyEucharistVersions.id, id))
        .returning();
      await tx.insert(auditLogs).values({
        actorId,
        action: "holy_eucharist.approve",
        targetType: "holy_eucharist_version",
        targetId: id,
        metadata: { version: current.version },
      });
      return { version };
    }

    await tx
      .update(holyEucharistVersions)
      .set({ status: "archived", updatedAt: new Date() })
      .where(and(
        eq(holyEucharistVersions.documentId, current.documentId),
        eq(holyEucharistVersions.status, "published"),
      ));
    const [version] = await tx
      .update(holyEucharistVersions)
      .set({ status: "published", publishedAt: new Date(), updatedAt: new Date() })
      .where(eq(holyEucharistVersions.id, id))
      .returning();
    await tx.insert(auditLogs).values({
      actorId,
      action: "holy_eucharist.publish",
      targetType: "holy_eucharist_version",
      targetId: id,
      metadata: { version: current.version },
    });
    return { version };
  });
}

export async function getActivation() {
  const [row] = await db.select().from(holyEucharistActivation).where(eq(holyEucharistActivation.id, 1)).limit(1);
  return row ?? null;
}

export async function getActivationState() {
  return getActivationStateWithExecutor(db);
}

export async function setActivation(enabled: boolean, actorId: string) {
  return db.transaction(async (tx) => {
    if (enabled) {
      const [published] = await tx
        .select({ id: holyEucharistVersions.id })
        .from(holyEucharistVersions)
        .innerJoin(holyEucharistDocuments, eq(holyEucharistVersions.documentId, holyEucharistDocuments.id))
        .where(and(
          eq(holyEucharistDocuments.slug, HOLY_EUCHARIST_DOCUMENT_SLUG),
          eq(holyEucharistVersions.status, "published"),
        ))
        .limit(1);
      if (!published) return { conflict: "HOLY_EUCHARIST_NOT_PUBLISHED" as const };

      await tx
        .insert(holyEucharistActivation)
        .values({
          id: 1,
          enabledAt: sql`now()`,
          expiresAt: sql`now() + interval '48 hours'`,
          disabledAt: null,
          updatedBy: actorId,
          updatedAt: sql`now()`,
        })
        .onConflictDoUpdate({
          target: holyEucharistActivation.id,
          set: {
            enabledAt: sql`now()`,
            expiresAt: sql`now() + interval '48 hours'`,
            disabledAt: null,
            updatedBy: actorId,
            updatedAt: sql`now()`,
          },
        });
    } else {
      await tx
        .insert(holyEucharistActivation)
        .values({ id: 1, disabledAt: sql`now()`, updatedBy: actorId, updatedAt: sql`now()` })
        .onConflictDoUpdate({
          target: holyEucharistActivation.id,
          set: { disabledAt: sql`now()`, updatedBy: actorId, updatedAt: sql`now()` },
        });
    }
    await tx.insert(auditLogs).values({
      actorId,
      action: enabled ? "holy_eucharist.enable" : "holy_eucharist.disable",
      targetType: "holy_eucharist_activation",
      targetId: "1",
      metadata: { durationHours: enabled ? 48 : null },
    });
    return getActivationStateWithExecutor(tx);
  });
}

async function getActivationStateWithExecutor(executor: Executor) {
  const [row] = await executor
    .select({
      enabledAt: holyEucharistActivation.enabledAt,
      expiresAt: holyEucharistActivation.expiresAt,
      disabledAt: holyEucharistActivation.disabledAt,
      available: sql<boolean>`
        ${holyEucharistActivation.enabledAt} IS NOT NULL
        AND ${holyEucharistActivation.expiresAt} IS NOT NULL
        AND ${holyEucharistActivation.disabledAt} IS NULL
        AND ${holyEucharistActivation.expiresAt} > now()
      `,
    })
    .from(holyEucharistActivation)
    .where(eq(holyEucharistActivation.id, 1))
    .limit(1);
  return {
    available: row?.available ?? false,
    enabledAt: row?.enabledAt ?? null,
    expiresAt: row?.expiresAt ?? null,
    disabledAt: row?.disabledAt ?? null,
  };
}

export async function getActivePublishedContent() {
  const [row] = await db
    .select({
      version: holyEucharistVersions,
      document: holyEucharistDocuments,
      enabledAt: holyEucharistActivation.enabledAt,
      expiresAt: holyEucharistActivation.expiresAt,
    })
    .from(holyEucharistActivation)
    .innerJoin(holyEucharistVersions, eq(holyEucharistVersions.status, "published"))
    .innerJoin(holyEucharistDocuments, eq(holyEucharistDocuments.id, holyEucharistVersions.documentId))
    .where(and(
      eq(holyEucharistActivation.id, 1),
      isNull(holyEucharistActivation.disabledAt),
      gt(holyEucharistActivation.expiresAt, sql`now()`),
      eq(holyEucharistDocuments.slug, HOLY_EUCHARIST_DOCUMENT_SLUG),
    ))
    .limit(1);
  return row ?? null;
}
