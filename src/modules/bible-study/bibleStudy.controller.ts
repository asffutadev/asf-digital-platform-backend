import type { Request, Response, NextFunction } from "express";
import multer from "multer";
import { PDFParse } from "pdf-parse";
import { createHash } from "node:crypto";
import { createBibleStudySchema, updateBibleStudySchema, createSeriesSchema, updateSeriesSchema, bibleStudyListQuerySchema, acceptImportSchema, rejectImportSchema, updateImportSchema, importListQuerySchema, seriesListQuerySchema as serviceSeriesListQuerySchema } from "./bibleStudy.validation.js";
import * as service from "./bibleStudy.service.js";
import { sendSuccess } from "../../utils/apiResponse.js";
import { AppError } from "../../errors/appError.js";
import { extractDocumentPreview } from "../../utils/pdfOutlineExtractor.js";
import { hasOffice } from "../authorization/authorization.repository.js";
import { mediaProvider } from "../media/providers/index.js";
import { env } from "../../config/env.config.js";
import * as bookAliasRepo from "./bibleBookAliases.repository.js";
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== "application/pdf") {
      return cb(new Error("Only PDF files are accepted"));
    }
    if (!/\.pdf$/i.test(file.originalname)) {
      return cb(new Error("The uploaded filename must end in .pdf"));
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
    if (req.file.mimetype !== "application/pdf" || !/\.pdf$/i.test(req.file.originalname)) {
      throw AppError.badRequest("The uploaded file must be a PDF with a .pdf filename", "MIME_EXTENSION_MISMATCH");
    }
    if (req.file.size === 0) {
      throw AppError.badRequest("The uploaded PDF file is empty", "EMPTY_FILE");
    }

    if (!req.file.buffer.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
      throw AppError.badRequest("This file is not a valid PDF.", "INVALID_PDF");
    }

    let pages: { pageNumber: number; text: string; empty: boolean }[] = [];
    try {
      const parser = new PDFParse({ data: req.file.buffer });
      try {
        const textResult = await parser.getText();
        pages = textResult.pages.map((page, index) => ({
          pageNumber: index + 1,
          text: page.text || "",
          empty: !page.text?.trim(),
        }));
        if ((textResult.total || pages.length) > 50) {
          throw AppError.badRequest("The PDF exceeds the 50-page preview limit", "PAGE_LIMIT_EXCEEDED");
        }
      } finally {
        await parser.destroy();
      }
    } catch (parseErr) {
      if (parseErr instanceof AppError) throw parseErr;
      throw AppError.badRequest(
        "This file could not be read as a PDF. Make sure it's a real, uncorrupted PDF file.",
        "INVALID_PDF"
      );
    }

    const extractedText = pages.map((page) => page.text).join("\n");
    if (extractedText.trim().length < 20) {
      throw AppError.badRequest(
        "This PDF does not contain enough extractable text. It may be scanned or empty.",
        "PDF_TEXT_NOT_FOUND"
      );
    }

    const aliasMap = {
      studyMarker: ["Study", "Lesson", "Bible Study"],
      topic: ["Topic"],
      theme: ["Theme"],
      subTheme: ["Sub-Theme", "Sub Theme", "Sub-theme"],
      textRef: ["Text", "Texts", "Scripture"],
      memoryVerseRef: ["Memory Verse", "Memory Verse to Learn", "Verse to Memorize", "Verse to Learn"],
      aim: ["Aim", "Aims", "Objective"],
      introduction: ["Introduction"],
      studyGuide: ["Study Guide", "Lesson Thought"],
      discussionQuestions: ["Discussion Questions", "Questions"],
      conclusion: ["Conclusion", "Summary"],
      prayerPoints: ["Prayer Points"],
      foodForThought: ["Food for Thought"],
    };
    const sha256 = createHash("sha256").update(req.file.buffer).digest("hex");
    const preview = await extractDocumentPreview(
      pages,
      req.file.originalname,
      req.file.mimetype,
      req.file.size,
      sha256,
      aliasMap,
      bookAliasRepo.resolveBookByAlias,
      bookAliasRepo.resolveBooksByAlias,
      req.query.includeRawText === "true"
    );

    let outlineArchive: (typeof preview)["outlineArchive"];
    if (
      env.NODE_ENV !== "test" &&
      env.CLOUDINARY_CLOUD_NAME &&
      env.CLOUDINARY_API_KEY &&
      env.CLOUDINARY_API_SECRET
    ) {
      try {
        const stem = req.file.originalname
          .replace(/\.pdf$/i, "")
          .replace(/[^A-Za-z0-9._\\-]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 80) || "bible-study";
        const stored = await mediaProvider.upload({
          buffer: req.file.buffer,
          filename: req.file.originalname,
          resourceType: "raw",
          folder: env.CLOUDINARY_FOLDER,
          publicId: `${sha256}-${stem}`,
          checksumSha256: sha256,
        });
        outlineArchive = {
          provider: "cloudinary",
          publicId: stored.publicId,
          secureUrl: stored.secureUrl,
          resourceType: "raw",
          format: stored.format,
          sizeBytes: stored.bytes,
          sha256,
          originalFilename: req.file.originalname,
        };
        preview.persistence.cloudinarySave = true;
      } catch (archiveError) {
        preview.document.warnings.push("The original PDF could not be archived. The extraction preview is available, but acceptance is blocked until archiving succeeds.");
      }
    } else {
      preview.document.warnings.push("Cloudinary is not configured; the original PDF was not archived.");
    }
    if (outlineArchive) preview.outlineArchive = outlineArchive;

    const importResult = await service.createImport({
      originalFilename: req.file.originalname,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      sha256,
      pageCount: preview.document.pageCount,
      extractedPayload: preview,
      archiveProvider: outlineArchive?.provider,
      archivePublicId: outlineArchive?.publicId,
      archiveUrl: outlineArchive?.secureUrl,
      archiveFormat: outlineArchive?.format,
      archiveBytes: outlineArchive?.sizeBytes,
    }, req.user!.id);
    preview.importId = importResult.import.id;
    const savedArchive = importResult.import;
    if (
      savedArchive.archiveProvider === "cloudinary" &&
      savedArchive.archivePublicId &&
      savedArchive.archiveUrl
    ) {
      preview.outlineArchive = {
        provider: "cloudinary",
        publicId: savedArchive.archivePublicId,
        secureUrl: savedArchive.archiveUrl,
        resourceType: "raw",
        format: savedArchive.archiveFormat ?? "pdf",
        sizeBytes: savedArchive.archiveBytes ?? savedArchive.sizeBytes,
        sha256: savedArchive.sha256,
        originalFilename: savedArchive.originalFilename,
      };
      preview.persistence.cloudinarySave = true;
    } else {
      preview.persistence.cloudinarySave = false;
    }

    return sendSuccess(
      res,
      preview,
      `Detected ${preview.studiesFound} ${preview.studiesFound === 1 ? "study" : "studies"}. A review draft was saved; no Bible Study series or lessons were created.`
    );
  } catch (err) {
    next(err);
  }
}

export async function listImports(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = importListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw AppError.badRequest("Invalid import query", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
    }
    const result = await service.listImports(parsed.data.status, parsed.data.page, parsed.data.limit);
    return sendSuccess(res, result.data, "Bible Study imports retrieved", {
      total: result.total,
      page: parsed.data.page,
      limit: parsed.data.limit,
    });
  } catch (err) {
    next(err);
  }
}

export async function getImport(req: Request, res: Response, next: NextFunction) {
  try {
    return sendSuccess(res, await service.getImport(req.params.id as string));
  } catch (err) {
    next(err);
  }
}

export async function updateImport(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = updateImportSchema.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.badRequest("Invalid reviewed import", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
    }
    return sendSuccess(
      res,
      await service.updateImport(req.params.id as string, parsed.data.reviewedPayload, req.user!.id),
      "Import review saved"
    );
  } catch (err) {
    next(err);
  }
}

export async function rejectImport(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = rejectImportSchema.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.badRequest("Invalid rejection", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
    }
    return sendSuccess(
      res,
      await service.rejectImport(req.params.id as string, parsed.data.reason, req.user!.id),
      "Import rejected"
    );
  } catch (err) {
    next(err);
  }
}

export async function acceptImport(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = acceptImportSchema.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.badRequest("Invalid accepted import", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
    }
    return sendSuccess(
      res,
      await service.acceptImport(req.params.id as string, req.user!.id, parsed.data),
      "Import accepted",
      undefined,
      201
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

export async function listSeries(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = serviceSeriesListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw AppError.badRequest("Invalid series query", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
    }
    const canSeeUnpublished = await hasOffice(req.user!.id, "publicity-coordinator");
    const result = await service.getSeriesList(canSeeUnpublished, parsed.data.page, parsed.data.limit);
    return sendSuccess(res, result.data, "Bible Study series retrieved", {
      total: result.total,
      page: parsed.data.page,
      limit: parsed.data.limit,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateSeries(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = updateSeriesSchema.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.badRequest("Invalid series update", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
    }
    return sendSuccess(
      res,
      await service.updateSeries(req.params.id as string, parsed.data, req.user!.id),
      "Series updated"
    );
  } catch (err) {
    next(err);
  }
}

export async function getOriginalPdf(req: Request, res: Response, next: NextFunction) {
  try {
    const canSeeUnpublished = await hasOffice(req.user!.id, "publicity-coordinator");
    return sendSuccess(res, await service.getOriginalPdf(req.params.id as string, canSeeUnpublished));
  } catch (err) {
    next(err);
  }
}

export async function archiveSeries(req: Request, res: Response, next: NextFunction) {
  try {
    return sendSuccess(res, await service.archiveSeries(req.params.id as string, req.user!.id), "Series archived");
  } catch (err) {
    next(err);
  }
}

export async function restoreSeries(req: Request, res: Response, next: NextFunction) {
  try {
    return sendSuccess(res, await service.restoreSeries(req.params.id as string, req.user!.id), "Series restored");
  } catch (err) {
    next(err);
  }
}