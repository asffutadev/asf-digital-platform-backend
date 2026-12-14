import { bookIdByAlias } from "../config/bibleBookAliases.config.js";

export interface ScriptureRefMatch {
  raw: string;
  bookId: string | null;
  bookName: string | null;
  chapter: number;
  verseStart: number;
  verseEnd: number | null;
  recognized: boolean;
  confidenceStatus: "high" | "medium" | "low" | "unrecognised";
  confidence: number;
  translationLabel: string | null;
}

export type ResolveBookIdFn = (normalizedToken: string) => Promise<{ bookId: string; bookName: string } | null>;
export type ResolveBooksByAliasFn = (
  normalizedTokens: string[]
) => Promise<Map<string, { bookId: string; bookName: string }>>;

const ROMAN_TO_DIGIT: Record<string, string> = { i: "1", ii: "2", iii: "3" };

function normalizeBookToken(ordinal: string | undefined, word: string): string {
  const cleanWord = word.toLowerCase().replace(/\.$/, "");
  if (!ordinal) return cleanWord;

  const cleanOrdinal = ordinal.toLowerCase().replace(/\.$/, "");
  const digit = /^[123]$/.test(cleanOrdinal) ? cleanOrdinal : ROMAN_TO_DIGIT[cleanOrdinal];
  return digit ? `${digit} ${cleanWord}` : cleanWord;
}

// Matches things like: "Matt 5:3", "1 Tim 2:1-4", "I Ki 17:1", "Jn 3:16", "Rev. 22:21"
const REFERENCE_PATTERN = /\b(?:([123]|I{1,3})\.?\s+|([123])(?=[A-Za-z]))?([A-Za-z]{2,15})\.?\s+(\d{1,3}):(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?/g;

export async function scanForScriptureReferences(
  text: string,
  resolveBookId: ResolveBookIdFn,
  resolveBooksByAlias?: ResolveBooksByAliasFn
): Promise<ScriptureRefMatch[]> {
  const pendingMatches: {
    raw: string;
    normalized: string;
    chapter: number;
    verseStart: number;
    verseEnd: number | null;
    index: number;
  }[] = [];
  let match: RegExpExecArray | null;

  REFERENCE_PATTERN.lastIndex = 0;
  while ((match = REFERENCE_PATTERN.exec(text)) !== null) {
    const [raw, spacedOrdinal, compactOrdinal, word, chapterStr, verseStr, verseEndStr] = match;
    const ordinal = spacedOrdinal ?? compactOrdinal;
    if (word.toLowerCase() === "with" && !ordinal) continue;
    let normalized = normalizeBookToken(ordinal, word);
    let referenceRaw = raw.trim().replace(/\s+/g, " ");
    let referenceIndex = match.index;
    if (ordinal && !bookIdByAlias.has(normalized)) {
      const ordinalPrefix = raw.match(/^([123]|I{1,3})\.?\s+/i)?.[0] ?? "";
      normalized = word.toLowerCase();
      referenceRaw = referenceRaw.slice(ordinalPrefix.length);
      referenceIndex += ordinalPrefix.length;
    }
    pendingMatches.push({
      raw: referenceRaw,
      normalized,
      chapter: parseInt(chapterStr, 10),
      verseStart: parseInt(verseStr, 10),
      verseEnd: verseEndStr ? parseInt(verseEndStr, 10) : null,
      index: referenceIndex,
    });
  }

  const relativePattern = /\bwith\s+(\d{1,3}):(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?/gi;
  let relative: RegExpExecArray | null;
  while ((relative = relativePattern.exec(text)) !== null) {
    const previous = pendingMatches
      .filter((item) => item.index < relative!.index)
      .sort((a, b) => b.index - a.index)[0];
    if (pendingMatches.some((item) => relative!.index >= item.index && relative!.index < item.index + item.raw.length)) {
      continue;
    }
    pendingMatches.push({
      raw: relative[0].trim(),
      normalized: previous?.normalized ?? "",
      chapter: parseInt(relative[1], 10),
      verseStart: parseInt(relative[2], 10),
      verseEnd: relative[3] ? parseInt(relative[3], 10) : null,
      index: relative.index,
    });
  }
  pendingMatches.sort((a, b) => a.index - b.index);

  const uniqueTokens = [...new Set(pendingMatches.map((item) => item.normalized).filter(Boolean))];
  const resolvedBooks = resolveBooksByAlias
    ? await resolveBooksByAlias(uniqueTokens)
    : new Map(
        await Promise.all(
          uniqueTokens.map(async (token) => [token, await resolveBookId(token)] as const)
        )
      );

  return pendingMatches.map(({ raw, normalized, chapter, verseStart, verseEnd }) => {
    const resolved = resolvedBooks.get(normalized) ?? null;
    const translationMatch = raw.match(/\b(?:KJV|NKJV|NIV|NRSV|ESV|NASB|NLT|AMP|ASV|BSB)\b/i);
    const hasOrdinal = /^([123]|I{1,3})(?:\s+|(?=[A-Za-z]))/i.test(raw);
    const confidenceStatus = !resolved
      ? "unrecognised"
      : hasOrdinal
        ? "high"
        : normalized.length <= 3
          ? "medium"
          : "high";
    return {
      raw,
      bookId: resolved?.bookId ?? null,
      bookName: resolved?.bookName ?? null,
      chapter,
      verseStart,
      verseEnd,
      recognized: resolved !== null,
      confidenceStatus,
      confidence: resolved ? (confidenceStatus === "high" ? 0.95 : 0.75) : 0,
      translationLabel: translationMatch?.[0]?.toUpperCase() ?? null,
    };
  });
}