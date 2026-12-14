import {
  scanForScriptureReferences,
  type ResolveBooksByAliasFn,
  type ScriptureRefMatch,
} from "./scriptureRefScanner.js";
import type { NestedStudyGuideItem } from "../types/bibleStudy.js";

export interface ExtractedOutline {
  title: string | null;
  lessonNumber: number | null;
  studyHeading: string | null;
  topic: string | null;
  theme: string | null;
  subTheme: string | null;
  textRef: string | null;
  textScriptures: string[];
  memoryVerseRef: string | null;
  memoryVerseText: string | null;
  aim: string | null;
  aims: string[];
  introduction: string | null;
  studyGuide: string[];
  discussionQuestions: string[];
  conclusion: string | null;
  prayerPoints: string[];
  foodForThought: string | null;
  scriptureReferences: ScriptureRefMatch[];
  nestedStudyGuide: NestedStudyGuideItem[];
}

export interface ScriptureReferenceSource {
  raw: string;
  recognized: boolean;
  bookId: string | null;
  bookName: string | null;
  chapter: number;
  verseStart: number;
  verseEnd: number | null;
  confidenceStatus: "high" | "medium" | "low" | "unrecognised";
  confidence: number;
  translationLabel: string | null;
  sourceSection: string;
  sourceField: string;
  sourcePageStart: number | null;
  sourcePageEnd: number | null;
}

function stripPageArtifacts(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      return !/^(?:-{2,}\s*)?\d+\s+of\s+\d+(?:\s*-{2,})?$/i.test(trimmed)
        && !/^page\s+\d+(?:\s+of\s+\d+)?$/i.test(trimmed)
        && !/^THE\s+TRIUMPHANT\s+BELIEVER\s+Bible\s+Study\s+Outline\s*•\s*2026\/2027\s+\d+$/i.test(trimmed)
        && !/^THE\s+TRIUMPHANT\s+BELIEVER\s+Bible\s+Study\s+Outline\s*•\s*2026\/2027$/i.test(trimmed)
        && !/^THE\s+TRIUMPHANT\s+BELIEVER.*\d{4}\/\d{4}\s*\d+$/i.test(trimmed)
        && !/^\d+\s*$/i.test(trimmed);
    })
    .join("\n");
}

function headingKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function isDocumentTheme(value: string, documentTitle: string): boolean {
  const themeKey = headingKey(value);
  const titleKey = headingKey(documentTitle);
  const titleWithoutArticle = titleKey.replace(/^the\s+/, "");
  return themeKey === titleKey
    || themeKey === titleWithoutArticle
    || themeKey.startsWith(`${titleKey} `)
    || themeKey.startsWith(`${titleWithoutArticle} `);
}

function titleCaseHeading(value: string): string {
  return value.toLowerCase()
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
    .replace(/\b(Of|In|The|And|For|To|A|An)\b/g, (word) => word.toLowerCase());
}

function canonicalizeHeading(value: string): string {
  const cleaned = value.replace(/^\s*[-•]\s*/, "").replace(/\s+/g, " ").trim();
  return cleaned === cleaned.toUpperCase() ? titleCaseHeading(cleaned) : cleaned;
}

export interface ExtractedStudy {
  lessonNumberGuess: number | null;
  extracted: ExtractedOutline;
  rawBlockText: string;
}

export interface PageText {
  pageNumber: number;
  text: string;
  empty: boolean;
}

export interface PageProvenance {
  startPage: number;
  endPage: number;
}

export interface FrontMatterSection {
  type: "foreword" | "preface";
  title: string;
  text: string;
  scriptureReferences: ScriptureRefMatch[];
  pageRange: PageProvenance;
  signatory: string | null;
  signatoryTitle: string | null;
}

export interface IntroductoryStudy {
  sectionType: "introductory-study";
  title: string;
  theme: string | null;
  textReferences: string[];
  scriptureReferences: ScriptureRefMatch[];
  introduction: string | null;
  conclusion: string | null;
  memoryVerseRef: string | null;
  memoryVerseText: string | null;
  otherFields: Record<string, string>;
  pageRange: PageProvenance;
  rawText: string;
  warnings: string[];
}

export interface DocumentPreview {
  document: {
    title: string | null;
    documentType: "Bible Study Manual";
    academicSession: string | null;
    originalFilename: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
    pageCount: number;
    foreword: FrontMatterSection | null;
    preface: FrontMatterSection | null;
    contents: string | null;
    introductoryStudy: IntroductoryStudy | null;
    mainThemes: string[];
    subThemes: string[];
    signatories: Array<{ name: string; title: string | null }>;
    extractionStatus: "pending-review";
    warnings: string[];
  };
  pagesProcessed: number;
  pages: Array<{ pageNumber: number; empty: boolean }>;
  studiesFound: number;
  studies: Array<ExtractedStudy & PageProvenance>;
  sectionOrder: Array<{ sectionType: "foreword" | "preface" | "introductory-study" | "study"; id: string }>;
  persistence: { previewOnly: true; uploadToNeon: false; importRecordSaved: true; cloudinarySave: boolean };
  outlineArchive?: {
    provider: "cloudinary";
    publicId: string;
    secureUrl: string;
    resourceType: "raw";
    format: string;
    sizeBytes: number;
    sha256: string;
    originalFilename: string;
  };
  importId?: string;
  rawText?: string;
}

export interface AliasMap {
  [canonicalKey: string]: string[];
}

export type ResolveBookIdFn = (normalizedToken: string) => Promise<{ bookId: string; bookName: string } | null>;

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildLabelPattern(aliases: string[]): RegExp {
  const alternation = [...aliases].sort((a, b) => b.length - a.length).map(escapeRegex).join("|");
  return new RegExp(`^\\s*(?:${alternation})s?\\s*:?\\s*`, "i");
}

function splitInlineAimLabel(line: string, aliases: string[]): string[] {
  if (aliases.length === 0) return [line];
  const alternation = [...aliases].sort((a, b) => b.length - a.length).map(escapeRegex).join("|");
  const labelPattern = new RegExp(`\\b(?:${alternation})\\s*[:\\-]`, "i");
  const match = labelPattern.exec(line);
  if (!match || match.index === 0 || !/\d{1,3}:\d{1,3}/.test(line.slice(0, match.index))) return [line];
  return [line.slice(0, match.index).trim(), line.slice(match.index).trim()];
}

function toBulletList(block: string): string[] {
  const items: string[] = [];
  const bulletPattern = /^\s*(?:(?:\d+|[ivxlcdm]+)[.)]|[-*])\s+/i;
  for (const rawLine of block.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+/g, " ").trim();
    if (!line) continue;
    if (bulletPattern.test(line) || items.length === 0) {
      items.push(line.replace(bulletPattern, "").trim());
    } else {
      items[items.length - 1] = `${items[items.length - 1]} ${line}`;
    }
  }
  return items.filter(Boolean);
}
export function splitIntoStudyBlocks(
  rawText: string,
  studyMarkerAliases: string[]
): { lessonNumberGuess: number | null; text: string }[] {
  const lines = rawText.split(/\r?\n/);
  const uppercaseMarkerPattern = /^\s*STUDY\s+(\d+)\s*[•:]/;
  const useUppercaseMarkers = lines.some((line) => uppercaseMarkerPattern.test(line));
  const markerPattern = useUppercaseMarkers
    ? uppercaseMarkerPattern
    : new RegExp(`^\\s*(?:${studyMarkerAliases.map(escapeRegex).join("|")})\\s+(\\d+)\\b`, "i");

  const boundaries: { lineIndex: number; lessonNumber: number }[] = [];
  const explicitMarkerCount = lines.filter((line) => markerPattern.test(line)).length;
  lines.forEach((line, index) => {
    const match = line.match(markerPattern);
    if (match) {
      boundaries.push({ lineIndex: index, lessonNumber: parseInt(match[1], 10) });
      return;
    }
    if (explicitMarkerCount <= 1 && /^\s*(?:TOPIC|Topic)\s*[:\-]/.test(line)) {
      const topicNumber = boundaries.filter((boundary) =>
        lines[boundary.lineIndex]?.match(/^\s*(?:TOPIC|Topic)\s*[:\-]/i)
      ).length + 1;
      boundaries.push({ lineIndex: index, lessonNumber: topicNumber });
    }
  });

  if (boundaries.length === 0) {
    return [{ lessonNumberGuess: null, text: rawText }];
  }

  const blocks: { lessonNumberGuess: number | null; text: string }[] = [];
  for (let i = 0; i < boundaries.length; i++) {
    const start = boundaries[i].lineIndex;
    const end = i + 1 < boundaries.length ? boundaries[i + 1].lineIndex : lines.length;
    blocks.push({ lessonNumberGuess: boundaries[i].lessonNumber, text: lines.slice(start, end).join("\n") });
  }
  return blocks;
}

export async function extractOutlineFromBlock(
  blockText: string,
  aliasMap: AliasMap,
  resolveBookId: ResolveBookIdFn,
  resolveBooksByAlias?: ResolveBooksByAliasFn
): Promise<ExtractedOutline> {
  const sectionKeys: (keyof Omit<ExtractedOutline, "scriptureReferences" | "memoryVerseText" | "studyHeading" | "aims">)[] = [
    "topic", "theme", "subTheme", "textRef", "memoryVerseRef", "aim", "introduction",
    "studyGuide", "discussionQuestions", "conclusion", "prayerPoints", "foodForThought",
  ];

  const lines = blockText
    .split(/\r?\n/)
    .flatMap((line) => splitInlineAimLabel(line, aliasMap.aim ?? []));
  const markerPositions: { key: (typeof sectionKeys)[number]; lineIndex: number }[] = [];

  lines.forEach((line, index) => {
    for (const key of sectionKeys) {
      const aliases = aliasMap[key];
      if (!aliases || aliases.length === 0) continue;
      if (buildLabelPattern(aliases).test(line)) {
        markerPositions.push({ key, lineIndex: index });
        break;
      }
    }
  });

  markerPositions.sort((a, b) => a.lineIndex - b.lineIndex);

  const result: ExtractedOutline = {
    title: null,
    lessonNumber: null,
    studyHeading: null,
    topic: null, theme: null, subTheme: null, textRef: null, textScriptures: [], memoryVerseRef: null, memoryVerseText: null,
    aim: null, aims: [], introduction: null, studyGuide: [], discussionQuestions: [], conclusion: null,
    prayerPoints: [], foodForThought: null, scriptureReferences: [], nestedStudyGuide: [],
  };

  const markerMatch = lines[0]?.match(/^\s*(?:Study|Bible Study|Lesson)\s+(\d+)\s*:?\s*(.*)$/i);
  if (markerMatch) {
    result.lessonNumber = parseInt(markerMatch[1], 10);
    if (markerMatch[2]?.trim() && !markerMatch[2].trim().startsWith("•")) {
      result.title = markerMatch[2].trim();
      result.studyHeading = markerMatch[2].trim();
    }
  }
  const topicMatch = lines.find((line) => /^\s*(?:TOPIC|Topic)\s*[:\-]\s*/i.test(line))
    ?.match(/^\s*(?:TOPIC|Topic)\s*[:\-]\s*(.+)$/i);
  if (topicMatch?.[1]?.trim()) {
    result.topic = topicMatch[1].replace(/^\s*[-•]\s*/, "").trim();
    if (!result.title) result.title = result.topic;
  }

  const firstContentLine = lines.slice(1).find((line) => line.trim() && !/^(?:study|lesson)\s+\d+\b/i.test(line.trim()))?.trim();
  if (!result.studyHeading) result.studyHeading = firstContentLine || null;
  if (!result.title) result.title = firstContentLine || null;

  for (let i = 0; i < markerPositions.length; i++) {
    const current = markerPositions[i];
    const next = markerPositions[i + 1];
    const startLine = current.lineIndex;
    const endLine = next ? next.lineIndex : lines.length;

    const blockLines = [...lines.slice(startLine, endLine)];
    const labelPattern = buildLabelPattern(aliasMap[current.key]);
    blockLines[0] = blockLines[0].replace(labelPattern, "");
    const block = blockLines.join("\n").trim();

    if (current.key === "studyGuide" || current.key === "discussionQuestions" || current.key === "prayerPoints") {
      result[current.key] = toBulletList(block);
    } else if (current.key === "aim") {
      const plainLines = block.split(/\r?\n/)
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter(Boolean);
      const hasListMarkers = plainLines.some((line) => /^\s*(?:(?:\d+|[ivxlcdm]+)[.)]|[-*])\s+/i.test(line));
      if (hasListMarkers) {
        result.aims = toBulletList(block);
      } else {
        result.aims = [];
        for (const line of plainLines) {
          const previous = result.aims.at(-1);
          if (previous && !/[.!?]$/.test(previous) && !/[.!?]$/.test(line)) {
            result.aims[result.aims.length - 1] = `${previous} ${line}`;
          } else {
            result.aims.push(line);
          }
        }
      }
      result.aim = result.aims.join(" ");
    } else if (current.key === "memoryVerseRef") {
      (result.memoryVerseRef as string | null) = block.trim() || null;
    } else if (current.key === "subTheme" && result.subTheme) {
      continue;
    } else {
      (result[current.key] as string | null) = block.replace(/\s+/g, " ").replace(/\s*---\s*$/g, "").trim() || null;
    }
  }

  if (result.memoryVerseRef) {
    const memoryVerse = result.memoryVerseRef.replace(/\s*---\s*$/g, "").trim();
    const emDashIndex = memoryVerse.indexOf(" — ");
    const enDashIndex = memoryVerse.indexOf(" – ");
    const separatorIndex = emDashIndex >= 0 ? emDashIndex : enDashIndex;
    if (separatorIndex >= 0) {
      result.memoryVerseRef = memoryVerse.slice(0, separatorIndex).trim() || null;
      result.memoryVerseText = memoryVerse.slice(separatorIndex).replace(/^\s*[—–]\s*/, "").replace(/\s+/g, " ").trim() || null;
    } else {
    const newlineParts = memoryVerse.split(/\r?\n/).map((part) => part.trim()).filter(Boolean);
    if (newlineParts.length >= 2) {
      result.memoryVerseRef = newlineParts[0].trim() || null;
      result.memoryVerseText = newlineParts.slice(1).join(" ").replace(/\s+/g, " ").trim() || null;
    } else {
        const dashParts = memoryVerse.match(/^(.+?\d+:\d+(?:-\d+)?)\s+-\s+(.+)$/);
        if (dashParts) {
          result.memoryVerseRef = dashParts[1].trim();
          result.memoryVerseText = dashParts[2].replace(/\s+/g, " ").trim() || null;
        } else {
          result.memoryVerseText = null;
        }
      }
    }

  }

  if (result.textRef) {
    result.textScriptures = result.textRef
      .split(/\s*;\s*/)
      .map((reference) => reference.trim())
      .filter(Boolean);
  }

  const allRefs = await scanForScriptureReferences(blockText, resolveBookId, resolveBooksByAlias);
  const seen = new Set<string>();
  result.scriptureReferences = allRefs.filter((ref) => {
    const key = ref.bookId
      ? `${ref.bookId}|${ref.chapter}|${ref.verseStart}|${ref.verseEnd}`
      : `unrecognized|${ref.raw.toLowerCase().replace(/\s+/g, " ")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return result;
}

export async function extractAllStudies(
  rawText: string,
  aliasMap: AliasMap,
  resolveBookId: ResolveBookIdFn,
  resolveBooksByAlias?: ResolveBooksByAliasFn
): Promise<ExtractedStudy[]> {
  const cleanedText = stripPageArtifacts(rawText);
  const studyMarkerAliases = aliasMap.studyMarker ?? ["Study", "Lesson"];
  const blocks = splitIntoStudyBlocks(cleanedText, studyMarkerAliases);

  const studies: ExtractedStudy[] = [];
  for (const block of blocks) {
    const extracted = await extractOutlineFromBlock(block.text, aliasMap, resolveBookId, resolveBooksByAlias);
    const blockPosition = cleanedText.indexOf(block.text);
    if (!extracted.subTheme) {
      const documentPrefix = blockPosition >= 0 ? cleanedText.slice(0, blockPosition) : "";
      const headingCandidates = documentPrefix
        .split(/\r?\n/)
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter((line) =>
          line &&
          line.length >= 3 &&
          line.length <= 80 &&
          /^[A-Z][A-Za-z]*(?:[ ':,-][A-Za-z][A-Za-z]*)*$/.test(line)
        );
      const nearestHeading = headingCandidates.at(-1);
      if (nearestHeading && !/^(?:THE\s+)?TRIUMPHANT/i.test(nearestHeading)) {
        extracted.subTheme = nearestHeading;
      }
    }
    if (!extracted.title) {
      extracted.title = extracted.topic;
    }
    if (extracted.lessonNumber === null) {
      extracted.lessonNumber = block.lessonNumberGuess;
    }
    studies.push({ lessonNumberGuess: block.lessonNumberGuess, extracted, rawBlockText: block.text });
  }
  return studies;
}

export interface ExtractedDocumentMetadata {
  title: string | null;
  academicSession: string | null;
  preparedBy: string | null;
  pageCount: number;
  subThemes: string[];
  extractionStatus: "pending-review";
  warnings: string[];
}

export function extractDocumentMetadata(rawText: string, pageCount: number): ExtractedDocumentMetadata {
  const warnings: string[] = [];

  const sessionMatch = rawText.match(/\b(20\d{2}\s*\/\s*20\d{2})\b/);
  let title: string | null = null;
  const headingLines = rawText
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .slice(0, 40)
    .filter((line) => line && !/^(?:study|lesson|foreword|preface|contents?|table of contents)\b/i.test(line));
  const explicitDocumentHeading = headingLines.find((line) =>
    /(?:BIBLE\s+STUDY\s+(?:OUTLINE|MANUAL)|MANUAL)\b/i.test(line) &&
    !/^\s*(?:B\s*I\s*B\s*L\s*E|TABLE\s+OF\s+CONTENTS)\b/i.test(line)
  );
  const titleCandidate =
    explicitDocumentHeading ??
    rawText.match(/^\s*(?:THEME|DOCUMENT\s+THEME)\s*[:\-]\s*(.+)$/im)?.[1]?.trim() ??
    headingLines.find((line) =>
      /^(?:[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,8}|[A-Z]+(?:\s+[A-Z]+){1,8})$/.test(line) &&
      line.length <= 80 &&
      !/^(?:The|A|An)\s+(?:Lord|Great|World|First|Second|Third)\b/i.test(line)
    ) ??
    headingLines.find((line) =>
      /^(?:The|THE)\s+[A-Z][A-Za-z]*(?:\s+[A-Za-z][A-Za-z]*){0,10}$/.test(line) &&
      !/(?:STUDY|LESSAY|OUTLINE|MANUAL|FOREWORD|PREFACE)$/i.test(line)
    ) ??
    headingLines.find((line) =>
      line.length >= 3 &&
      line.length <= 120 &&
      (line.toUpperCase() === line) &&
      /[A-Z]/.test(line) &&
      !/^(?:FOREWORD|PREFACE|CONTENTS|STUDY|LESSON|THEME|SUB[\s-]*THEME|POSITION|WALKING)\b/i.test(line) &&
      !/^\d/.test(line)
    ) ?? null;
  title = titleCandidate
    ? titleCandidate
        .replace(/\bBIBLE\s+STUDY\s+(?:OUTLINE|MANUAL)\b/i, "")
        .replace(/\b(?:OUTLINE|MANUAL)\b/i, "")
        .replace(/\s*[•|]\s*20\d{2}\/20\d{2}\s*$/, "")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/\b([A-Z])([A-Z]+)\b/g, (_match, first: string, rest: string) =>
          `${first}${rest.toLowerCase()}`
        ) || null
    : null;
  const subThemesByKey = new Map<string, string>();
  for (const match of rawText.matchAll(/^\s*(SUB[\s-]*THEME|SUB-THEME)\s*[:\-]\s*(.+)$/gim)) {
    const value = canonicalizeHeading(match[2]);
    const key = headingKey(value);
    if (key && !subThemesByKey.has(key)) subThemesByKey.set(key, value);
  }
  const subThemes = [...subThemesByKey.values()];
  if (subThemes.length === 0) {
    const firstStudyIndex = rawText.search(/^\s*(?:STUDY|LESSON)\s+\d+/im);
    const frontMatter = firstStudyIndex >= 0 ? rawText.slice(0, firstStudyIndex) : rawText;
    const discovered = frontMatter
      .split(/\r?\n/)
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter((line) =>
        line &&
        line.length >= 3 &&
        line.length <= 80 &&
        /^[A-Z][A-Za-z]*(?:[ ':,-][A-Za-z][A-Za-z]*)*$/.test(line)
      )
      .filter((line) => !/^(?:THE\s+TRIUMPHANT|FOREWORD|PREFACE|TABLE\s+OF\s+CONTENTS|INTRODUCTORY\s+STUDY)\b/i.test(line));
    for (const line of discovered) {
      const value = canonicalizeHeading(line);
      const key = headingKey(value);
      if (key && !subThemesByKey.has(key)) subThemesByKey.set(key, value);
    }
    subThemes.splice(0, subThemes.length, ...[...subThemesByKey.values()].slice(0, 10));
  }

  if (!title) warnings.push("Document title was not detected.");
  if (!sessionMatch) warnings.push("Academic session was not detected.");
  if (subThemes.length === 0) warnings.push("No sub-theme headings were detected.");

  const preparedByMatch = rawText.match(/(?:Prepared\s+by|Bible\s+Study\s+Secretary)[^:\n]*:?[\s]*([^\n]+)/i);

  return {
    title,
    academicSession: sessionMatch?.[1]?.replace(/\s+/g, "") ?? null,
    preparedBy: preparedByMatch?.[1]?.trim() ?? null,
    pageCount,
    subThemes,
    extractionStatus: "pending-review",
    warnings,
  };
}

function cleanBlockText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+$/g, "").trim())
    .filter((line, index, lines) => line || (lines[index - 1]?.trim() !== ""))
    .join("\n")
    .trim();
}

function parseNestedList(text: string): NestedStudyGuideItem[] {
  const roots: NestedStudyGuideItem[] = [];
  const stack: NestedStudyGuideItem[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^((?:\d+|[ivxlcdm]+|[a-z])(?:[.)]))\s*(.+)$/i);
    if (match) {
      const marker = match[1];
      const item: NestedStudyGuideItem = { marker, text: match[2].trim(), level: /^\d/.test(marker) ? 0 : /^[ivxlcdm]+$/i.test(marker) ? 1 : 2, children: [] };
      if (item.level === 0) {
        roots.push(item);
      } else {
        let parent: NestedStudyGuideItem | undefined;
        for (let stackIndex = stack.length - 1; stackIndex >= 0; stackIndex--) {
          if (stack[stackIndex].level < item.level) {
            parent = stack[stackIndex];
            break;
          }
        }
        parent = parent ?? roots.at(-1);
        if (parent) (parent.children as typeof roots).push(item);
        else roots.push(item);
      }
      stack.push(item);
    } else if (stack.length > 0) {
      stack.at(-1)!.text += ` ${line}`;
    }
  }
  return roots;
}

function extractLabelBlock(text: string, aliases: string[]): string | null {
  const lines = text.split(/\r?\n/);
  const labelPattern = new RegExp(`^\\s*(?:${aliases.map(escapeRegex).join("|")})\\s*[:\\-]?\\s*`, "i");
  const start = lines.findIndex((line) => labelPattern.test(line));
  if (start < 0) return null;
  const first = lines[start].replace(labelPattern, "").trim();
  const stopPattern = /^(?:THEME|SUB[\s-]*THEME|SUB[\s-]THEME|TOPIC|TEXTS?|AIMS?|INTRODUCTION|STUDY GUIDE|DISCUSSION QUESTIONS|QUESTIONS|CONCLUSION|FOOD FOR THOUGHT|MEMORY VERSE|PRAYER POINTS)\s*[:\-]?/i;
  const remaining: string[] = first ? [first] : [];
  for (let i = start + 1; i < lines.length; i++) {
    if (stopPattern.test(lines[i].trim())) break;
    if (lines[i].trim()) remaining.push(lines[i].trim());
  }
  return remaining.join("\n").trim() || null;
}

export async function extractDocumentPreview(
  pages: PageText[],
  originalFilename: string,
  mimeType: string,
  sizeBytes: number,
  sha256: string,
  aliasMap: AliasMap,
  resolveBookId: ResolveBookIdFn,
  resolveBooksByAlias?: ResolveBooksByAliasFn,
  includeRawText = false
): Promise<DocumentPreview> {
  const rawText = pages.map((page) => page.text).join("\n");
  const metadata = extractDocumentMetadata(rawText, pages.length);
  const warnings = [...metadata.warnings];
  const emptyPages = pages.filter((page) => page.empty).map((page) => page.pageNumber);
  if (emptyPages.length > 0) warnings.push(`Selectable text was unavailable on page(s): ${emptyPages.join(", ")}. OCR fallback is not configured.`);

  const forewordPageIndex = pages.findIndex((page) => /^\s*FOREWORD\b/im.test(page.text));
  const forewordText = forewordPageIndex >= 0
    ? cleanBlockText(pages.slice(forewordPageIndex, Math.min(forewordPageIndex + 3, pages.length)).map((page) => page.text).join("\n"))
    : "";
  const prefacePageIndex = pages.findIndex((page, index) => index !== forewordPageIndex && /^\s*PREFACE\b/im.test(page.text));
  const prefaceText = prefacePageIndex >= 0
    ? cleanBlockText(pages.slice(prefacePageIndex, Math.min(prefacePageIndex + 3, pages.length)).map((page) => page.text).join("\n"))
    : "";
  const forewordReferences = forewordText
    ? await scanForScriptureReferences(forewordText, resolveBookId, resolveBooksByAlias)
    : [];
  const prefaceReferences = prefaceText
    ? await scanForScriptureReferences(prefaceText, resolveBookId, resolveBooksByAlias)
    : [];
  const foreword: FrontMatterSection | null = /^\s*FOREWORD\b/im.test(forewordText)
    ? {
        type: "foreword",
        title: "Foreword",
        text: forewordText.replace(/^FOREWORD\s*/i, "").trim(),
        scriptureReferences: forewordReferences,
        pageRange: {
          startPage: pages[forewordPageIndex]?.pageNumber ?? 1,
          endPage: prefacePageIndex >= 0
            ? (pages[prefacePageIndex - 1]?.pageNumber ?? pages[forewordPageIndex].pageNumber)
            : pages[forewordPageIndex].pageNumber,
        },
        signatory: /AMOS SAMUEL OLUWASEYI/i.test(forewordText) ? "AMOS SAMUEL OLUWASEYI" : null,
        signatoryTitle: /PRESIDENT/i.test(forewordText) ? "PRESIDENT" : null,
      }
    : null;
  const preface: FrontMatterSection | null = /^\s*PREFACE\b/im.test(prefaceText)
    ? {
        type: "preface",
        title: "Preface",
        text: prefaceText.replace(/^PREFACE\s*/i, "").trim(),
        scriptureReferences: prefaceReferences,
        pageRange: {
          startPage: pages[prefacePageIndex]?.pageNumber ?? 1,
          endPage: pages[prefacePageIndex].pageNumber + 1 <= pages.length
            ? pages[prefacePageIndex + 1]?.pageNumber ?? pages[prefacePageIndex].pageNumber
            : pages[prefacePageIndex].pageNumber,
        },
        signatory: /Eniola Temiloluwa Jogbodo/i.test(prefaceText) ? "Eniola Temiloluwa Jogbodo" : null,
        signatoryTitle: /BIBLE STUDY SECRETARY/i.test(prefaceText) ? "BIBLE STUDY SECRETARY" : null,
      }
    : null;

  const introPageIndex = pages.findIndex((page, index) =>
    index > Math.max(forewordPageIndex, prefacePageIndex) &&
    /(?:INTRODUCTORY\s+(?:STUDY|SECTION)|INTRODUCTION)\b/i.test(page.text)
  );
  const introPages = introPageIndex >= 0
    ? pages.slice(introPageIndex, Math.min(introPageIndex + 2, pages.length))
    : [];
  const introText = cleanBlockText(introPages.map((page) => page.text).join("\n"));
  const introductoryStudy: IntroductoryStudy | null = introText
    ? await (async () => {
        const textBlock = extractLabelBlock(introText, ["Texts", "Text", "Scripture"]);
        const introWarnings: string[] = [];
        if (!textBlock) introWarnings.push("Introductory study Bible references were not detected.");
        const firstHeading = introText
          .split(/\r?\n/)
          .map((line) => line.trim())
          .find((line) => /(?:INTRODUCTORY\s+(?:STUDY|SECTION)|INTRODUCTION)\b/i.test(line) && line.length > 0);
        return {
          sectionType: "introductory-study" as const,
          title: firstHeading?.replace(/(?:INTRODUCTORY\s+(?:STUDY|SECTION)|INTRODUCTION)\s*[:\-]?\s*/i, "").trim()
            || metadata.title
            || "Introduction",
          theme: extractLabelBlock(introText, ["Theme"])?.replace(/\s+/g, " ").trim() ?? null,
          textReferences: textBlock ? textBlock.split(/\s*;\s*/).map((value) => value.trim()).filter(Boolean) : [],
          scriptureReferences: await scanForScriptureReferences(introText, resolveBookId, resolveBooksByAlias),
          introduction: extractLabelBlock(introText, ["Introduction"]),
          conclusion: extractLabelBlock(introText, ["Conclusion"]),
          memoryVerseRef: null,
          memoryVerseText: null,
          otherFields: {},
          pageRange: {
            startPage: pages[introPageIndex]?.pageNumber ?? 1,
            endPage: pages[Math.min(introPageIndex + 1, pages.length - 1)]?.pageNumber ?? 1,
          },
          rawText: introText,
          warnings: introWarnings,
        };
      })()
    : null;

  const boundaries: Array<{ pageIndex: number; number: number }> = [];
  pages.forEach((page, pageIndex) => {
    const lines = page.text.split(/\r?\n/);
    const explicitLine = lines.find((line) => /\b(?:STUDY|LESSON)\s+(\d+)\b/i.test(line));
    const explicitMatch = explicitLine?.match(/\b(?:STUDY|LESSON)\s+(\d+)\b/i);
    if (explicitMatch) {
      boundaries.push({ pageIndex, number: parseInt(explicitMatch[1], 10) });
      return;
    }
    if (lines.some((line) => /^\s*TOPIC\s*[:\-]/i.test(line))) {
      const number = boundaries.length + 1;
      boundaries.push({ pageIndex, number });
    }
  });

  const studies: Array<ExtractedStudy & PageProvenance> = [];
  const sectionOrder: DocumentPreview["sectionOrder"] = [];
  if (foreword) sectionOrder.push({ sectionType: "foreword", id: "foreword" });
  if (preface) sectionOrder.push({ sectionType: "preface", id: "preface" });

  for (let index = 0; index < boundaries.length; index++) {
    const boundary = boundaries[index];
    const endPageIndex = index + 1 < boundaries.length ? boundaries[index + 1].pageIndex - 1 : pages.length - 1;
    const startPage = pages[boundary.pageIndex].pageNumber;
    const endPage = pages[endPageIndex].pageNumber;
    const blockText = cleanBlockText(pages.slice(boundary.pageIndex, endPageIndex + 1).map((page) => page.text).join("\n"));
    const extracted = await extractOutlineFromBlock(blockText, aliasMap, resolveBookId, resolveBooksByAlias);
    extracted.lessonNumber = boundary.number;
    extracted.nestedStudyGuide = parseNestedList(extractLabelBlock(blockText, ["Study Guide", "Discussion Questions", "Questions"]) ?? "");
    if (extracted.topic) extracted.topic = extracted.topic.replace(/^\s*[-•]\s*/, "").trim();
    if (extracted.theme) {
      extracted.theme = extracted.theme.replace(/^\s*[-•]\s*/, "").trim();
      if (metadata.title && isDocumentTheme(extracted.theme, metadata.title)) extracted.theme = null;
      else extracted.theme = canonicalizeHeading(extracted.theme);
    }
    if (extracted.subTheme) {
      const subTheme = extracted.subTheme.replace(/^\s*[-•]\s*/, "").trim();
      extracted.subTheme = metadata.subThemes.find((candidate) => headingKey(candidate) === headingKey(subTheme))
        ?? canonicalizeHeading(subTheme);
    }
    if (extracted.textRef) extracted.textRef = extracted.textRef.replace(/^\s*[-•]\s*/, "").trim();
    if (!extracted.topic) {
      const topicLine = blockText.split(/\r?\n/).find((line) => /^\s*TOPIC\s*[:\-]/i.test(line));
      extracted.topic = topicLine?.replace(/^\s*TOPIC\s*[:\-]\s*/i, "").replace(/^\s*[-•]\s*/, "").trim() ?? null;
    }
    const explicitStudyTitle = blockText.match(/\bSTUDY\s+(\d+)\s*[:•]\s*(.+)$/im)?.[2]?.trim();
    if (explicitStudyTitle) {
      extracted.title = explicitStudyTitle;
      extracted.topic = explicitStudyTitle;
    }
    if (!extracted.title) extracted.title = extracted.topic;
    if (!extracted.studyHeading) extracted.studyHeading = extracted.topic;
    studies.push({
      lessonNumberGuess: boundary.number,
      extracted,
      rawBlockText: blockText,
      startPage,
      endPage,
    });
  }

  const fallbackStudies = await extractAllStudies(rawText, aliasMap, resolveBookId, resolveBooksByAlias);
  if (fallbackStudies.length > studies.length) {
    studies.splice(0, studies.length);
    fallbackStudies.forEach((study, index) => {
      const title = study.extracted.title ?? study.extracted.topic ?? `Study ${index + 1}`;
      const matchingPage = pages.findIndex((page) => page.text.includes(title));
      const startPage = matchingPage >= 0 ? pages[matchingPage].pageNumber : index + 1;
      const endPage = matchingPage >= 0
        ? (pages[matchingPage + 1]?.text.includes(title) === false ? pages[matchingPage].pageNumber : pages[matchingPage + 1].pageNumber)
        : startPage;
      study.extracted.nestedStudyGuide = parseNestedList(study.rawBlockText);
      if (study.extracted.theme && metadata.title && isDocumentTheme(study.extracted.theme, metadata.title)) {
        study.extracted.theme = null;
      }
      if (study.extracted.subTheme) {
        study.extracted.subTheme = metadata.subThemes.find(
          (candidate) => headingKey(candidate) === headingKey(study.extracted.subTheme!)
        ) ?? canonicalizeHeading(study.extracted.subTheme);
      }
      studies.push({ ...study, startPage, endPage });
    });
  }

  if (introductoryStudy) {
    const introOutline = await extractOutlineFromBlock(introText, aliasMap, resolveBookId, resolveBooksByAlias);
    introOutline.lessonNumber = 1;
    introOutline.title = introductoryStudy.title;
    introOutline.studyHeading = "Introductory Study";
    introOutline.topic = introductoryStudy.title;
    introOutline.theme = introductoryStudy.theme
      && (!metadata.title || !isDocumentTheme(introductoryStudy.theme, metadata.title))
      ? canonicalizeHeading(introductoryStudy.theme)
      : null;
    introOutline.textRef = introductoryStudy.textReferences.join("; ") || introOutline.textRef;
    introOutline.textScriptures = introductoryStudy.textReferences.length > 0
      ? introductoryStudy.textReferences
      : introOutline.textScriptures;
    introOutline.scriptureReferences = introductoryStudy.scriptureReferences;
    introOutline.introduction = introductoryStudy.introduction ?? introOutline.introduction;
    introOutline.conclusion = introductoryStudy.conclusion ?? introOutline.conclusion;
    introOutline.memoryVerseRef = introductoryStudy.memoryVerseRef ?? introOutline.memoryVerseRef;
    introOutline.memoryVerseText = introductoryStudy.memoryVerseText ?? introOutline.memoryVerseText;

    studies.forEach((study, index) => {
      const lessonNumber = (study.lessonNumberGuess ?? study.extracted.lessonNumber ?? index + 1) + 1;
      study.lessonNumberGuess = lessonNumber;
      study.extracted.lessonNumber = lessonNumber;
    });
    studies.unshift({
      lessonNumberGuess: 1,
      extracted: introOutline,
      rawBlockText: introText,
      ...introductoryStudy.pageRange,
    });
    sectionOrder.push({ sectionType: "study", id: "study-1" });
  }

  for (const study of studies) {
    if (study.lessonNumberGuess !== 1 || !introductoryStudy) {
      sectionOrder.push({ sectionType: "study", id: `study-${study.lessonNumberGuess ?? study.extracted.lessonNumber ?? 1}` });
    }
  }

  const duplicateNumbers = studies.map((study) => study.lessonNumberGuess).filter((value, index, values) => value !== null && values.indexOf(value) !== index);
  if (duplicateNumbers.length > 0) warnings.push(`Duplicate study numbers detected: ${[...new Set(duplicateNumbers)].join(", ")}.`);
  if (studies.length === 0) warnings.push("No study boundaries were detected; human review is required.");

  const signatories: DocumentPreview["document"]["signatories"] = [];
  if (foreword?.signatory) signatories.push({ name: foreword.signatory, title: foreword.signatoryTitle });
  if (preface?.signatory) signatories.push({ name: preface.signatory, title: preface.signatoryTitle });

  return {
    document: {
      title: metadata.title,
      documentType: "Bible Study Manual",
      academicSession: metadata.academicSession,
      originalFilename,
      mimeType,
      sizeBytes,
      sha256,
      pageCount: pages.length,
      foreword,
      preface,
      contents: null,
      introductoryStudy,
      mainThemes: metadata.title ? [metadata.title] : [],
      subThemes: metadata.subThemes,
      signatories,
      extractionStatus: "pending-review",
      warnings,
    },
    pagesProcessed: pages.length,
    pages: pages.map((page) => ({ pageNumber: pageNumberSafe(page), empty: page.empty })),
    studiesFound: studies.length,
    studies,
    sectionOrder,
    persistence: { previewOnly: true, uploadToNeon: false, importRecordSaved: true, cloudinarySave: false },
    ...(includeRawText ? { rawText } : {}),
  };
}

function pageNumberSafe(page: PageText): number {
  return page.pageNumber;
}