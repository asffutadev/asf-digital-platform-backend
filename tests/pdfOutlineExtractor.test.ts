import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { PDFParse } from "pdf-parse";
import { extractAllStudies, extractDocumentMetadata, extractDocumentPreview } from "../src/utils/pdfOutlineExtractor.js";

const aliases = {
  studyMarker: ["Study"],
  topic: ["Topic"],
  theme: ["Theme"],
  subTheme: ["Sub-Theme"],
  textRef: ["Text"],
  memoryVerseRef: ["Memory Verse", "Memory Verse to Learn"],
  aim: ["Aim", "Aims"],
  introduction: ["Introduction"],
  studyGuide: ["Study Guide"],
  discussionQuestions: ["Discussion Questions"],
  conclusion: ["Conclusion"],
  prayerPoints: ["Prayer Points"],
  foodForThought: ["Food for Thought"],
};

describe("Bible Study outline extraction", () => {
  it("extracts the complete 26-page Triumphant Believer manual with page provenance", async () => {
    const pdfBuffer = await readFile("tests/fixtures/truimphant believeer.pdf");
    const parser = new PDFParse({
      data: pdfBuffer,
    });
    const textResult = await parser.getText();
    await parser.destroy();

    const pages = textResult.pages.map((page, index) => ({
      pageNumber: index + 1,
      text: page.text || "",
      empty: !page.text?.trim(),
    }));
    const preview = await import("../src/utils/pdfOutlineExtractor.js").then(({ extractDocumentPreview }) =>
      extractDocumentPreview(
        pages,
        "truimphant believeer.pdf",
        "application/pdf",
        pdfBuffer.length,
        "35dc8a099f7ba6fb122e9b15d7bfdef04e3d5d2a935095502db65dbb32725ee7",
        aliases,
        async () => null,
      ),
    );

    expect(textResult.total).toBe(26);
    expect(preview.document.title).toBe("The Triumphant Believer");
    expect(preview.document.academicSession).toBe("2026/2027");
    expect(preview.document.pageCount).toBe(26);
    expect(preview.document.foreword?.pageRange).toEqual({ startPage: 1, endPage: 2 });
    expect(preview.document.preface?.pageRange).toEqual({ startPage: 3, endPage: 4 });
    expect(preview.document.introductoryStudy?.pageRange).toEqual({ startPage: 5, endPage: 6 });
    expect(preview.studiesFound).toBe(12);
    expect(preview.studies.map((study) => study.lessonNumberGuess)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(preview.studies.map((study) => [study.startPage, study.endPage])).toEqual([
      [5, 6], [7, 8], [9, 10], [11, 11], [12, 13], [14, 15], [16, 17],
      [18, 19], [20, 21], [22, 23], [24, 24], [25, 26],
    ]);
    expect(preview.studies[0].extracted.studyHeading).toBe("Introductory Study");
    expect(preview.studies[11].extracted.title).toBe("VICTORY OVER THE WORLD");
    expect(preview.studies[10].extracted.aims.length).toBeGreaterThan(0);
    expect(preview.document.subThemes).toEqual([
      "Position of Victory",
      "Walking in Victory",
      "Experiencing Victory",
    ]);
    expect(preview.studies.every((study) =>
      !study.extracted.subTheme || preview.document.subThemes.includes(study.extracted.subTheme)
    )).toBe(true);
    expect(preview.studies.every((study) => study.extracted.theme === null)).toBe(true);
    expect(preview.studies.every((study) => study.extracted.prayerPoints.length === 0)).toBe(true);
    expect(preview.document.foreword?.scriptureReferences.length).toBeGreaterThan(0);
    expect(preview.document.preface?.scriptureReferences.length).toBeGreaterThan(0);
    expect(preview.persistence).toEqual({ previewOnly: true, uploadToNeon: false, importRecordSaved: true, cloudinarySave: false });
  });
  it("extracts the supplied Triumphant Believer manual structure", async () => {
    const parser = new PDFParse({
      data: await readFile("tests/fixtures/The_Triumphant_Believer_Bible_Study_Outline.pdf"),
    });
    const textResult = await parser.getText();
    await parser.destroy();

    const exactAliases = {
      ...aliases,
      textRef: ["Text", "Texts", "Scripture"],
      subTheme: ["Sub-Theme", "Sub Theme"],
    };
    const studies = await extractAllStudies(
      textResult.text,
      exactAliases,
      async () => null,
    );
    const metadata = extractDocumentMetadata(textResult.text, textResult.total);

    expect(textResult.total).toBe(8);
    expect(metadata).toMatchObject({
      title: "The Triumphant Believer",
      academicSession: "2026/2027",
      pageCount: 8,
      subThemes: ["Position of Victory", "Walking in Victory"],
    });
    expect(studies).toHaveLength(5);
    expect(studies.map(({ extracted }) => extracted.title)).toEqual([
      "Salvation: Jesus the Great Sacrifice",
      "Salvation: Access Through Christ",
      "Prayer: The Fatherhood of God",
      "Prayer: A System of Survival",
      "Prayer and the Ministry of the Word",
    ]);
    expect(studies.map(({ extracted }) => extracted.subTheme)).toEqual([
      "Position of Victory",
      "Position of Victory",
      "Walking in Victory",
      "Walking in Victory",
      "Walking in Victory",
    ]);
    expect(studies.map(({ extracted }) => extracted.memoryVerseRef)).toEqual([
      "Romans 5:18 (NKJV)",
      "John 14:6",
      "Matthew 6:9",
      "Luke 18:1 (KJV)",
      "Acts 6:4 (NIV)",
    ]);
  });

  it("extracts document metadata and preserves AIM/AIMS and Text/Texts variations", async () => {
    const rawText = [
      "THE TRIUMPHANT BELIEVER",
      "2026/2027",
      "Position of Victory",
      "STUDY 1",
      "Salvation: Jesus the Great Sacrifice",
      "Texts: Hebrews 9:11-27; 1 Peter 1:18-19",
      "AIMS:",
      "To enlighten us.",
      "To make us understand.",
      "MEMORY VERSE: Romans 5:18 (NKJV)",
      "But the sacrifice was for sin.",
    ].join("\n");

    const studies = await extractAllStudies(
      rawText,
      aliases,
      async () => null,
    );

    expect(studies).toHaveLength(1);
    expect(studies[0].extracted.lessonNumber).toBe(1);
    expect(studies[0].extracted.title).toBe("Salvation: Jesus the Great Sacrifice");
    expect(studies[0].extracted.subTheme).toBe("Position of Victory");
    expect(studies[0].extracted.textScriptures).toEqual([
      "Hebrews 9:11-27",
      "1 Peter 1:18-19",
    ]);
    expect(studies[0].extracted.aims).toEqual([
      "To enlighten us.",
      "To make us understand.",
    ]);
    expect(studies[0].extracted.memoryVerseText).toContain("sacrifice");

    expect(extractDocumentMetadata(rawText, 8)).toMatchObject({
      title: "The Triumphant Believer",
      academicSession: "2026/2027",
      pageCount: 8,
      subThemes: ["Position of Victory"],
    });
  });

  it("extracts every required field from the sample outline", async () => {
    const parser = new PDFParse({ data: await readFile("tests/fixtures/sample-bible-study.pdf") });
    const text = (await parser.getText()).text;
    await parser.destroy();

    const knownBooks = new Set([
      "matthew", "james", "hosea", "mrk", "jas", "gal", "ecclesiastes", "jn",
      "heb", "john", "jeremiah", "col", "psalm", "proverbs", "peter",
    ]);
    const studies = await extractAllStudies(
      text,
      aliases,
      async (token) => knownBooks.has(token) ? ({ bookId: token, bookName: token }) : null,
    );
    expect(studies).toHaveLength(5);
    expect(studies.map(({ extracted }) => extracted.studyGuide.length)).toEqual([4, 3, 3, 3, 3]);
    expect(studies.map(({ extracted }) => extracted.studyGuide.map((item) => item.split(/\s+/)[0]))).toEqual([
      ["Identify", "Read", "What", "Discuss"],
      ["What", "Read", "Share"],
      ["What", "Read", "Discuss"],
      ["Contrast", "Read", "Discuss"],
      ["What", "Read", "Which"],
    ]);
    expect(studies.map(({ extracted }) => extracted.aims.length)).toEqual([3, 3, 2, 3, 3]);
    const withoutWhitespace = (value: string) => value.replace(/\s+/g, "");
    expect(withoutWhitespace(studies[0].extracted.foodForThought ?? "")).toBe(
      withoutWhitespace("A heart that resists tilling will never know the joy of harvest."),
    );
    expect(studies[0].extracted.studyGuide).not.toContain(studies[0].extracted.foodForThought);
    expect(studies.map(({ extracted }) => extracted.foodForThought !== null)).toEqual([true, true, false, false, true]);
    expect(studies.map(({ extracted }) => extracted.studyHeading)).toEqual([
      "1ST SUNDAY AFTER TRINITY, JUNE 7 2026",
      "2ND SUNDAY AFTER TRINITY, JUNE 14 2026",
      "3RD SUNDAY AFTER TRINITY, JUNE 21 2026",
      "4TH SUNDAY AFTER TRINITY, JUNE 28 2026",
      "5TH SUNDAY AFTER TRINITY, JULY 5 2026",
    ]);
    expect(studies[0].extracted.studyGuide[2]).toContain("over time?");
    expect(studies.map(({ extracted }) => extracted.memoryVerseRef)).toEqual([
      "Matthew 13:8",
      "James 5:8",
      "John 15:2",
      "Jeremiah 17:8",
      "John 15:16",
    ]);
    expect(studies.map(({ extracted }) => extracted.memoryVerseText)).toEqual([
      "But the seed that fell on good soil produced a harvest, some yielding a hundred, some sixty, some thirty times what was sown.",
      "You too, be patient and strengthen your hearts, for the coming of the Lord draws near.",
      "Every branch that bears no fruit He removes, and every branch that bears fruit He trims clean so it may bear even more.",
      "He shall be like a tree planted by the waters, spreading out its roots, unafraid when the heat comes, for its leaves stay green.",
      "You did not choose Me, but I chose you and appointed you to go and bear fruit, fruit that will remain.",
    ]);
    for (const { extracted } of studies) {
      expect(extracted.memoryVerseText).not.toMatch(/---|TO LEARN:/i);
    }
    expect(studies.slice(0, 4).map(({ extracted }) => extracted.prayerPoints.length)).toEqual([0, 0, 0, 0]);
    expect(studies[4].extracted.prayerPoints).toHaveLength(3);
    expect(studies[4].extracted.prayerPoints).not.toContain("transformation.");
    expect(studies[3].extracted.scriptureReferences.some((ref) => ref.raw === "with 17:7-8" && ref.recognized)).toBe(true);
    expect(studies[2].extracted.scriptureReferences.some((ref) => ref.raw === "Xzq 9:3" && !ref.recognized)).toBe(true);
  });

  it("extracts structurally varied documents without fixed-template assumptions", async () => {
    const shortDocument = [
      "Church Growth Manual",
      "Lesson A",
      "Topic: Faithful Stewardship",
      "Introduction",
      "We serve faithfully.",
      "Questions",
      "1. What is stewardship?",
      "  a. Why does it matter?",
      "Custom Reflection",
      "Share a practical example.",
    ].join("\n");
    const irregularDocument = [
      "Weekend Fellowship Outline",
      "Unit 3",
      "Topic: Prayer",
      "Introduction",
      "Prayer shapes discipleship.",
      "Unit 7",
      "Topic: Service",
      "Conclusion",
      "Serve with humility.",
    ].join("\n");

    const shortStudies = await extractAllStudies(
      shortDocument,
      { ...aliases, discussionQuestions: ["Discussion Questions", "Questions"] },
      async () => null,
    );
    const irregularStudies = await extractAllStudies(
      irregularDocument,
      { ...aliases, studyMarker: ["Unit"] },
      async () => null,
    );

    expect(shortStudies).toHaveLength(1);
    expect(shortStudies[0].extracted.topic).toBe("Faithful Stewardship");
    expect(shortStudies[0].extracted.aim).toBeNull();
    expect(shortStudies[0].extracted.discussionQuestions).toHaveLength(1);
    expect(shortStudies[0].extracted.discussionQuestions[0]).toContain("What is stewardship?");
    expect(shortStudies[0].extracted.discussionQuestions[0]).toContain("Custom Reflection");

    expect(irregularStudies.map((study) => study.lessonNumberGuess)).toEqual([3, 7]);
    expect(irregularStudies.map((study) => study.extracted.topic)).toEqual(["Prayer", "Service"]);
  });

  it("reports empty and scanned pages and preserves unknown sections", async () => {
    const preview = await extractDocumentPreview(
      [
        { pageNumber: 1, text: "Scanned Study Manual", empty: false },
        { pageNumber: 2, text: "", empty: true },
      ],
      "scanned.pdf",
      "application/pdf",
      1200,
      "a".repeat(64),
      aliases,
      async () => null,
    );

    expect(preview.document.warnings.join(" ")).toContain("OCR fallback is not configured");
    expect(preview.pages).toEqual([
      { pageNumber: 1, empty: false },
      { pageNumber: 2, empty: true },
    ]);
  });
});
