import { randomUUID } from "node:crypto";
import { PDFParse } from "pdf-parse";
import { AppError } from "../../errors/appError.js";
import type {
  HolyEucharistContent,
  HolyEucharistNode,
  HolyEucharistPageRange,
  HolyEucharistSeason,
  HolyEucharistSection,
} from "../../types/holyEucharist.js";
import { inferHolyEucharistSeason } from "./holyEucharist.validation.js";

export const MAX_HOLY_EUCHARIST_PAGES = 100;

const MAIN_SECTION_TITLES = new Set([
  "THE PREPARATION",
  "THE MINISTRY OF THE WORD",
  "THE INTERCESSION",
  "THE MINISTRY OF THE SACRAMENT",
]);

const MAIN_HEADING_NORMALIZATIONS = new Set([
  "THE PREPARATION",
  "THE MINISTRY OF THE WORD",
  "THE INTERCESSION",
  "THE MINISTRY OF THE SACRAMENT",
]);

const RUBRIC_PREFIXES = [
  "a hymn",
  "an appropriate sentence",
  "appropriate sentence",
  "congregation ",
  "the congregation ",
  "then follows",
  "at the end",
  "during the distribution",
  "before the distribution",
  "the president says",
  "the president takes",
  "the president faces",
  "the president breaks",
  "the president continues",
  "he then says",
  "he then lays",
  "a brief pause",
  "silence may",
  "either here",
  "one or more",
  "two or more",
  "the president and people",
  "the president may",
  "the communicant replies",
  "and all may",
  "all stand",
  "the president himself",
  "if either",
  "the reader shall",
];

export interface HolyEucharistExtraction {
  content: HolyEucharistContent;
  pageCount: number;
  warnings: string[];
}

function isMajorSectionHeading(line: string): boolean {
  return MAIN_SECTION_TITLES.has(line.trim().replace(/\s+/g, " ").toUpperCase());
}

function isHeadingCandidate(line: string): boolean {
  const text = line.trim();
  if (text.length < 3 || text.length > 100 || /[.!?]$/.test(text)) return false;
  const letters = text.replace(/[^A-Za-z]/g, "");
  return letters.length >= 3 && letters === letters.toUpperCase();
}

function isRubric(line: string): boolean {
  const normalized = line.trim().toLowerCase();
  return (normalized.startsWith("(") && normalized.endsWith(")"))
    || RUBRIC_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function sourceRange(page: number): HolyEucharistPageRange {
  return { startPage: page, endPage: page };
}

type ExtractedNodeType = Exclude<HolyEucharistNode["type"], "alternative_group">;

function makeNode(
  type: ExtractedNodeType,
  text: string,
  order: number,
  page: number,
  seasonTags: HolyEucharistSeason[],
  speaker?: string,
): HolyEucharistNode {
  const base = {
    id: randomUUID(),
    order,
    sourcePageRange: sourceRange(page),
    seasonTags,
    needsReview: false,
    reviewNotes: [],
    text,
  };
  if (type === "speaker_line") return { ...base, type, speaker: speaker ?? "Unknown" };
  if (type === "alternative_marker") return { ...base, type, needsReview: true, reviewNotes: ["Alternative branch boundaries and primary selection require coordinator review."] };
  if (type === "rubric") return { ...base, type };
  if (type === "heading") {
    const knownHeading = MAIN_HEADING_NORMALIZATIONS.has(text.trim().toUpperCase())
      || /^(GLORIA IN EXCELSIS|COLLECT FOR PURITY|ACT OF PENITENCE|THE COMMANDMENTS|SUMMARY OF THE LAW|KYRIE ELEISON|TRISAGION|OLD TESTAMENT READING|NEW TESTAMENT READING|EPISTLE|GOSPEL|THE SERMON|THE NICENE CREED|THE PEACE|THE PREPARATION OF THE GIFTS|THE EUCHARISTIC PRAYER|EUCHARISTIC PRAYER|PROPER PREFACES|PRAYER OF HUMBLE ACCESS|THE DISTRIBUTION OF THE EUCHARISTIC ELEMENTS|AFTER COMMUNION|BLESSING)/i.test(text.trim());
    const missingVariableText = /PROPER PREFACES/i.test(text);
    return {
      ...base,
      type,
      needsReview: missingVariableText || !knownHeading,
      reviewNotes: missingVariableText
        ? ["The PDF refers to seasonal Proper Prefaces but does not include their wording."]
        : !knownHeading
          ? ["Confirm this heading classification during review."]
          : [],
    };
  }
  return { ...base, type: "text" };
}

function classifyLine(line: string, page: number, order: number, seasonTags: HolyEucharistSeason[]): HolyEucharistNode {
  const trimmed = line.trim();
  if (/^or(?:\s|$)/i.test(trimmed)) {
    return makeNode("alternative_marker", line, order, page, seasonTags);
  }

  const speaker = /^(President|All|Reader|Deacon|Minister|People|Bishop):/i.exec(trimmed)?.[1];
  if (speaker) return makeNode("speaker_line", line, order, page, seasonTags, speaker);

  if (/collect for the day/i.test(trimmed)) {
    return {
      ...makeNode("rubric", line, order, page, seasonTags),
      needsReview: true,
      reviewNotes: ["The source instructs the reader to say the Collect for the Day but does not include its variable wording."],
    };
  }
  if (/proper preface/i.test(trimmed)) {
    return {
      ...makeNode("rubric", line, order, page, seasonTags),
      needsReview: true,
      reviewNotes: ["The source refers to a Proper Preface but does not include its variable wording."],
    };
  }
  if (isHeadingCandidate(trimmed)) return makeNode("heading", line, order, page, seasonTags);
  if (isRubric(trimmed)) return makeNode("rubric", line, order, page, seasonTags);
  return makeNode("text", line, order, page, seasonTags);
}

export async function extractHolyEucharistContent(buffer: Buffer): Promise<HolyEucharistExtraction> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    const pageCount = result.total || result.pages.length;
    if (pageCount > MAX_HOLY_EUCHARIST_PAGES) {
      throw AppError.badRequest(
        `The PDF exceeds the ${MAX_HOLY_EUCHARIST_PAGES}-page ingestion limit.`,
        "PAGE_LIMIT_EXCEEDED",
      );
    }
    if (pageCount < 1) {
      throw AppError.badRequest("The PDF contains no pages", "INVALID_PDF");
    }

    const warnings: string[] = [];
    const sections: HolyEucharistSection[] = [];
    let activeSection: HolyEucharistSection | null = null;
    let started = false;
    let activeSeasonTags: HolyEucharistSeason[] = [];

    for (const [pageIndex, page] of result.pages.entries()) {
      const pageNumber = pageIndex + 1;
      const lines = (page.text ?? "").split(/\r?\n/);
      if (!page.text?.trim()) warnings.push(`Page ${pageNumber} has no extractable text and requires manual review.`);

      for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed) continue;

        if (!started) {
          if (!isMajorSectionHeading(trimmed)) continue;
          started = true;
        }

        const normalized = trimmed.replace(/\s+/g, " ").toUpperCase();
        if (isMajorSectionHeading(trimmed)) {
          activeSeasonTags = [];
          activeSection = {
            id: randomUUID(),
            title: trimmed,
            kind: "main_order",
            order: sections.length,
            sourcePageRange: sourceRange(pageNumber),
            seasonTags: [],
            nodes: [],
          };
          sections.push(activeSection);
          continue;
        }
        if (!activeSection) continue;

        if (/^OR\s+ADVENT\/LENT$/i.test(trimmed)
          || /^OR\s+CHRISTMAS$/i.test(trimmed)
          || /^OR\s+EASTER DAY TO PENTECOST$/i.test(trimmed)
          || /^OR\s+PENTECOST$/i.test(trimmed)) {
          activeSeasonTags = inferHolyEucharistSeason(trimmed);
        } else if (/^COLLECT FOR PURITY$/i.test(normalized)) {
          activeSeasonTags = [];
        }

        const nodeOrder = activeSection.nodes.length;
        const node = classifyLine(rawLine, pageNumber, nodeOrder, activeSeasonTags);
        activeSection.nodes.push(node);
        const pageRange = activeSection.sourcePageRange;
        activeSection.sourcePageRange = pageRange
          ? { startPage: Math.min(pageRange.startPage, pageNumber), endPage: Math.max(pageRange.endPage, pageNumber) }
          : sourceRange(pageNumber);
        for (const season of activeSeasonTags) {
          if (!activeSection.seasonTags.includes(season)) activeSection.seasonTags.push(season);
        }
      }
    }

    if (!started || sections.length === 0) {
      let fallbackOrder = 0;
      const nodes = result.pages.flatMap((page, pageIndex) =>
        (page.text ?? "")
          .split(/\r?\n/)
          .filter((line) => line.trim())
          .map((line) => ({
            ...makeNode("text", line, fallbackOrder++, pageIndex + 1, []),
            needsReview: true,
            reviewNotes: ["The expected order headings were not identified; classify this extracted passage during review."],
          })),
      );
      sections.push({
        id: randomUUID(),
        title: "Unclassified extracted content",
        kind: "other",
        order: 0,
        sourcePageRange: pageCount ? { startPage: 1, endPage: pageCount } : null,
        seasonTags: [],
        nodes,
      });
      warnings.push("The expected Holy Eucharist order headings were not identified; all extracted text requires manual classification.");
    }

    const alternativeCount = sections.reduce(
      (count, section) => count + section.nodes.filter((node) => node.type === "alternative_marker").length,
      0,
    );
    if (alternativeCount > 0) {
      warnings.push(`${alternativeCount} alternative marker(s) were detected; branch boundaries and primary options require coordinator review.`);
    }
    if (sections.some((section) => section.nodes.some((node) => node.reviewNotes.some((note) => /Collect for the Day|Proper Preface/i.test(note))))) {
      warnings.push("The source references variable Collect for the Day and Proper Preface text that is not included; no wording was invented.");
    }

    return {
      content: { schemaVersion: 1, sections },
      pageCount,
      warnings,
    };
  } finally {
    await parser.destroy();
  }
}
