import { z } from "zod";
import type { NestedStudyGuideItem, PageProvenance } from "../../types/bibleStudy.js";

const nestedStudyGuideItemSchema: z.ZodType<NestedStudyGuideItem> = z.object({
  marker: z.string().nullable(),
  text: z.string(),
  level: z.number().int().nonnegative(),
  children: z.array(z.lazy(() => nestedStudyGuideItemSchema)),
});
const pageProvenanceSchema: z.ZodType<PageProvenance> = z.object({
  startPage: z.number().int().positive(),
  endPage: z.number().int().positive(),
}).refine((range) => range.endPage >= range.startPage);

export const createBibleStudySchema = z.object({
  lessonNumber: z.number().int().positive(),
  title: z.string().trim().min(2).max(255),
  studyHeading: z.string().trim().max(255).nullable().optional(),
  topic: z.string().trim().min(2).max(255),
  theme: z.string().trim().min(2).max(255),
  studyDate: z.string().date(),
  textRef: z.string().trim().min(2).max(255),
  scriptureReferences: z.array(z.object({
    raw: z.string(),
    bookId: z.string().uuid().nullable(),
    bookName: z.string().nullable(),
    chapter: z.number().int().positive(),
    verseStart: z.number().int().positive(),
    verseEnd: z.number().int().positive().nullable(),
    recognized: z.boolean(),
    confidenceStatus: z.enum(["high", "medium", "low", "unrecognised"]).optional(),
    confidence: z.number().min(0).max(1).optional(),
    translationLabel: z.string().nullable().optional(),
  })).default([]),
  textContent: z.string().trim().optional(),
  memoryVerseRef: z.string().trim().min(2).max(100),
  memoryVerseText: z.string().trim().min(2),
  aim: z.string().trim().min(2),
  aims: z.array(z.string()).default([]),
  introduction: z.string().trim().min(2),
  studyGuide: z.array(z.string()).default([]),
  discussionQuestions: z.array(z.string()).default([]),
  nestedStudyGuide: z.array(nestedStudyGuideItemSchema).default([]),
  conclusion: z.string().trim().min(2),
  prayerPoints: z.array(z.string()).default([]),
  foodForThought: z.string().trim().nullable().optional(),
  outlineAssetId: z.string().uuid().nullable().optional(),
  sourcePageRange: pageProvenanceSchema.nullable().optional(),
});

export const updateBibleStudySchema = createBibleStudySchema.partial();

export const bibleStudyListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["draft", "published", "archived"]).optional(),
});

export type CreateBibleStudyInput = z.infer<typeof createBibleStudySchema>;
export type UpdateBibleStudyInput = z.infer<typeof updateBibleStudySchema>;

// ---- Bible Study Series ----

const seriesLessonSchema = z.object({
  lessonNumber: z.number().int().positive(),
  title: z.string().trim().min(2).max(255).optional(),
  topic: z.string().trim().min(2).max(255),
  theme: z.string().trim().min(2).max(255).optional(),
  textRef: z.string().trim().min(2).max(255),
  textContent: z.string().trim().optional(),
  memoryVerseRef: z.string().trim().min(2).max(100),
  memoryVerseText: z.string().trim().min(2),
  aim: z.string().trim().min(2),
  aims: z.array(z.string()).default([]),
  introduction: z.string().trim().min(2),
  studyGuide: z.array(z.string()).default([]),
  discussionQuestions: z.array(z.string()).default([]),
  nestedStudyGuide: z.array(nestedStudyGuideItemSchema).default([]),
  scriptureReferences: z.array(z.object({
    raw: z.string(),
    bookId: z.string().uuid().nullable(),
    bookName: z.string().nullable(),
    chapter: z.number().int().positive(),
    verseStart: z.number().int().positive(),
    verseEnd: z.number().int().positive().nullable(),
    recognized: z.boolean(),
    confidenceStatus: z.enum(["high", "medium", "low", "unrecognised"]).optional(),
    confidence: z.number().min(0).max(1).optional(),
    translationLabel: z.string().nullable().optional(),
  })).default([]),
  conclusion: z.string().trim().min(2),
  prayerPoints: z.array(z.string()).default([]),
  studyHeading: z.string().trim().max(255).nullable().optional(),
  foodForThought: z.string().trim().nullable().optional(),
  sourcePageRange: pageProvenanceSchema.nullable().optional(),
});

function requireSeriesTheme(
  input: { theme?: string; lessons: Array<{ theme?: string }> },
  context: z.RefinementCtx
) {
  if (input.theme) return;
  input.lessons.forEach((lesson, index) => {
    if (!lesson.theme) {
      context.addIssue({
        code: "custom",
        path: ["lessons", index, "theme"],
        message: "Provide a series theme or a theme for every lesson.",
      });
    }
  });
}

export const createSeriesSchema = z.object({
  title: z.string().trim().min(2).max(255),
  theme: z.string().trim().min(2).max(255).optional(),
  startDate: z.string().date(),
  academicSessionId: z.string().trim().min(1).optional(),
  lessons: z.array(seriesLessonSchema).min(1, "A series must include at least one lesson"),
}).superRefine(requireSeriesTheme);

export type CreateSeriesInput = z.infer<typeof createSeriesSchema>;

export const updateSeriesSchema = z.object({
  title: z.string().trim().min(2).max(255).optional(),
  theme: z.string().trim().min(2).max(255).nullable().optional(),
  academicSessionId: z.string().trim().min(1).max(20).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one series field is required");

export type UpdateSeriesInput = z.infer<typeof updateSeriesSchema>;

export const updateImportSchema = z.object({
  reviewedPayload: z.record(z.string(), z.any()),
}).strict();

export const rejectImportSchema = z.object({
  reason: z.string().trim().min(3).max(1000),
}).strict();

export const acceptImportSchema = z.object({
  title: z.string().trim().min(2).max(255),
  theme: z.string().trim().min(2).max(255).optional(),
  startDate: z.string().date(),
  academicSessionId: z.string().trim().min(1).optional(),
  lessons: z.array(seriesLessonSchema).min(1),
}).strict().superRefine(requireSeriesTheme);

export const importListQuerySchema = z.object({
  status: z.enum(["processing", "pending_review", "accepted", "rejected", "expired"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const seriesListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});