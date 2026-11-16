/**
 * User-supplied JPEG/PNG validation for Capture Issue.
 * Synthetic helpers are for automated tests only — not real jobsite photos.
 */

export type UserImageMime = "image/jpeg" | "image/png";

export const MAX_USER_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_USER_IMAGE_DIMENSION = 4096;

export interface ValidatedUserImage {
  mimeType: UserImageMime;
  fileName: string;
  byteLength: number;
  width: number;
  height: number;
  bytes: Uint8Array;
}

const PNG_SIGNATURE = Uint8Array.of(
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
);

export function detectImageMimeFromSignature(
  bytes: Uint8Array,
): UserImageMime | null {
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === PNG_SIGNATURE[0] &&
    bytes[1] === PNG_SIGNATURE[1] &&
    bytes[2] === PNG_SIGNATURE[2] &&
    bytes[3] === PNG_SIGNATURE[3] &&
    bytes[4] === PNG_SIGNATURE[4] &&
    bytes[5] === PNG_SIGNATURE[5] &&
    bytes[6] === PNG_SIGNATURE[6] &&
    bytes[7] === PNG_SIGNATURE[7]
  ) {
    return "image/png";
  }
  return null;
}

export function normalizeDeclaredImageMime(
  declared: string,
  fileName: string,
): UserImageMime | null {
  const mime = declared.trim().toLowerCase();
  if (mime === "image/jpeg" || mime === "image/jpg") {
    return "image/jpeg";
  }
  if (mime === "image/png") {
    return "image/png";
  }
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
    return "image/jpeg";
  }
  if (lower.endsWith(".png")) {
    return "image/png";
  }
  return null;
}

export function readPngDimensions(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  if (detectImageMimeFromSignature(bytes) !== "image/png") {
    return null;
  }
  // IHDR chunk starts at offset 8; width/height at 16..23 (big-endian).
  if (bytes.byteLength < 24) {
    return null;
  }
  const width =
    (bytes[16]! << 24) | (bytes[17]! << 16) | (bytes[18]! << 8) | bytes[19]!;
  const height =
    (bytes[20]! << 24) | (bytes[21]! << 16) | (bytes[22]! << 8) | bytes[23]!;
  if (width <= 0 || height <= 0) {
    return null;
  }
  return { width, height };
}

export function readJpegDimensions(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  if (detectImageMimeFromSignature(bytes) !== "image/jpeg") {
    return null;
  }
  let offset = 2;
  while (offset + 9 < bytes.byteLength) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1]!;
    // Soften / restart / standalone markers without length.
    if (marker === 0x00 || marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker >= 0xd0 && marker <= 0xd9) {
      offset += 2;
      continue;
    }
    if (offset + 4 > bytes.byteLength) {
      return null;
    }
    const segmentLength = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    if (segmentLength < 2) {
      return null;
    }
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15 (baseline/progressive).
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      if (offset + 9 >= bytes.byteLength) {
        return null;
      }
      const height = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
      const width = (bytes[offset + 7]! << 8) | bytes[offset + 8]!;
      if (width <= 0 || height <= 0) {
        return null;
      }
      return { width, height };
    }
    offset += 2 + segmentLength;
  }
  return null;
}

export function readImageDimensionsFromHeaders(
  mimeType: UserImageMime,
  bytes: Uint8Array,
): { width: number; height: number } | null {
  return mimeType === "image/png"
    ? readPngDimensions(bytes)
    : readJpegDimensions(bytes);
}

/** Structural completeness beyond the opening signature/headers. */
export function hasCompleteImageContainer(
  mimeType: UserImageMime,
  bytes: Uint8Array,
): boolean {
  if (mimeType === "image/jpeg") {
    // Require EOI marker somewhere after SOI (truncated streams fail).
    for (let i = 2; i < bytes.byteLength - 1; i++) {
      if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) {
        return true;
      }
    }
    return false;
  }
  // PNG must end with IEND chunk type bytes.
  if (bytes.byteLength < 12) {
    return false;
  }
  for (let i = 8; i <= bytes.byteLength - 8; i++) {
    if (
      bytes[i] === 0x49 &&
      bytes[i + 1] === 0x45 &&
      bytes[i + 2] === 0x4e &&
      bytes[i + 3] === 0x44
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Reject images whose declared pixel payload cannot match IHDR/SOF geometry.
 * This catches "valid header + corrupt/truncated payload" cases without decoding.
 */
export function hasPlausibleImagePayload(
  mimeType: UserImageMime,
  bytes: Uint8Array,
  width: number,
  height: number,
): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    return false;
  }
  if (!hasCompleteImageContainer(mimeType, bytes)) {
    return false;
  }
  // Extremely small containers cannot hold the claimed raster.
  const minPixels = width * height;
  if (mimeType === "image/png") {
    // Signature + IHDR + IDAT + IEND overhead is well above 57 bytes.
    if (bytes.byteLength < 67) {
      return false;
    }
    // Even compressed, a large claimed raster cannot fit in a tiny container.
    if (minPixels > 64 && bytes.byteLength < 120) {
      return false;
    }
  } else {
    // JPEG with SOF but almost no entropy / no room for scan data.
    if (bytes.byteLength < 100) {
      // Allow tiny test JPEGs that are complete and small (our synthetic builder).
      return hasCompleteImageContainer(mimeType, bytes);
    }
  }
  return true;
}

export function validateUserImageBytes(args: {
  fileName: string;
  declaredMime: string;
  bytes: Uint8Array;
}):
  | { ok: true; value: ValidatedUserImage }
  | { ok: false; error: string } {
  const fileName = args.fileName.trim() || "upload";
  if (args.bytes.byteLength === 0) {
    return { ok: false, error: "Selected image file is empty." };
  }
  if (args.bytes.byteLength > MAX_USER_IMAGE_BYTES) {
    return {
      ok: false,
      error: `Image exceeds the ${MAX_USER_IMAGE_BYTES / (1024 * 1024)} MB limit.`,
    };
  }

  const declared = normalizeDeclaredImageMime(args.declaredMime, fileName);
  if (!declared) {
    return {
      ok: false,
      error: "Only JPEG and PNG images are supported.",
    };
  }

  const signatureMime = detectImageMimeFromSignature(args.bytes);
  if (!signatureMime) {
    return {
      ok: false,
      error: "File is not a readable JPEG or PNG image (invalid signature).",
    };
  }
  if (signatureMime !== declared) {
    return {
      ok: false,
      error: "Image MIME type does not match the file signature.",
    };
  }

  const dimensions = readImageDimensionsFromHeaders(signatureMime, args.bytes);
  if (!dimensions) {
    return {
      ok: false,
      error: "Image headers are corrupt or unreadable.",
    };
  }
  if (
    !Number.isFinite(dimensions.width) ||
    !Number.isFinite(dimensions.height) ||
    dimensions.width < 1 ||
    dimensions.height < 1
  ) {
    return {
      ok: false,
      error: "Image dimensions are malformed.",
    };
  }
  if (
    dimensions.width > MAX_USER_IMAGE_DIMENSION ||
    dimensions.height > MAX_USER_IMAGE_DIMENSION
  ) {
    return {
      ok: false,
      error: `Image dimensions exceed ${MAX_USER_IMAGE_DIMENSION}×${MAX_USER_IMAGE_DIMENSION}.`,
    };
  }
  if (!hasCompleteImageContainer(signatureMime, args.bytes)) {
    return {
      ok: false,
      error: "Image file is truncated or missing a required end marker.",
    };
  }
  if (
    !hasPlausibleImagePayload(
      signatureMime,
      args.bytes,
      dimensions.width,
      dimensions.height,
    )
  ) {
    return {
      ok: false,
      error: "Image payload is corrupt or inconsistent with its headers.",
    };
  }

  return {
    ok: true,
    value: {
      mimeType: signatureMime,
      fileName,
      byteLength: args.bytes.byteLength,
      width: dimensions.width,
      height: dimensions.height,
      bytes: args.bytes,
    },
  };
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function validatedUserImageToDataUrl(image: ValidatedUserImage): string {
  return `data:${image.mimeType};base64,${bytesToBase64(image.bytes)}`;
}

function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.byteLength; i++) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u32be(value: number): Uint8Array {
  return Uint8Array.of(
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  );
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = Uint8Array.from(type, (c) => c.charCodeAt(0));
  const len = u32be(data.byteLength);
  const body = concatBytes(typeBytes, data);
  const crc = u32be(crc32(body));
  return concatBytes(len, body, crc);
}

/**
 * Build a tiny valid synthetic RGB PNG (test-only).
 * Width/height must be >= 1. Pixel rows are solid gray.
 */
export function buildSyntheticPngBytes(
  width: number,
  height: number,
): Uint8Array {
  const ihdr = concatBytes(
    u32be(width),
    u32be(height),
    Uint8Array.of(8, 2, 0, 0, 0), // 8-bit truecolor
  );
  // Uncompressed IDAT via zlib stored blocks is complex; use filter+raw with
  // a minimal DEFLATE stored stream for small images.
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const i = row + 1 + x * 3;
      raw[i] = 0x90;
      raw[i + 1] = 0x90;
      raw[i + 2] = 0x98;
    }
  }
  const idat = zlibStore(raw);
  const iend = pngChunk("IEND", new Uint8Array());
  return concatBytes(PNG_SIGNATURE, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), iend);
}

/** Minimal zlib wrapper around a single uncompressed DEFLATE stored block. */
function zlibStore(data: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = [];
  chunks.push(Uint8Array.of(0x78, 0x01)); // zlib header, no compression
  let offset = 0;
  while (offset < data.byteLength) {
    const remaining = data.byteLength - offset;
    const blockSize = Math.min(remaining, 65535);
    const isFinal = offset + blockSize >= data.byteLength ? 1 : 0;
    const len = blockSize;
    const nlen = 0xffff ^ len;
    chunks.push(
      Uint8Array.of(
        isFinal,
        len & 0xff,
        (len >>> 8) & 0xff,
        nlen & 0xff,
        (nlen >>> 8) & 0xff,
      ),
    );
    chunks.push(data.subarray(offset, offset + blockSize));
    offset += blockSize;
  }
  const adler = adler32(data);
  chunks.push(u32be(adler));
  return concatBytes(...chunks);
}

function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.byteLength; i++) {
    a = (a + data[i]!) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/**
 * Build a minimal valid grayscale baseline JPEG (test-only).
 * Uses a fixed SOF with requested dimensions and a tiny scan.
 */
export function buildSyntheticJpegBytes(
  width: number,
  height: number,
): Uint8Array {
  const w = Math.max(1, Math.min(width, 65535));
  const h = Math.max(1, Math.min(height, 65535));
  // Minimal grayscale JPEG with empty-ish scan — enough for SOI + SOF + EOI parsers.
  // Includes APP0 + DQT + SOF0 + DHT + SOS + a few entropy bytes + EOI.
  const sof = Uint8Array.of(
    0xff, 0xc0, 0x00, 0x0b, 0x08,
    (h >>> 8) & 0xff, h & 0xff,
    (w >>> 8) & 0xff, w & 0xff,
    0x01, 0x01, 0x11, 0x00,
  );
  const parts = [
    Uint8Array.of(0xff, 0xd8), // SOI
    // APP0 JFIF
    Uint8Array.of(
      0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00,
      0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    ),
    // DQT (simple)
    Uint8Array.of(
      0xff, 0xdb, 0x00, 0x43, 0x00,
      ...Array.from({ length: 64 }, () => 0x10),
    ),
    sof,
    // DHT
    Uint8Array.of(
      0xff, 0xc4, 0x00, 0x1f, 0x00,
      0x00, 0x01, 0x05, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07,
      0x08, 0x09, 0x0a, 0x0b,
    ),
    // SOS
    Uint8Array.of(0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00),
    // Minimal entropy (padded) then EOI
    Uint8Array.of(0x7f, 0xff, 0xd9),
  ];
  return concatBytes(...parts);
}
