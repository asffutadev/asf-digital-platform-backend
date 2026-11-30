import { describe, expect, it } from "vitest";
import { parseBibleFile } from "../src/db/seeds/bibleParsers.js";
import { removeNivOmittedVersePlaceholders } from "../src/db/seeds/bibleSeedData.js";

describe("NIV omitted verse placeholders", () => {
  it("removes known omitted verses while retaining valid verse records", () => {
    const data = [
      {
        book: "Matthew",
        chapters: [
          {
            chapter: 17,
            verses: [
              { verse: 20, text: "non-empty text" },
              { verse: 21, text: "" },
              { verse: 22, text: "non-empty text" },
            ],
          },
        ],
      },
    ];

    expect(removeNivOmittedVersePlaceholders(data, "NIV")).toBe(1);
    expect(parseBibleFile(data).map(({ verse }) => verse)).toEqual([20, 22]);
  });

  it("rejects unexpected empty NIV records instead of dropping them", () => {
    const data = [
      {
        book: "Matthew",
        chapters: [{ chapter: 17, verses: [{ verse: 20, text: "" }] }],
      },
    ];

    expect(() => removeNivOmittedVersePlaceholders(data, "NIV")).toThrow(
      "Unexpected blank NIV verse placeholder at Matthew 17:20",
    );
  });

  it("leaves blank records in other translations for the parser to reject", () => {
    const data = [
      {
        book: "Matthew",
        chapters: [{ chapter: 17, verses: [{ verse: 21, text: "" }] }],
      },
    ];

    expect(removeNivOmittedVersePlaceholders(data, "ASV")).toBe(0);
    expect(() => parseBibleFile(data)).toThrow("Malformed verse text");
  });
});
