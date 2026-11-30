const NIV_OMITTED_VERSE_REFERENCES = new Set([
  "Matthew 17:21",
  "Matthew 18:11",
  "Matthew 23:14",
  "Mark 7:16",
  "Mark 9:44",
  "Mark 9:46",
  "Mark 11:26",
  "Mark 15:28",
  "Luke 17:36",
  "Luke 23:17",
  "John 5:4",
  "Acts 8:37",
  "Acts 15:34",
  "Acts 24:7",
  "Acts 28:29",
  "Romans 16:24",
]);

type JsonRecord = Record<string, unknown>;

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function removeNivOmittedVersePlaceholders(data: unknown, translationId: string): number {
  if (translationId !== "NIV" || !Array.isArray(data)) return 0;

  let removed = 0;

  for (const book of data) {
    if (!isJsonRecord(book) || !Array.isArray(book.chapters)) continue;

    for (const chapter of book.chapters) {
      if (!isJsonRecord(chapter) || !Array.isArray(chapter.verses)) continue;

      chapter.verses = chapter.verses.filter((verse) => {
        if (!isJsonRecord(verse) || typeof verse.text !== "string" || verse.text.trim() !== "") {
          return true;
        }

        const reference = `${book.book} ${chapter.chapter}:${verse.verse}`;
        if (!NIV_OMITTED_VERSE_REFERENCES.has(reference)) {
          throw new Error(`Unexpected blank NIV verse placeholder at ${reference}`);
        }

        removed += 1;
        return false;
      });
    }
  }

  return removed;
}
