import { describe, expect, it } from "vitest";
import {
  MAX_USER_IMAGE_BYTES,
  MAX_USER_IMAGE_DIMENSION,
  buildSyntheticJpegBytes,
  buildSyntheticPngBytes,
  detectImageMimeFromSignature,
  hasCompleteImageContainer,
  readJpegDimensions,
  readPngDimensions,
  validateUserImageBytes,
} from "./user-image";

describe("synthetic test image builders", () => {
  it("builds valid PNG signatures and dimensions", () => {
    const png = buildSyntheticPngBytes(32, 24);
    expect(detectImageMimeFromSignature(png)).toBe("image/png");
    expect(readPngDimensions(png)).toEqual({ width: 32, height: 24 });
    expect(hasCompleteImageContainer("image/png", png)).toBe(true);
  });

  it("builds valid JPEG signatures and dimensions", () => {
    const jpeg = buildSyntheticJpegBytes(40, 30);
    expect(detectImageMimeFromSignature(jpeg)).toBe("image/jpeg");
    expect(readJpegDimensions(jpeg)).toEqual({ width: 40, height: 30 });
    expect(hasCompleteImageContainer("image/jpeg", jpeg)).toBe(true);
  });
});

describe("validateUserImageBytes", () => {
  it("accepts valid JPEG", () => {
    const bytes = buildSyntheticJpegBytes(16, 16);
    const result = validateUserImageBytes({
      fileName: "field-note.jpg",
      declaredMime: "image/jpeg",
      bytes,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.mimeType).toBe("image/jpeg");
      expect(result.value.width).toBe(16);
      expect(result.value.height).toBe(16);
      expect(result.value.byteLength).toBe(bytes.byteLength);
    }
  });

  it("accepts valid PNG", () => {
    const bytes = buildSyntheticPngBytes(20, 10);
    const result = validateUserImageBytes({
      fileName: "obstacle.png",
      declaredMime: "image/png",
      bytes,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.mimeType).toBe("image/png");
    }
  });

  it("rejects unsupported extension/type", () => {
    const bytes = buildSyntheticPngBytes(8, 8);
    const result = validateUserImageBytes({
      fileName: "notes.gif",
      declaredMime: "image/gif",
      bytes,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects signature/MIME mismatch", () => {
    const bytes = buildSyntheticPngBytes(8, 8);
    const result = validateUserImageBytes({
      fileName: "fake.jpg",
      declaredMime: "image/jpeg",
      bytes,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/MIME type does not match/i);
    }
  });

  it("rejects empty file", () => {
    const result = validateUserImageBytes({
      fileName: "empty.jpg",
      declaredMime: "image/jpeg",
      bytes: new Uint8Array(),
    });
    expect(result.ok).toBe(false);
  });

  it("rejects oversized file", () => {
    const bytes = new Uint8Array(MAX_USER_IMAGE_BYTES + 1);
    bytes[0] = 0xff;
    bytes[1] = 0xd8;
    bytes[2] = 0xff;
    const result = validateUserImageBytes({
      fileName: "huge.jpg",
      declaredMime: "image/jpeg",
      bytes,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/MB limit/i);
    }
  });

  it("rejects truncated JPEG missing EOI", () => {
    const full = buildSyntheticJpegBytes(16, 16);
    const truncated = full.subarray(0, Math.max(20, full.byteLength - 4));
    const result = validateUserImageBytes({
      fileName: "truncated.jpg",
      declaredMime: "image/jpeg",
      bytes: truncated,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects truncated PNG missing IEND", () => {
    const full = buildSyntheticPngBytes(16, 16);
    const truncated = full.subarray(0, full.byteLength - 12);
    const result = validateUserImageBytes({
      fileName: "truncated.png",
      declaredMime: "image/png",
      bytes: truncated,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/truncated|end marker/i);
    }
  });

  it("rejects valid header followed by corrupt/insufficient payload", () => {
    // IHDR claims 256x256 but container is tiny (header + stub IEND only).
    const tinyClaimHuge = buildSyntheticPngBytes(256, 256).subarray(0, 70);
    const withIend = new Uint8Array(tinyClaimHuge.byteLength + 12);
    withIend.set(tinyClaimHuge, 0);
    withIend.set(
      Uint8Array.of(
        0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
      ),
      tinyClaimHuge.byteLength,
    );
    expect(detectImageMimeFromSignature(withIend)).toBe("image/png");
    const result = validateUserImageBytes({
      fileName: "header-only.png",
      declaredMime: "image/png",
      bytes: withIend,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/corrupt|inconsistent|truncated/i);
    }
  });

  it("rejects corrupt image without valid headers", () => {
    const result = validateUserImageBytes({
      fileName: "corrupt.jpg",
      declaredMime: "image/jpeg",
      bytes: Uint8Array.of(0xff, 0xd8, 0xff, 0x00, 0x01, 0x02),
    });
    expect(result.ok).toBe(false);
  });

  it("rejects oversized dimensions", () => {
    const tooWide = MAX_USER_IMAGE_DIMENSION + 1;
    const bytes = buildSyntheticPngBytes(tooWide, 1);
    const result = validateUserImageBytes({
      fileName: "wide.png",
      declaredMime: "image/png",
      bytes,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/dimensions exceed/i);
    }
  });

  it("rejects malformed zero dimensions in PNG IHDR", () => {
    const bytes = buildSyntheticPngBytes(8, 8);
    // Overwrite width bytes in IHDR to zero.
    bytes[16] = 0;
    bytes[17] = 0;
    bytes[18] = 0;
    bytes[19] = 0;
    const result = validateUserImageBytes({
      fileName: "zero-width.png",
      declaredMime: "image/png",
      bytes,
    });
    expect(result.ok).toBe(false);
  });
});
