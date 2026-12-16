import { db } from "../../db/index.js";
import { bibleStudies, bibleStudySeries, bibleStudyImports, mediaAssets } from "../../db/schema/index.js";
import { eq, and, asc, desc, count, inArray, isNull, sql } from "drizzle-orm";
import type { Transaction } from "../../db/index.js";
import { AppError } from "../../errors/appError.js";
import { recordAudit } from "../../utils/auditLog.js";
import { generateWeeklySchedule } from "../../utils/bibleStudySchedule.js";
import type { CreateSeriesInput, UpdateSeriesInput } from "./bibleStudy.validation.js";

export async function listStudies(includeUnpublished: boolean, page: number, limit: number, status?: "draft" | "published" | "archived") {
  const conditions = [];
  if (!includeUnpublished) conditions.push(eq(bibleStudies.publicationStatus, "published"));
  if (status) conditions.push(eq(bibleStudies.publicationStatus, status));
  const where = conditions.length ? and(...conditions) : undefined;
  const offset = (page - 1) * limit;
  const [data, totalRows] = await Promise.all([
    db.query.bibleStudies.findMany({ where, orderBy: [desc(bibleStudies.studyDate)], limit, offset }),
    db.select({ count: count() }).from(bibleStudies).where(where),
  ]);
  return { data, total: Number(totalRows[0]?.count ?? 0) };
}

export async function findCurrentStudy() {
  const today = new Date().toISOString().slice(0, 10);
  const rows = await db
    .select()
    .from(bibleStudies)
    .where(and(eq(bibleStudies.publicationStatus, "published"), eq(bibleStudies.scheduledDate, today)))
    .orderBy(desc(bibleStudies.publishedAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function findById(id: string) {
  return db.query.bibleStudies.findFirst({ where: eq(bibleStudies.id, id) });
}

export async function create(input: any, createdBy: string) {
  const [study] = await db.insert(bibleStudies).values({ ...input, createdBy }).returning();
  return study;
}

export async function update(id: string, input: any) {
  const [study] = await db
    .update(bibleStudies)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(bibleStudies.id, id))
    .returning();
  return study;
}

export async function publish(id: string, publishedBy: string) {
  const [study] = await db
    .update(bibleStudies)
    .set({ publicationStatus: "published", publishedBy, publishedAt: new Date(), updatedAt: new Date() })
    .where(eq(bibleStudies.id, id))
    .returning();
  return study;
}

export async function setStatus(id: string, publicationStatus: "draft" | "archived") {
  const [study] = await db
    .update(bibleStudies)
    .set({ publicationStatus, updatedAt: new Date() })
    .where(eq(bibleStudies.id, id))
    .returning();
  return study;
}

// ---- Bible Study Series ----

export async function createSeriesTx(tx: Transaction, input: { title: string; theme?: string; startDate: string; academicSessionId?: string }, createdBy: string) {
  const [series] = await tx
    .insert(bibleStudySeries)
    .values({ ...input, createdBy })
    .returning();
  return series;
}

export async function bulkCreateLessonsTx(tx: Transaction, seriesId: string, lessons: any[], createdBy: string) {
  const rows = lessons.map((lesson) => ({ ...lesson, seriesId, createdBy }));
  return tx.insert(bibleStudies).values(rows).returning();
}

export async function findSeriesById(id: string) {
  return db.query.bibleStudySeries.findFirst({ where: eq(bibleStudySeries.id, id) });
}

export async function updateSeries(id: string, input: UpdateSeriesInput) {
  const [series] = await db
    .update(bibleStudySeries)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(bibleStudySeries.id, id))
    .returning();
  return series ?? null;
}

export async function listSeries(includeUnpublished: boolean, page: number, limit: number) {
  const where = includeUnpublished
    ? undefined
    : and(
        inArray(bibleStudySeries.status, ["Active", "Completed"]),
        sql`exists (
          select 1 from ${bibleStudies}
          where ${bibleStudies.seriesId} = ${bibleStudySeries.id}
            and ${bibleStudies.publicationStatus} = 'published'
        )`
      );
  const offset = (page - 1) * limit;
  const [data, totalRows] = await Promise.all([
    db.select().from(bibleStudySeries).where(where).orderBy(desc(bibleStudySeries.startDate)).limit(limit).offset(offset),
    db.select({ count: count() }).from(bibleStudySeries).where(where),
  ]);
  return { data, total: Number(totalRows[0]?.count ?? 0) };
}

export async function setSeriesStatus(id: string, status: "Draft" | "Active" | "Completed" | "Archived") {
  const [series] = await db
    .update(bibleStudySeries)
    .set({ status, updatedAt: new Date() })
    .where(eq(bibleStudySeries.id, id))
    .returning();
  return series ?? null;
}

export async function findOriginalPdfByAssetId(assetId: string) {
  const [asset] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, assetId))
    .limit(1);
  return asset ?? null;
}

export async function findLessonsBySeriesId(seriesId: string) {
  return db.query.bibleStudies.findMany({
    where: eq(bibleStudies.seriesId, seriesId),
    orderBy: [asc(bibleStudies.lessonNumber)],
  });
}

// ---- Persistent PDF imports ----

export async function createImport(input: typeof bibleStudyImports.$inferInsert) {
  const [row] = await db.insert(bibleStudyImports).values(input).returning();
  return row;
}

export async function findImportById(id: string) {
  return db.query.bibleStudyImports.findFirst({ where: eq(bibleStudyImports.id, id) });
}

export async function findImportBySha256(sha256: string) {
  return db.query.bibleStudyImports.findFirst({ where: eq(bibleStudyImports.sha256, sha256) });
}

export async function attachArchiveToPendingImport(
  id: string,
  archive: {
    archiveProvider: string;
    archivePublicId: string;
    archiveUrl: string;
    archiveFormat: string;
    archiveBytes: number;
  }
) {
  const [updated] = await db
    .update(bibleStudyImports)
    .set({ ...archive, updatedAt: new Date() })
    .where(and(
      eq(bibleStudyImports.id, id),
      eq(bibleStudyImports.status, "pending_review"),
      isNull(bibleStudyImports.archivePublicId)
    ))
    .returning();
  return updated ?? findImportById(id);
}

export async function listImports(status?: "processing" | "pending_review" | "accepted" | "rejected" | "expired", page = 1, limit = 20) {
  const where = status ? eq(bibleStudyImports.status, status) : undefined;
  const offset = (page - 1) * limit;
  const [data, totalRows] = await Promise.all([
    db.query.bibleStudyImports.findMany({ where, orderBy: [desc(bibleStudyImports.createdAt)], limit, offset }),
    db.select({ count: count() }).from(bibleStudyImports).where(where),
  ]);
  return { data, total: Number(totalRows[0]?.count ?? 0) };
}

export async function updateImport(id: string, input: Partial<typeof bibleStudyImports.$inferInsert>) {
  const [row] = await db
    .update(bibleStudyImports)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(bibleStudyImports.id, id))
    .returning();
  return row ?? null;
}

export async function acceptImportTx(
  tx: Transaction,
  importId: string,
  createdBy: string,
  input: {
    title: string;
    theme?: string;
    startDate: string;
    academicSessionId?: string;
    lessons: Array<CreateSeriesInput["lessons"][number] & { theme: string }>;
  },
  archive: {
    provider: string;
    publicId: string;
    secureUrl: string;
    resourceType: string;
    format: string;
    bytes: number;
    originalFilename: string;
    mimeType: string;
  } | null
) {
  const [existing] = await tx
    .select()
    .from(bibleStudyImports)
    .where(eq(bibleStudyImports.id, importId))
    .limit(1)
    .for("update");
  if (!existing) throw AppError.notFound("Bible Study import not found", "IMPORT_NOT_FOUND");
  if (existing.status === "accepted" && existing.acceptedSeriesId) {
    return { acceptedSeriesId: existing.acceptedSeriesId, duplicate: true };
  }
  if (existing.status !== "pending_review") {
    throw AppError.conflict("This import is not available for acceptance", "IMPORT_NOT_ACCEPTABLE");
  }

  let outlineAssetId: string | null = null;
  if (archive) {
    const [asset] = await tx.insert(mediaAssets).values({
      provider: archive.provider,
      publicId: archive.publicId,
      secureUrl: archive.secureUrl,
      resourceType: archive.resourceType,
      format: archive.format,
      originalFilename: archive.originalFilename,
      mimeType: archive.mimeType,
      bytes: archive.bytes,
      width: null,
      height: null,
      altText: "Original uploaded Bible Study PDF",
      category: "Document",
      tags: ["bible-study", "outline", "original-pdf"],
      createdBy,
    }).onConflictDoNothing({ target: mediaAssets.publicId }).returning();
    if (asset) {
      outlineAssetId = asset.id;
    } else {
      const [existingAsset] = await tx.select({ id: mediaAssets.id })
        .from(mediaAssets)
        .where(eq(mediaAssets.publicId, archive.publicId))
        .limit(1);
      outlineAssetId = existingAsset?.id ?? null;
    }
  }

  const [series] = await tx.insert(bibleStudySeries).values({
    title: input.title,
    theme: input.theme,
    startDate: input.startDate,
    academicSessionId: input.academicSessionId,
    createdBy,
  }).returning();

  const scheduledDates = generateWeeklySchedule(input.startDate, input.lessons.length);
  const lessons = input.lessons.map((lesson, index) => ({
    ...lesson,
    theme: lesson.theme,
    title: lesson.title ?? lesson.topic,
    studyDate: scheduledDates[index],
    scheduledDate: scheduledDates[index],
    seriesId: series.id,
    createdBy,
    outlineAssetId,
  }));
  const savedLessons = await tx.insert(bibleStudies).values(lessons).returning();

  await tx.update(bibleStudyImports)
    .set({
      status: "accepted",
      acceptedSeriesId: series.id,
      reviewedBy: createdBy,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(bibleStudyImports.id, importId));

  await recordAudit({
    actorId: createdBy,
    action: "bible-study.import.accepted",
    targetType: "bible_study_import",
    targetId: importId,
    metadata: { seriesId: series.id, lessonCount: savedLessons.length },
  }, tx);

  return { acceptedSeriesId: series.id, series, lessons: savedLessons, duplicate: false };
}