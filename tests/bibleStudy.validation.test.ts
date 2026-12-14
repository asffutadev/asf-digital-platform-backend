import { describe, expect, it } from "vitest";
import { acceptImportSchema, createSeriesSchema } from "../src/modules/bible-study/bibleStudy.validation.js";

const lessonWithoutTheme = {
  lessonNumber: 1,
  title: "Lesson One",
  topic: "Faith",
  textRef: "John 3:16",
  memoryVerseRef: "John 3:16",
  memoryVerseText: "For God so loved the world.",
  aim: "To test series theme inheritance.",
  introduction: "An introduction.",
  conclusion: "A conclusion.",
};

describe("Bible Study series validation", () => {
  it("allows a series theme to replace repeated per-lesson themes", () => {
    const body = {
      title: "Faith Series",
      theme: "Faith",
      startDate: "2026-06-02",
      lessons: [lessonWithoutTheme],
    };

    expect(createSeriesSchema.safeParse(body).success).toBe(true);
    expect(acceptImportSchema.safeParse(body).success).toBe(true);
  });

  it("requires either a series theme or a theme on every lesson", () => {
    const result = createSeriesSchema.safeParse({
      title: "Faith Series",
      startDate: "2026-06-02",
      lessons: [lessonWithoutTheme],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join(".") === "lessons.0.theme")).toBe(true);
    }
  });
});
