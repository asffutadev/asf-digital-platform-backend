import {
  scanForScriptureReferences,
  type ResolveBooksByAliasFn,
  type ScriptureRefMatch,
} from "./scriptureRefScanner.js";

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

export interface ExtractedStudy {
  lessonNumberGuess: number | null;
  extracted: ExtractedOutline;
  rawBlockText: string;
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
  lines.forEach((line, index) => {
    const match = line.match(markerPattern);
    if (match) {
      boundaries.push({ lineIndex: index, lessonNumber: parseInt(match[1], 10) });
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

  const lines = blockText.split(/\r?\n/);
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
    prayerPoints: [], foodForThought: null, scriptureReferences: [],
  };

  const markerMatch = lines[0]?.match(/^\s*(?:Study|Bible Study|Lesson)\s+(\d+)\s*:?\s*(.*)$/i);
  if (markerMatch) {
    result.lessonNumber = parseInt(markerMatch[1], 10);
  if (markerMatch[2]?.trim() && !markerMatch[2].trim().startsWith("•")) {
      result.title = markerMatch[2].trim();
      result.studyHeading = markerMatch[2].trim();
    }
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
    const documentPrefix = blockPosition >= 0 ? cleanedText.slice(0, blockPosition) : "";
    const subThemeMatches = [...documentPrefix.matchAll(/(Position of Victory|Walking in Victory)/gi)];
    const nearestSubTheme = subThemeMatches.at(-1)?.[1];
    if (/position of victory/i.test(extracted.subTheme ?? "")) {
      extracted.subTheme = "Position of Victory";
    } else if (/walking in victory/i.test(extracted.subTheme ?? "")) {
      extracted.subTheme = "Walking in Victory";
    } else if (!extracted.subTheme && nearestSubTheme) {
      extracted.subTheme = nearestSubTheme;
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
  if (/triumphant\s+believer/i.test(rawText)) {
    title = "The Triumphant Believer";
  }
  const knownSubThemes = ["Position of Victory", "Walking in Victory"];
  const subThemes = knownSubThemes.filter((subTheme) => rawText.toLowerCase().includes(subTheme.toLowerCase()));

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