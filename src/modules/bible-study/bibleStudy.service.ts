import { db } from "../../db/index.js";
import { AppError } from "../../errors/appError.js";
import { env } from "../../config/env.config.js";
import * as repo from "./bibleStudy.repository.js";
import type { CreateBibleStudyInput, UpdateBibleStudyInput } from "./bibleStudy.validation.js";
import type { CreateSeriesInput, UpdateSeriesInput } from "./bibleStudy.validation.js";
import { isTuesday, generateWeeklySchedule } from "../../utils/bibleStudySchedule.js";
import { recordAudit } from "../../utils/auditLog.js";
import type { PageProvenance } from "../../types/bibleStudy.js";

export async function getStudies(canSeeUnpublished: boolean, page = 1, limit = 20, status?: "draft" | "published" | "archived") {
  return repo.listStudies(canSeeUnpublished, page, limit, status);
}

export async function getCurrentStudy() {
  const study = await repo.findCurrentStudy();
  if (!study) {
    throw AppError.notFound("No current Bible Study lesson is available", "NO_CURRENT_STUDY");
  }
  return study;
}

export async function getStudyById(id: string, canSeeUnpublished: boolean) {
  const study = await repo.findById(id);
  if (!study) {
    throw AppError.notFound("Bible Study lesson not found", "STUDY_NOT_FOUND");
  }
  if (study.publicationStatus !== "published" && !canSeeUnpublished) {
    throw AppError.forbidden("This lesson has not been published yet", "STUDY_NOT_PUBLISHED");
  }
  return study;
}

export async function createStudy(input: CreateBibleStudyInput, createdBy: string) {
  return repo.create(input, createdBy);
}

export async function updateStudy(id: string, input: UpdateBibleStudyInput) {
  const existing = await repo.findById(id);
  if (!existing) {
    throw AppError.notFound("Bible Study lesson not found", "STUDY_NOT_FOUND");
  }
  return repo.update(id, input);
}

export async function publishStudy(id: string, publishedBy: string) {
  const existing = await repo.findById(id);
  if (!existing) {
    throw AppError.notFound("Bible Study lesson not found", "STUDY_NOT_FOUND");
  }
  if (existing.publicationStatus === "published") {
    throw AppError.conflict("This lesson is already published", "ALREADY_PUBLISHED");
  }
  return repo.publish(id, publishedBy);
}

export async function unpublishStudy(id: string) {
  const existing = await repo.findById(id);
  if (!existing) throw AppError.notFound("Bible Study lesson not found", "STUDY_NOT_FOUND");
  if (existing.publicationStatus !== "published") {
    throw AppError.conflict("Only published lessons can be unpublished", "INVALID_STATUS");
  }
  return repo.setStatus(id, "draft");
}

export async function archiveStudy(id: string) {
  const existing = await repo.findById(id);
  if (!existing) throw AppError.notFound("Bible Study lesson not found", "STUDY_NOT_FOUND");
  if (existing.publicationStatus === "archived") {
    throw AppError.conflict("This lesson is already archived", "ALREADY_ARCHIVED");
  }
  return repo.setStatus(id, "archived");
}

// ---- Bible Study Series ----

export async function createSeriesWithLessons(input: CreateSeriesInput, createdBy: string) {
  const sortedLessons = validateSeriesInput(input);
  const lessonsWithTheme = requireLessonThemes(sortedLessons, input.theme);

  const scheduledDates = generateWeeklySchedule(input.startDate, lessonsWithTheme.length);

  return db.transaction(async (tx) => {
    const series = await repo.createSeriesTx(
      tx,
      { title: input.title, theme: input.theme, startDate: input.startDate, academicSessionId: input.academicSessionId },
      createdBy
    );

    const lessonsWithSchedule = lessonsWithTheme.map((lesson, index) => ({
      ...lesson,
      title: lesson.title ?? lesson.topic,
      scheduledDate: scheduledDates[index],
      studyDate: scheduledDates[index]
    }));

    const savedLessons = await repo.bulkCreateLessonsTx(tx, series!.id, lessonsWithSchedule, createdBy);

    return { series, lessons: savedLessons };
  });
}

export async function getSeriesById(id: string, canSeeUnpublished: boolean) {
  const series = await repo.findSeriesById(id);
  if (!series) {
    throw AppError.notFound("Bible Study series not found", "SERIES_NOT_FOUND");
  }
  const lessons = await repo.findLessonsBySeriesId(id);
  const visibleLessons = canSeeUnpublished ? lessons : lessons.filter((l) => l.publicationStatus === "published");
  return { series, lessons: visibleLessons };
}

export async function updateSeries(id: string, input: UpdateSeriesInput, updatedBy: string) {
  const existing = await repo.findSeriesById(id);
  if (!existing) {
    throw AppError.notFound("Bible Study series not found", "SERIES_NOT_FOUND");
  }
  const updated = await repo.updateSeries(id, input);
  if (!updated) {
    throw AppError.notFound("Bible Study series not found", "SERIES_NOT_FOUND");
  }
  await recordAudit({
    actorId: updatedBy,
    action: "bible-study.series.updated",
    targetType: "bible_study_series",
    targetId: id,
    metadata: { fields: Object.keys(input) },
  });
  return updated;
}

export async function getSeriesList(canSeeUnpublished: boolean, page: number, limit: number) {
  return repo.listSeries(canSeeUnpublished, page, limit);
}

export async function getOriginalPdf(lessonId: string, canSeeUnpublished: boolean) {
  const lesson = await getStudyById(lessonId, canSeeUnpublished);
  if (!lesson.outlineAssetId) {
    throw AppError.notFound("Original PDF is not available for this lesson", "ORIGINAL_PDF_NOT_FOUND");
  }
  const asset = await repo.findOriginalPdfByAssetId(lesson.outlineAssetId);
  if (!asset || asset.resourceType !== "raw") {
    throw AppError.notFound("Original PDF is not available for this lesson", "ORIGINAL_PDF_NOT_FOUND");
  }
  return {
    url: asset.secureUrl,
    originalFilename: asset.originalFilename,
    mimeType: asset.mimeType,
    sizeBytes: asset.bytes,
    format: asset.format,
    pageProvenance: lesson.sourcePageRange ?? null,
  };
}

export async function createImport(input: {
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  pageCount: number;
  extractedPayload: unknown;
  archiveProvider?: string;
  archivePublicId?: string;
  archiveUrl?: string;
  archiveFormat?: string;
  archiveBytes?: number;
}, createdBy: string) {
  const duplicate = await repo.findImportBySha256(input.sha256);
  if (duplicate && duplicate.status !== "expired" && duplicate.status !== "rejected") {
    let existingImport = duplicate;
    if (
      duplicate.status === "pending_review" &&
      !duplicate.archivePublicId &&
      input.archiveProvider &&
      input.archivePublicId &&
      input.archiveUrl &&
      input.archiveFormat &&
      input.archiveBytes !== undefined
    ) {
      existingImport = await repo.attachArchiveToPendingImport(duplicate.id, {
        archiveProvider: input.archiveProvider,
        archivePublicId: input.archivePublicId,
        archiveUrl: input.archiveUrl,
        archiveFormat: input.archiveFormat,
        archiveBytes: input.archiveBytes,
      }) ?? duplicate;
    }
    await recordAudit({
      actorId: createdBy,
      action: "bible-study.import.duplicate",
      targetType: "bible_study_import",
      targetId: existingImport.id,
      metadata: { sha256: input.sha256 },
    });
    return { import: existingImport, duplicate: true };
  }
  const importRow = await repo.createImport({
    ...input,
    status: "pending_review",
    createdBy,
    expiresAt: new Date(Date.now() + env.BIBLE_STUDY_IMPORT_RETENTION_DAYS * 24 * 60 * 60 * 1000),
  });
  await recordAudit({
    actorId: createdBy,
    action: "bible-study.import.created",
    targetType: "bible_study_import",
    targetId: importRow.id,
    metadata: { originalFilename: input.originalFilename, sha256: input.sha256, pageCount: input.pageCount },
  });
  return { import: importRow, duplicate: false };
}

export async function listImports(status: "processing" | "pending_review" | "accepted" | "rejected" | "expired" | undefined, page: number, limit: number) {
  return repo.listImports(status, page, limit);
}

export async function getImport(id: string) {
  const row = await repo.findImportById(id);
  if (!row) throw AppError.notFound("Bible Study import not found", "IMPORT_NOT_FOUND");
  return row;
}

export async function updateImport(id: string, payload: unknown, reviewedBy: string) {
  const existing = await getImport(id);
  if (existing.status !== "pending_review") {
    throw AppError.conflict("Only pending-review imports can be updated", "IMPORT_NOT_EDITABLE");
  }
  const updated = await repo.updateImport(id, {
    reviewedPayload: payload,
    reviewedBy,
    reviewedAt: new Date(),
  });
  if (!updated) throw AppError.notFound("Bible Study import not found", "IMPORT_NOT_FOUND");
  await recordAudit({
    actorId: reviewedBy,
    action: "bible-study.import.reviewed",
    targetType: "bible_study_import",
    targetId: id,
    metadata: null,
  });
  return updated;
}

export async function rejectImport(id: string, reason: string, reviewedBy: string) {
  const existing = await getImport(id);
  if (existing.status !== "pending_review") {
    throw AppError.conflict("Only pending-review imports can be rejected", "IMPORT_NOT_REJECTABLE");
  }
  const updated = await repo.updateImport(id, {
    status: "rejected",
    rejectionReason: reason,
    reviewedBy,
    reviewedAt: new Date(),
  });
  await recordAudit({
    actorId: reviewedBy,
    action: "bible-study.import.rejected",
    targetType: "bible_study_import",
    targetId: id,
    metadata: { reason },
  });
  return updated;
}

export async function acceptImport(
  id: string,
  acceptedBy: string,
  input: CreateSeriesInput
) {
  const existing = await getImport(id);
  if (existing.status === "accepted" && existing.acceptedSeriesId) {
    return { acceptedSeriesId: existing.acceptedSeriesId, duplicate: true };
  }
  if (existing.status !== "pending_review") {
    throw AppError.conflict("This import is not available for acceptance", "IMPORT_NOT_ACCEPTABLE");
  }
  const sortedLessons = validateSeriesInput(input);
  const lessonsWithProvenance = requireLessonThemes(sortedLessons, input.theme).map((lesson) => ({
    ...lesson,
    sourcePageRange: lesson.sourcePageRange
      ?? findLessonPageRange(existing.reviewedPayload, lesson.lessonNumber)
      ?? findLessonPageRange(existing.extractedPayload, lesson.lessonNumber),
  }));
  const archive = existing.archivePublicId && existing.archiveUrl
    ? {
        provider: existing.archiveProvider ?? "cloudinary",
        publicId: existing.archivePublicId,
        secureUrl: existing.archiveUrl,
        resourceType: "raw",
        format: existing.archiveFormat ?? "pdf",
        bytes: existing.archiveBytes ?? existing.sizeBytes,
        originalFilename: existing.originalFilename,
        mimeType: existing.mimeType,
      }
    : null;
  if (!archive) {
    throw AppError.conflict("The original PDF must be archived before this import can be accepted", "ORIGINAL_PDF_ARCHIVE_REQUIRED");
  }
  return db.transaction(async (tx) => repo.acceptImportTx(
    tx,
    id,
    acceptedBy,
    { ...input, lessons: lessonsWithProvenance },
    archive
  ));
}

function requireLessonThemes<T extends CreateSeriesInput["lessons"][number]>(
  lessons: T[],
  seriesTheme?: string
): Array<T & { theme: string }> {
  return lessons.map((lesson) => {
    const theme = lesson.theme ?? seriesTheme;
    if (!theme) {
      throw AppError.badRequest(
        "Provide a series theme or a theme for every lesson.",
        "SERIES_THEME_REQUIRED"
      );
    }
    return { ...lesson, theme };
  });
}

export async function archiveSeries(id: string, actorId: string) {
  const existing = await repo.findSeriesById(id);
  if (!existing) throw AppError.notFound("Bible Study series not found", "SERIES_NOT_FOUND");
  if (existing.status === "Archived") return existing;
  const updated = await repo.setSeriesStatus(id, "Archived");
  await recordAudit({ actorId, action: "bible-study.series.archived", targetType: "bible_study_series", targetId: id, metadata: null });
  return updated;
}

export async function restoreSeries(id: string, actorId: string) {
  const existing = await repo.findSeriesById(id);
  if (!existing) throw AppError.notFound("Bible Study series not found", "SERIES_NOT_FOUND");
  if (existing.status !== "Archived") return existing;
  const updated = await repo.setSeriesStatus(id, "Active");
  await recordAudit({ actorId, action: "bible-study.series.restored", targetType: "bible_study_series", targetId: id, metadata: null });
  return updated;
}

function validateSeriesInput<T extends CreateSeriesInput>(input: T) {
  if (!isTuesday(input.startDate)) {
    throw AppError.badRequest("The series start date must be a Tuesday", "START_DATE_NOT_TUESDAY");
  }
  if (input.lessons.length === 0) {
    throw AppError.badRequest("A series must include at least one lesson", "NO_LESSONS_PROVIDED");
  }
  const sortedLessons = [...input.lessons].sort((a, b) => a.lessonNumber - b.lessonNumber);
  const isSequential = sortedLessons.every((lesson, index) => lesson.lessonNumber === index + 1);
  if (!isSequential) {
    throw AppError.badRequest(
      "Lesson numbers must be a sequential series starting at 1, with no gaps or duplicates",
      "INVALID_LESSON_SEQUENCE"
    );
  }
  return sortedLessons;
}

function findLessonPageRange(payload: unknown, lessonNumber: number): PageProvenance | null {
  if (!payload || typeof payload !== "object" || !("studies" in payload) || !Array.isArray(payload.studies)) {
    return null;
  }
  for (const candidate of payload.studies) {
    if (!candidate || typeof candidate !== "object") continue;
    const extracted = "extracted" in candidate && candidate.extracted && typeof candidate.extracted === "object"
      ? candidate.extracted
      : null;
    const extractedLessonNumber = extracted && "lessonNumber" in extracted ? extracted.lessonNumber : null;
    const numberGuess = "lessonNumberGuess" in candidate ? candidate.lessonNumberGuess : null;
    const candidateNumber = typeof numberGuess === "number" ? numberGuess : extractedLessonNumber;
    const startPage = "startPage" in candidate ? candidate.startPage : null;
    const endPage = "endPage" in candidate ? candidate.endPage : null;
    if (
      candidateNumber === lessonNumber &&
      typeof startPage === "number" &&
      Number.isInteger(startPage) &&
      typeof endPage === "number" &&
      Number.isInteger(endPage) &&
      startPage > 0 &&
      endPage >= startPage
    ) {
      return { startPage, endPage };
    }
  }
  return null;
}