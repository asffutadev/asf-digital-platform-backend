import type { Request, Response, NextFunction } from "express";
import multer from "multer";
import { PDFParse } from "pdf-parse";
import { createBibleStudySchema, updateBibleStudySchema, createSeriesSchema, bibleStudyListQuerySchema } from "./bibleStudy.validation.js";
import * as service from "./bibleStudy.service.js";
import { sendSuccess } from "../../utils/apiResponse.js";
import { AppError } from "../../errors/appError.js";
import { extractAllStudies, extractDocumentMetadata } from "../../utils/pdfOutlineExtractor.js";
import * as aliasRepo from "./outlineAliases.repository.js";
import * as bookAliasRepo from "./bibleBookAliases.repository.js";
import { hasOffice } from "../authorization/authorization.repository.js";
import * as mediaService from "../media/media.service.js";
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== "application/pdf") {
      return cb(new Error("Only PDF files are accepted"));
    }
    cb(null, true);
  },
});

export const uploadMiddleware = upload.single("file");

export async function current(req: Request, res: Response, next: NextFunction) {
  try {
    res.set("Cache-Control", "public, max-age=3600");
    const study = await service.getCurrentStudy();
    return sendSuccess(res, study);
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = createBibleStudySchema.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.badRequest("Invalid lesson data", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
    }
    const study = await service.createStudy(parsed.data, req.user!.id);
    return sendSuccess(res, study, "Lesson created", undefined, 201);
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = updateBibleStudySchema.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.badRequest("Invalid lesson data", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
    }
    const study = await service.updateStudy(req.params.id as string, parsed.data);
    return sendSuccess(res, study, "Lesson updated");
  } catch (err) {
    next(err);
  }
}

export async function publish(req: Request, res: Response, next: NextFunction) {
  try {
    const study = await service.publishStudy(req.params.id as string, req.user!.id);
    return sendSuccess(res, study, "Lesson published");
  } catch (err) {
    next(err);
  }
}

export async function uploadOutline(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.file) {
      throw AppError.badRequest("No PDF file was uploaded", "NO_FILE");
    }

    if (!req.file.buffer.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
      throw AppError.badRequest("This file is not a valid PDF.", "INVALID_PDF");
    }

    let extractedText: string;
    let pageCount = 0;
    let pages: { pageNumber: number; text: string; empty: boolean }[] = [];
    try {
      const parser = new PDFParse({ data: req.file.buffer });
      try {
        const textResult = await parser.getText();
        extractedText = textResult.text;
        pageCount = textResult.total || textResult.pages.length;
        pages = textResult.pages.map((page, index) => ({
          pageNumber: index + 1,
          text: page.text || "",
          empty: !page.text?.trim(),
        }));
      } finally {
        await parser.destroy();
      }
    } catch (parseErr) {
      throw AppError.badRequest(
        "This file could not be read as a PDF. Make sure it's a real, uncorrupted PDF file.",
        "INVALID_PDF"
      );
    }

    if (extractedText.trim().length < 20) {
      throw AppError.badRequest(
        "This PDF does not contain enough extractable text. It may be scanned or empty.",
        "PDF_TEXT_NOT_FOUND"
      );
    }

    const emptyPages = pages.filter((page) => page.empty).map((page) => page.pageNumber);
    if (emptyPages.length > 0) {
      throw AppError.badRequest(
        `Text could not be extracted from PDF page(s): ${emptyPages.join(", ")}.`,
        "PARTIAL_PDF_TEXT"
      );
    }

    const aliasMap = await aliasRepo.loadAliasMap();
    const studies = await extractAllStudies(
      extractedText,
      aliasMap,
      bookAliasRepo.resolveBookByAlias,
      bookAliasRepo.resolveBooksByAlias
    );
    const outlineAsset = await mediaService.uploadAsset(req.file, req.user!.id, {
      category: "Bible Study",
      tags: ["bible-study", "outline"],
      resourceType: "raw",
      mimeType: "application/pdf",
    });
    const includeRawText = req.query.includeRawText === "true";
    const metadata = extractDocumentMetadata(extractedText, pageCount);
    const duplicateLessonNumbers = studies
      .map((study) => study.lessonNumberGuess)
      .filter((value, index, values) => value !== null && values.indexOf(value) !== index);
    const warnings = [
      ...metadata.warnings,
      ...(duplicateLessonNumbers.length > 0
        ? [`Duplicate study numbers detected: ${[...new Set(duplicateLessonNumbers)].join(", ")}.`]
        : []),
      ...(pageCount !== pages.length
        ? ["The extracted page count did not match the PDF page report."]
        : []),
    ];

    return sendSuccess(
      res,
      {
        document: {
          ...metadata,
          warnings,
        },
        pageCount,
        pagesProcessed: pages.length,
        studiesFound: studies.length,
        studies,
        outlineAsset,
        ...(includeRawText ? { rawText: extractedText } : {}),
      },
      `Detected ${studies.length} ${studies.length === 1 ? "study" : "studies"} in this document. Review and correct each before saving.`
    );
  } catch (err) {
    next(err);
  }
}

export async function list(req: Request, res: Response, next: NextFunction) {
  try {
    const canSeeUnpublished = await hasOffice(req.user!.id, "publicity-coordinator");
    const parsed = bibleStudyListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw AppError.badRequest("Invalid Bible Study query", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
    }
    if (parsed.data.status && parsed.data.status !== "published" && !canSeeUnpublished) {
      throw AppError.forbidden("Only the Publicity office can filter unpublished lessons", "PUBLICITY_ACCESS_REQUIRED");
    }
    const result = await service.getStudies(canSeeUnpublished, parsed.data.page, parsed.data.limit, parsed.data.status);
    res.set("Cache-Control", canSeeUnpublished ? "private, no-store" : "public, max-age=300");
    return sendSuccess(res, result.data, "Bible Study lessons retrieved", {
      total: result.total,
      page: parsed.data.page,
      limit: parsed.data.limit,
    });
  } catch (err) {
    next(err);
  }
}

export async function getById(req: Request, res: Response, next: NextFunction) {
  try {
    const canSeeUnpublished = await hasOffice(req.user!.id, "publicity-coordinator");
    const study = await service.getStudyById(req.params.id as string, canSeeUnpublished);
    res.set("Cache-Control", study.publicationStatus === "published" ? "public, max-age=3600" : "private, no-store");
    return sendSuccess(res, study);
  } catch (err) {
    next(err);
  }
}

export async function unpublish(req: Request, res: Response, next: NextFunction) {
  try {
    return sendSuccess(res, await service.unpublishStudy(req.params.id as string), "Lesson unpublished");
  } catch (err) {
    next(err);
  }
}

export async function archive(req: Request, res: Response, next: NextFunction) {
  try {
    return sendSuccess(res, await service.archiveStudy(req.params.id as string), "Lesson archived");
  } catch (err) {
    next(err);
  }
}

// ---- Bible Study Series ----

export async function createSeries(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = createSeriesSchema.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.badRequest("Invalid series data", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
    }
    const result = await service.createSeriesWithLessons(parsed.data, req.user!.id);
    return sendSuccess(res, result, "Series created", undefined, 201);
  } catch (err) {
    next(err);
  }
}

export async function getSeries(req: Request, res: Response, next: NextFunction) {
  try {
    const canSeeUnpublished = await hasOffice(req.user!.id, "publicity-coordinator");
    const result = await service.getSeriesById(req.params.id as string, canSeeUnpublished);
    return sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}