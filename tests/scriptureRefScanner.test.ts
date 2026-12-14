import { describe, expect, it } from "vitest";
import { bookIdByAlias } from "../src/config/bibleBookAliases.config.js";
import { scanForScriptureReferences } from "../src/utils/scriptureRefScanner.js";

const canonicalBooks: Record<string, string> = {
  genesis: "Genesis",
  luke: "Luke",
  matthew: "Matthew",
  romans: "Romans",
  "2-timothy": "2 Timothy",
};

async function resolveBook(token: string) {
  const bookId = bookIdByAlias.get(token) ?? Object.entries(canonicalBooks).find(
    ([id, name]) => id === token || name.toLowerCase() === token
  )?.[0];
  return bookId ? { bookId, bookName: canonicalBooks[bookId] ?? bookId } : null;
}

describe("scripture reference scanning", () => {
  it("resolves common abbreviations and spelling variants through built-in aliases", async () => {
    const references = await scanForScriptureReferences(
      "Rom. 6:14; Rome 6:14; MAT 6:6–9; 2Tim 1:7",
      resolveBook
    );

    expect(references.map((reference) => ({
      raw: reference.raw,
      bookId: reference.bookId,
      verseEnd: reference.verseEnd,
      recognized: reference.recognized,
    }))).toEqual([
      { raw: "Rom. 6:14", bookId: "romans", verseEnd: null, recognized: true },
      { raw: "Rome 6:14", bookId: "romans", verseEnd: null, recognized: true },
      { raw: "MAT 6:6–9", bookId: "matthew", verseEnd: 9, recognized: true },
      { raw: "2Tim 1:7", bookId: "2-timothy", verseEnd: null, recognized: true },
    ]);
  });

  it("does not mistake numbered list items for book ordinals", async () => {
    const references = await scanForScriptureReferences("1. Luke 18:1", resolveBook);

    expect(references).toHaveLength(1);
    expect(references[0]).toMatchObject({
      raw: "Luke 18:1",
      bookId: "luke",
      recognized: true,
    });
  });

  it("preserves punctuation after real numbered-book ordinals", async () => {
    const references = await scanForScriptureReferences("1. Tim 2:1", resolveBook);

    expect(references[0]).toMatchObject({
      raw: "1. Tim 2:1",
      bookId: "1-timothy",
      recognized: true,
    });
  });

  it("keeps unknown book abbreviations available for manual review", async () => {
    const references = await scanForScriptureReferences("Xyz 9:3", resolveBook);

    expect(references[0]).toMatchObject({
      raw: "Xyz 9:3",
      recognized: false,
      confidenceStatus: "unrecognised",
    });
  });
});
