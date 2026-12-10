import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  delete: vi.fn(),
  createVersion: vi.fn(),
  extract: vi.fn(),
}));

vi.mock("../src/modules/media/providers/index.js", () => ({
  mediaProvider: { upload: mocks.upload, delete: mocks.delete },
}));

vi.mock("../src/modules/holy-eucharist/holyEucharist.repository.js", () => ({
  createVersion: mocks.createVersion,
}));

vi.mock("../src/modules/holy-eucharist/holyEucharist.extractor.js", () => ({
  extractHolyEucharistContent: mocks.extract,
}));

import { importPdf } from "../src/modules/holy-eucharist/holyEucharist.service.js";

const version = {
  id: "00000000-0000-4000-8000-000000000001",
  documentId: "00000000-0000-4000-8000-000000000002",
  version: 1,
  status: "draft",
  content: { schemaVersion: 1 as const, sections: [] },
  extractionWarnings: [],
  originalPdfAssetId: "00000000-0000-4000-8000-000000000003",
  sha256: "",
  pageCount: 29,
  createdBy: "00000000-0000-4000-8000-000000000004",
  approvedBy: null,
  approvedAt: null,
  publishedAt: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

const document = {
  id: version.documentId,
  slug: "anglican-holy-communion",
  title: "The Order for Holy Communion or the Eucharist",
};

const asset = {
  id: version.originalPdfAssetId,
  provider: "cloudinary",
  publicId: "asf/holy-eucharist/source",
  secureUrl: "https://media.example/source.pdf",
  resourceType: "raw",
  format: "pdf",
  originalFilename: "anglican-holy-communion.pdf",
  mimeType: "application/pdf",
  bytes: 10,
};

describe("Holy Eucharist PDF archive integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.extract.mockResolvedValue({
      content: { schemaVersion: 1, sections: [] },
      pageCount: 29,
      warnings: ["Needs review"],
    });
    mocks.upload.mockResolvedValue({
      provider: "cloudinary",
      publicId: asset.publicId,
      secureUrl: asset.secureUrl,
      resourceType: "raw",
      format: "pdf",
      bytes: 10,
      width: null,
      height: null,
    });
    mocks.createVersion.mockImplementation(async (input) => ({
      version: { ...version, sha256: input.media.sha256, extractionWarnings: input.extractionWarnings },
      document,
      asset,
    }));
    mocks.delete.mockResolvedValue(undefined);
  });

  it("archives the untouched PDF as raw media with checksum and filename metadata", async () => {
    const buffer = Buffer.from("%PDF-test-source");
    const result = await importPdf({
      buffer,
      originalname: "anglican-holy-communion.pdf",
      mimetype: "application/pdf",
      size: buffer.length,
    }, version.createdBy);
    const expectedChecksum = createHash("sha256").update(buffer).digest("hex");

    expect(mocks.upload).toHaveBeenCalledWith({
      buffer,
      filename: "anglican-holy-communion.pdf",
      resourceType: "raw",
      folder: "asf/holy-eucharist",
      checksumSha256: expectedChecksum,
    });
    expect(mocks.createVersion).toHaveBeenCalledWith(expect.objectContaining({
      media: expect.objectContaining({
        originalFilename: "anglican-holy-communion.pdf",
        mimeType: "application/pdf",
        sha256: expectedChecksum,
        resourceType: "raw",
      }),
      pageCount: 29,
    }));
    expect(result.version.status).toBe("draft");
    expect(result.version.originalPdf.url).toBe(asset.secureUrl);
  });

  it("removes the remote upload if database persistence fails", async () => {
    mocks.createVersion.mockRejectedValue(new Error("database write failed"));
    const buffer = Buffer.from("%PDF-test-source");

    await expect(importPdf({
      buffer,
      originalname: "anglican-holy-communion.pdf",
      mimetype: "application/pdf",
      size: buffer.length,
    }, version.createdBy)).rejects.toThrow("database write failed");
    expect(mocks.delete).toHaveBeenCalledWith(asset.publicId, "raw");
  });
});
