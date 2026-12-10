import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PDFParse } from "pdf-parse";
import type { HolyEucharistContent } from "../src/types/holyEucharist.js";
import { extractHolyEucharistContent } from "../src/modules/holy-eucharist/holyEucharist.extractor.js";
import { createMemberHolyEucharistContent } from "../src/modules/holy-eucharist/holyEucharist.content.js";
import {
  collectHolyEucharistReviewIssues,
  holyEucharistContentSchema,
  inferHolyEucharistSeason,
  isHolyEucharistAvailable,
} from "../src/modules/holy-eucharist/holyEucharist.validation.js";

const uuid = (tail: string) => `00000000-0000-4000-8000-${tail.padStart(12, "0")}`;

function reviewedAlternativeContent(): HolyEucharistContent {
  const textNode = (id: string, order: number) => ({
    id,
    type: "text" as const,
    order,
    text: "Reviewed content",
    sourcePageRange: { startPage: 2, endPage: 2 },
    seasonTags: [],
    needsReview: false,
    reviewNotes: [],
  });
  return {
    schemaVersion: 1,
    sections: [{
      id: uuid("1"),
      title: "Main Order",
      kind: "main_order",
      order: 0,
      sourcePageRange: { startPage: 2, endPage: 2 },
      seasonTags: [],
      nodes: [{
        id: uuid("2"),
        type: "alternative_group",
        label: "Reviewed response",
        order: 0,
        sourcePageRange: { startPage: 2, endPage: 2 },
        seasonTags: [],
        needsReview: false,
        reviewNotes: [],
        branches: [
          { id: uuid("3"), label: "Primary", order: 0, enabled: true, primary: true, nodes: [textNode(uuid("4"), 0)] },
          { id: uuid("5"), label: "Preserved disabled alternative", order: 1, enabled: false, primary: false, nodes: [textNode(uuid("6"), 0)] },
          { id: uuid("7"), label: "Additional enabled alternative", order: 2, enabled: true, primary: false, nodes: [textNode(uuid("8"), 0)] },
        ],
      }],
    }],
  };
}

describe("Holy Eucharist ingestion and content model", () => {
  it("extracts the complete source PDF in page order and flags unresolved alternatives", async () => {
    const pdf = await readFile(join(process.cwd(), "scripts", "anglican-holy-communion.pdf"));
    const result = await extractHolyEucharistContent(pdf);
    const parser = new PDFParse({ data: pdf });
    const parsedPdf = await parser.getText();
    await parser.destroy();

    expect(result.pageCount).toBe(29);
    expect(result.content.sections.map((section) => section.title)).toEqual([
      "THE PREPARATION",
      "THE MINISTRY OF THE WORD",
      "THE INTERCESSION",
      "THE MINISTRY OF THE SACRAMENT",
    ]);
    const nodes = result.content.sections.flatMap((section) => section.nodes);
    expect(nodes.some((node) => node.type === "speaker_line" && node.speaker === "President")).toBe(true);
    expect(nodes.some((node) => node.type === "speaker_line" && node.speaker === "All")).toBe(true);
    expect(nodes.some((node) => node.type === "alternative_marker" && node.needsReview)).toBe(true);
    expect(nodes.some((node) => node.reviewNotes.some((note) => /Collect for the Day/i.test(note)))).toBe(true);
    expect(nodes.some((node) => node.reviewNotes.some((note) => /Proper Preface/i.test(note)))).toBe(true);
    expect(result.warnings.some((warning) => /no wording was invented/i.test(warning))).toBe(true);

    const sourceLines: string[] = [];
    let inService = false;
    for (const [pageIndex, page] of parsedPdf.pages.entries()) {
      if (pageIndex === 0) continue;
      for (const line of (page.text ?? "").split(/\r?\n/)) {
        if (!inService && line.trim() === "THE PREPARATION") inService = true;
        if (inService && line.trim()) sourceLines.push(line.trim());
      }
    }
    const extractedLines = result.content.sections.flatMap((section) => [
      section.title,
      ...section.nodes.map((node) => node.text),
    ]).map((line) => line.trim());
    expect(extractedLines).toEqual(sourceLines);
  });

  it("validates the recursive alternative contract and preserves disabled branches", () => {
    const content = reviewedAlternativeContent();
    expect(holyEucharistContentSchema.safeParse(content).success).toBe(true);
    expect(collectHolyEucharistReviewIssues(content)).toEqual([]);
    const group = content.sections[0].nodes[0];
    expect(group.type).toBe("alternative_group");
    if (group.type === "alternative_group") {
      expect(group.branches[1]).toMatchObject({ enabled: false, primary: false });
    }
    const memberContent = createMemberHolyEucharistContent(content);
    const memberGroup = memberContent.sections[0].nodes[0];
    expect(memberGroup.type).toBe("alternative_group");
    if (memberGroup.type === "alternative_group") {
      expect(memberGroup.branches.map((branch) => branch.label)).toEqual(["Primary", "Additional enabled alternative"]);
    }

    const unresolved = structuredClone(content);
    const unresolvedGroup = unresolved.sections[0].nodes[0];
    if (unresolvedGroup.type === "alternative_group") unresolvedGroup.branches[0].primary = false;
    expect(collectHolyEucharistReviewIssues(unresolved).some((issue) => /exactly one enabled primary/.test(issue))).toBe(true);
  });

  it("keeps activation valid only before expiry and when not disabled", () => {
    const enabledAt = new Date("2026-01-01T00:00:00.000Z");
    const expiresAt = new Date(enabledAt.getTime() + 48 * 60 * 60 * 1000);
    expect(isHolyEucharistAvailable({ enabledAt, expiresAt, disabledAt: null }, new Date(expiresAt.getTime() - 1))).toBe(true);
    expect(isHolyEucharistAvailable({ enabledAt, expiresAt, disabledAt: null }, expiresAt)).toBe(false);
    expect(isHolyEucharistAvailable({ enabledAt, expiresAt, disabledAt: new Date(expiresAt.getTime() - 1000) }, new Date(expiresAt.getTime() - 1))).toBe(false);
  });

  it("maps seasonal labels without rewriting their source text", () => {
    expect(inferHolyEucharistSeason("Or Advent/Lent")).toEqual(["advent", "lent"]);
    expect(inferHolyEucharistSeason("Or Christmas")).toEqual(["christmas"]);
    expect(inferHolyEucharistSeason("Or Easter Day to Pentecost")).toEqual(["easter", "pentecost"]);
  });
});
