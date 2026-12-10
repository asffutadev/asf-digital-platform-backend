import { createHash } from "node:crypto";
import { AppError } from "../../errors/appError.js";
import { mediaProvider } from "../media/providers/index.js";
import type { HolyEucharistContent } from "../../types/holyEucharist.js";
import * as repository from "./holyEucharist.repository.js";
import type { HolyEucharistExtraction } from "./holyEucharist.extractor.js";
import { extractHolyEucharistContent } from "./holyEucharist.extractor.js";
import { createMemberHolyEucharistContent } from "./holyEucharist.content.js";

const HOLY_EUCHARIST_MEDIA_FOLDER = "asf/holy-eucharist";

function toVersionSummary(row: Awaited<ReturnType<typeof repository.listAdminVersions>>["rows"][number]) {
  const { version, document, asset } = row;
  return {
    id: version.id,
    document: { id: document.id, slug: document.slug, title: document.title },
    version: version.version,
    status: version.status,
    pageCount: version.pageCount,
    sha256: version.sha256,
    originalPdf: {
      id: asset.id,
      filename: asset.originalFilename,
      mimeType: asset.mimeType,
      bytes: asset.bytes,
      resourceType: asset.resourceType,
      format: asset.format,
    },
    createdBy: version.createdBy,
    approvedBy: version.approvedBy,
    approvedAt: version.approvedAt,
    publishedAt: version.publishedAt,
    createdAt: version.createdAt,
    updatedAt: version.updatedAt,
  };
}

function toVersionDetail(row: NonNullable<Awaited<ReturnType<typeof repository.getAdminVersion>>>) {
  const summary = toVersionSummary(row);
  return {
    ...summary,
    content: row.version.content,
    extractionWarnings: row.version.extractionWarnings,
    originalPdf: {
      ...summary.originalPdf,
      provider: row.asset.provider,
      publicId: row.asset.publicId,
      url: row.asset.secureUrl,
    },
  };
}

export async function importPdf(file: {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}, actorId: string) {
  let extraction: HolyEucharistExtraction;
  try {
    extraction = await extractHolyEucharistContent(file.buffer);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw AppError.badRequest(
      "The PDF could not be extracted. Confirm that it is readable and contains the Holy Eucharist order.",
      "PDF_EXTRACTION_FAILED",
    );
  }

  const sha256 = createHash("sha256").update(file.buffer).digest("hex");
  const stored = await mediaProvider.upload({
    buffer: file.buffer,
    filename: file.originalname,
    resourceType: "raw",
    folder: HOLY_EUCHARIST_MEDIA_FOLDER,
    checksumSha256: sha256,
  });

  let result: Awaited<ReturnType<typeof repository.createVersion>>;
  try {
    result = await repository.createVersion({
      media: {
        provider: stored.provider,
        publicId: stored.publicId,
        secureUrl: stored.secureUrl,
        resourceType: stored.resourceType,
        format: stored.format || "pdf",
        originalFilename: file.originalname,
        mimeType: file.mimetype,
        bytes: stored.bytes || file.size,
        sha256,
      },
      content: extraction.content,
      extractionWarnings: extraction.warnings,
      pageCount: extraction.pageCount,
      createdBy: actorId,
    });
  } catch (error) {
    try {
      await mediaProvider.delete(stored.publicId, stored.resourceType);
    } catch (cleanupError) {
      console.error("Holy Eucharist source PDF cleanup failed after database error", cleanupError);
    }
    throw error;
  }
  return { version: toVersionDetail(result), extractionWarnings: extraction.warnings };
}

export async function listVersions(page: number, limit: number) {
  const result = await repository.listAdminVersions(page, limit);
  return { data: result.rows.map(toVersionSummary), total: result.total };
}

export async function getVersion(id: string) {
  const result = await repository.getAdminVersion(id);
  if (!result) throw AppError.notFound("Holy Eucharist version not found", "HOLY_EUCHARIST_VERSION_NOT_FOUND");
  return toVersionDetail(result);
}

export async function reviseVersion(sourceId: string, actorId: string) {
  const version = await repository.reviseVersion(sourceId, actorId);
  if (!version) throw AppError.notFound("Holy Eucharist version not found", "HOLY_EUCHARIST_VERSION_NOT_FOUND");
  return getVersion(version.id);
}

export async function updateVersionContent(id: string, content: HolyEucharistContent, actorId: string) {
  const result = await repository.updateVersionContent(id, content, actorId);
  if (!result) throw AppError.notFound("Holy Eucharist version not found", "HOLY_EUCHARIST_VERSION_NOT_FOUND");
  if ("conflict" in result) {
    throw AppError.conflict("Only draft versions can be edited", "HOLY_EUCHARIST_VERSION_NOT_EDITABLE");
  }
  return getVersion(result.version.id);
}

export async function approveVersion(id: string, actorId: string) {
  const result = await repository.transitionVersion(id, actorId, "approve");
  if (!result) throw AppError.notFound("Holy Eucharist version not found", "HOLY_EUCHARIST_VERSION_NOT_FOUND");
  if ("conflict" in result) {
    throw AppError.conflict("Only draft versions can be approved", "HOLY_EUCHARIST_VERSION_NOT_APPROVABLE", {
      currentStatus: result.conflict,
    });
  }
  if ("reviewIssues" in result) {
    throw AppError.conflict("Resolve all review issues before approval", "HOLY_EUCHARIST_REVIEW_REQUIRED", {
      issues: result.reviewIssues,
    });
  }
  return getVersion(result.version.id);
}

export async function publishVersion(id: string, actorId: string) {
  const result = await repository.transitionVersion(id, actorId, "publish");
  if (!result) throw AppError.notFound("Holy Eucharist version not found", "HOLY_EUCHARIST_VERSION_NOT_FOUND");
  if ("conflict" in result) {
    throw AppError.conflict("Only approved versions can be published", "HOLY_EUCHARIST_VERSION_NOT_PUBLISHABLE", {
      currentStatus: result.conflict,
    });
  }
  if ("reviewIssues" in result) {
    throw AppError.conflict("Resolve all review issues before publication", "HOLY_EUCHARIST_REVIEW_REQUIRED", {
      issues: result.reviewIssues,
    });
  }
  return getVersion(result.version.id);
}

export async function getActivationState() {
  return repository.getActivationState();
}

export async function updateActivation(enabled: boolean, actorId: string) {
  const result = await repository.setActivation(enabled, actorId);
  if ("conflict" in result) {
    throw AppError.conflict("Publish an approved Holy Eucharist version before enabling the feature", result.conflict);
  }
  return result;
}

export async function getMemberContent() {
  const result = await repository.getActivePublishedContent();
  if (!result) {
    throw new AppError("Holy Eucharist is not currently available", 503, "HOLY_EUCHARIST_UNAVAILABLE");
  }
  return {
    document: { slug: result.document.slug, title: result.document.title },
    version: { number: result.version.version, publishedAt: result.version.publishedAt },
    activation: { enabledAt: result.enabledAt, expiresAt: result.expiresAt },
    content: createMemberHolyEucharistContent(result.version.content),
  };
}
