import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { z } from "zod";
import { AppError } from "../../errors/appError.js";
import { sendSuccess } from "../../utils/apiResponse.js";
import * as service from "./holyEucharist.service.js";
import {
  activationUpdateSchema,
  holyEucharistContentSchema,
  holyEucharistListQuerySchema,
} from "./holyEucharist.validation.js";

export const MAX_HOLY_EUCHARIST_PDF_BYTES = 10 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_HOLY_EUCHARIST_PDF_BYTES },
});

export const uploadHolyEucharistPdf = upload.single("file");

export function handlePdfUpload(req: Request, res: Response, next: NextFunction) {
  uploadHolyEucharistPdf(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      const code = error.code === "LIMIT_FILE_SIZE" ? "FILE_TOO_LARGE" : "INVALID_FILE";
      next(AppError.badRequest(error.message, code));
      return;
    }
    if (error instanceof Error) {
      next(AppError.badRequest(error.message, "INVALID_FILE"));
      return;
    }
    next();
  });
}

function parseVersionId(value: string) {
  return z.string().uuid().safeParse(value);
}

export async function importPdf(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.file) throw AppError.badRequest("No PDF file was uploaded", "NO_FILE");
    if (req.file.size === 0) throw AppError.badRequest("The uploaded PDF is empty", "EMPTY_FILE");
    if (req.file.mimetype !== "application/pdf" || !/\.pdf$/i.test(req.file.originalname)) {
      throw AppError.badRequest("The upload must be an application/pdf file with a .pdf filename", "MIME_EXTENSION_MISMATCH");
    }
    const detectedType = await fileTypeFromBuffer(req.file.buffer);
    if (detectedType?.mime !== "application/pdf" || !req.file.buffer.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
      throw AppError.badRequest("The uploaded content is not a valid PDF", "INVALID_PDF");
    }
    const result = await service.importPdf(req.file, req.user!.id);
    return sendSuccess(res, result, "Holy Eucharist PDF imported for review", undefined, 201);
  } catch (error) {
    next(error);
  }
}

export async function listVersions(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = holyEucharistListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw AppError.badRequest("Invalid version query", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
    }
    const result = await service.listVersions(parsed.data.page, parsed.data.limit);
    return sendSuccess(res, result.data, "Holy Eucharist versions retrieved", {
      total: result.total,
      page: parsed.data.page,
      limit: parsed.data.limit,
    });
  } catch (error) {
    next(error);
  }
}

export async function getVersion(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = parseVersionId(req.params.id as string);
    if (!parsed.success) throw AppError.badRequest("Invalid version ID", "INVALID_ID_FORMAT");
    return sendSuccess(res, await service.getVersion(parsed.data), "Holy Eucharist version retrieved");
  } catch (error) {
    next(error);
  }
}

export async function reviseVersion(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = parseVersionId(req.params.id as string);
    if (!parsed.success) throw AppError.badRequest("Invalid version ID", "INVALID_ID_FORMAT");
    return sendSuccess(res, await service.reviseVersion(parsed.data, req.user!.id), "Draft version created", undefined, 201);
  } catch (error) {
    next(error);
  }
}

export async function updateVersion(req: Request, res: Response, next: NextFunction) {
  try {
    const parsedId = parseVersionId(req.params.id as string);
    if (!parsedId.success) throw AppError.badRequest("Invalid version ID", "INVALID_ID_FORMAT");
    if (!req.body || typeof req.body !== "object" || Object.keys(req.body).length !== 1 || !("content" in req.body)) {
      throw AppError.badRequest("Request body must contain only content", "VALIDATION_ERROR");
    }
    const parsedContent = holyEucharistContentSchema.safeParse(req.body.content);
    if (!parsedContent.success) {
      throw AppError.badRequest("Invalid Holy Eucharist content", "VALIDATION_ERROR", parsedContent.error.flatten().fieldErrors);
    }
    return sendSuccess(
      res,
      await service.updateVersionContent(parsedId.data, parsedContent.data, req.user!.id),
      "Holy Eucharist review saved",
    );
  } catch (error) {
    next(error);
  }
}

export async function approveVersion(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = parseVersionId(req.params.id as string);
    if (!parsed.success) throw AppError.badRequest("Invalid version ID", "INVALID_ID_FORMAT");
    return sendSuccess(res, await service.approveVersion(parsed.data, req.user!.id), "Holy Eucharist version approved");
  } catch (error) {
    next(error);
  }
}

export async function publishVersion(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = parseVersionId(req.params.id as string);
    if (!parsed.success) throw AppError.badRequest("Invalid version ID", "INVALID_ID_FORMAT");
    return sendSuccess(res, await service.publishVersion(parsed.data, req.user!.id), "Holy Eucharist version published");
  } catch (error) {
    next(error);
  }
}

export async function getActivation(req: Request, res: Response, next: NextFunction) {
  try {
    return sendSuccess(res, await service.getActivationState(), "Holy Eucharist activation retrieved");
  } catch (error) {
    next(error);
  }
}

export async function updateActivation(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = activationUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.badRequest("Invalid activation request", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
    }
    return sendSuccess(
      res,
      await service.updateActivation(parsed.data.enabled, req.user!.id),
      parsed.data.enabled ? "Holy Eucharist enabled for 48 hours" : "Holy Eucharist disabled",
    );
  } catch (error) {
    next(error);
  }
}

export async function getAvailability(_req: Request, res: Response, next: NextFunction) {
  try {
    return sendSuccess(res, await service.getActivationState(), "Holy Eucharist availability retrieved");
  } catch (error) {
    next(error);
  }
}

export async function getMemberContent(_req: Request, res: Response, next: NextFunction) {
  try {
    return sendSuccess(res, await service.getMemberContent(), "Holy Eucharist content retrieved");
  } catch (error) {
    next(error);
  }
}
