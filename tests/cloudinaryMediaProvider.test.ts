import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  configure: vi.fn(),
  uploadStream: vi.fn(),
  destroy: vi.fn(),
}));

vi.mock("cloudinary", () => ({
  v2: {
    config: mocks.configure,
    uploader: {
      upload_stream: mocks.uploadStream,
      destroy: mocks.destroy,
    },
  },
}));

vi.mock("../src/config/env.config.js", () => ({
  env: {
    CLOUDINARY_CLOUD_NAME: "mock-cloud",
    CLOUDINARY_API_KEY: "mock-key",
    CLOUDINARY_API_SECRET: "mock-secret",
  },
}));

import { cloudinaryMediaProvider } from "../src/modules/media/providers/cloudinaryMediaProvider.js";

describe("Cloudinary media provider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uploads PDFs as raw assets with folder and provenance metadata", async () => {
    let uploadOptions: Record<string, unknown> | undefined;
    let completeUpload: ((error: Error | null, result: Record<string, unknown> | null) => void) | undefined;
    const streamEnd = vi.fn();
    mocks.uploadStream.mockImplementation((options, callback) => {
      uploadOptions = options;
      completeUpload = callback;
      return { end: streamEnd };
    });

    const upload = cloudinaryMediaProvider.upload({
      buffer: Buffer.from("%PDF-test"),
      filename: "outline.pdf",
      resourceType: "raw",
      folder: "isolated-test/bible-studies",
      checksumSha256: "a".repeat(64),
    });

    expect(uploadOptions).toMatchObject({
      folder: "isolated-test/bible-studies",
      resource_type: "raw",
      context: { original_filename: "outline.pdf", sha256: "a".repeat(64) },
    });
    expect(streamEnd).toHaveBeenCalledWith(Buffer.from("%PDF-test"));

    completeUpload?.(null, {
      public_id: "isolated-test/outline",
      secure_url: "https://example.invalid/outline.pdf",
      resource_type: "raw",
      format: "pdf",
      bytes: 9,
    });
    await expect(upload).resolves.toMatchObject({
      provider: "cloudinary",
      publicId: "isolated-test/outline",
      resourceType: "raw",
      format: "pdf",
      bytes: 9,
    });
  });

  it("surfaces provider upload failures as a controlled media error", async () => {
    mocks.uploadStream.mockImplementation((_options, callback) => {
      queueMicrotask(() => callback(new Error("mock provider failure"), null));
      return { end: vi.fn() };
    });

    await expect(cloudinaryMediaProvider.upload({
      buffer: Buffer.from("%PDF-test"),
      filename: "outline.pdf",
      resourceType: "raw",
    })).rejects.toMatchObject({
      code: "MEDIA_UPLOAD_FAILED",
      statusCode: 500,
    });
  });
});
