import type { InlineDataPart } from "firebase/ai";
import type { FixtureId } from "./domain/issue";
import {
  SCENARIO_VISUAL_KEYS,
  mimeFromFixtureId,
  scenarioIdFromFixtureId,
  tryScenarioIdFromFixtureId,
  type FixtureMime,
  type ScenarioId,
} from "./domain/scenarios";

/** Validate encoded fixture bytes match the declared MIME (JPEG SOI / PNG signature). */
export function validateEncodedImageBytes(
  mimeType: FixtureMime,
  bytes: Uint8Array,
): boolean {
  if (bytes.byteLength < 8) {
    return false;
  }
  if (mimeType === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8;
  }
  return (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

export function visualKeyForScenario(scenarioId: ScenarioId): string {
  return SCENARIO_VISUAL_KEYS[scenarioId];
}

const FIXTURE_WIDTH = 960;
const FIXTURE_HEIGHT = 540;

/** Photorealistic synthetic demo photos (AI-generated). See public/demo-assets/PROVENANCE.md */
const PHOTO_FIXTURE_ASSETS: Partial<Record<ScenarioId, string>> = {
  "missing-pipe-coupling": "/demo-assets/missing-pipe-coupling.jpg",
  "area-inaccessible": "/demo-assets/area-inaccessible.jpg",
};

const photoBitmapCache = new Map<string, HTMLImageElement>();

function loadDemoPhoto(src: string): Promise<HTMLImageElement> {
  const cached = photoBitmapCache.get(src);
  if (cached?.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      photoBitmapCache.set(src, img);
      resolve(img);
    };
    img.onerror = () =>
      reject(new Error(`Failed to load demo illustration asset: ${src}`));
    img.src = src;
  });
}

function paintCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
): void {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  const dx = (w - dw) / 2;
  const dy = (h - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);
}

function paintSyntheticBanner(
  ctx: CanvasRenderingContext2D,
  subtitle: string,
): void {
  ctx.fillStyle = "#1c1b19";
  ctx.font = "bold 15px sans-serif";
  ctx.fillText("SYNTHETIC DEMO DATA — not a real project photo", 16, 26);
  ctx.font = "13px sans-serif";
  ctx.fillText(subtitle, 16, 48);
}

/**
 * Generic trade-agnostic field observation placeholder (not a demo case).
 */
function drawGenericFieldIssue(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  ctx.fillStyle = "#f4f2ee";
  ctx.fillRect(0, 0, w, h);
  paintSyntheticBanner(ctx, "Generic field issue placeholder");

  // Clipboard / observation board — trade-agnostic
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#2b3338";
  ctx.lineWidth = 2;
  const bx = w / 2 - 110;
  const by = h / 2 - 70;
  ctx.fillRect(bx, by, 220, 160);
  ctx.strokeRect(bx, by, 220, 160);
  ctx.fillStyle = "#c4b8a8";
  ctx.fillRect(bx + 70, by - 14, 80, 18);
  ctx.strokeRect(bx + 70, by - 14, 80, 18);

  ctx.fillStyle = "#1c1b19";
  ctx.font = "bold 14px sans-serif";
  ctx.fillText("FIELD OBSERVATION", bx + 36, by + 40);
  ctx.font = "12px sans-serif";
  ctx.fillText("Trade-agnostic capture", bx + 42, by + 68);
  ctx.fillText("Describe any relevant", bx + 48, by + 92);
  ctx.fillText("field exception or issue", bx + 42, by + 112);

  ctx.fillStyle = "#5a6b75";
  ctx.font = "11px sans-serif";
  ctx.fillText("Not limited to any single trade", bx + 28, by + 140);
}

/**
 * Demo case 1 — Missing Pipe Coupling: two separated pipe ends with a gap.
 */
function drawMissingPipeCoupling(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  ctx.fillStyle = "#e8eef2";
  ctx.fillRect(0, 0, w, h);
  paintSyntheticBanner(ctx, "Case 1: Missing Pipe Coupling");

  const y = h / 2 + 10;
  const pipeH = 36;
  const left = { x: 40, w: 170 };
  const right = { x: w - 210, w: 170 };
  const gapX = left.x + left.w;
  const gapW = right.x - gapX;

  ctx.fillStyle = "#5a6b75";
  ctx.fillRect(left.x, y - pipeH / 2, left.w, pipeH);
  ctx.fillRect(right.x, y - pipeH / 2, right.w, pipeH);

  ctx.strokeStyle = "#2b3338";
  ctx.lineWidth = 2;
  ctx.strokeRect(left.x, y - pipeH / 2, left.w, pipeH);
  ctx.strokeRect(right.x, y - pipeH / 2, right.w, pipeH);

  ctx.strokeStyle = "#b00020";
  ctx.setLineDash([8, 6]);
  ctx.lineWidth = 3;
  ctx.strokeRect(gapX + 4, y - pipeH / 2 - 8, gapW - 8, pipeH + 16);
  ctx.setLineDash([]);

  ctx.fillStyle = "#b00020";
  ctx.font = "bold 14px sans-serif";
  ctx.fillText("GAP / NO COUPLING", gapX + 8, y - pipeH / 2 - 14);

  ctx.fillStyle = "#1c1b19";
  ctx.font = "12px sans-serif";
  ctx.fillText("PIPE A", left.x + 50, y + 5);
  ctx.fillText("PIPE B", right.x + 50, y + 5);
}

/**
 * Demo case 2 — Area Inaccessible: work zone blocked by scaffolding/barriers.
 */
function drawAreaInaccessible(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  ctx.fillStyle = "#f0ebe3";
  ctx.fillRect(0, 0, w, h);
  paintSyntheticBanner(ctx, "Case 2: Area Inaccessible");

  // Floor / corridor
  ctx.fillStyle = "#cfc4b4";
  ctx.fillRect(0, h - 70, w, 70);

  // Target equipment cabinet (behind barrier)
  ctx.fillStyle = "#6d7f8c";
  ctx.fillRect(w - 170, h - 210, 110, 140);
  ctx.strokeStyle = "#2b3338";
  ctx.lineWidth = 2;
  ctx.strokeRect(w - 170, h - 210, 110, 140);
  ctx.fillStyle = "#1c1b19";
  ctx.font = "12px sans-serif";
  ctx.fillText("EQUIPMENT", w - 155, h - 140);

  // Scaffolding frame
  ctx.strokeStyle = "#8a5a12";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(90, h - 70);
  ctx.lineTo(90, h - 250);
  ctx.lineTo(280, h - 250);
  ctx.lineTo(280, h - 70);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(90, h - 160);
  ctx.lineTo(280, h - 160);
  ctx.moveTo(90, h - 210);
  ctx.lineTo(280, h - 210);
  ctx.stroke();

  // Diagonal braces
  ctx.beginPath();
  ctx.moveTo(90, h - 70);
  ctx.lineTo(280, h - 160);
  ctx.moveTo(90, h - 160);
  ctx.lineTo(280, h - 250);
  ctx.stroke();

  // Barrier boards
  ctx.fillStyle = "#d97706";
  ctx.fillRect(70, h - 100, 240, 18);
  ctx.fillRect(70, h - 125, 240, 18);
  ctx.fillStyle = "#1c1b19";
  ctx.font = "bold 13px sans-serif";
  ctx.fillText("ACTIVE WORK — DO NOT ENTER", 88, h - 112);

  ctx.fillStyle = "#b00020";
  ctx.font = "bold 14px sans-serif";
  ctx.fillText("ZONE BLOCKED BY SCAFFOLDING", 70, h - 270);
}

/**
 * Demo case 3 — Damaged Fitting: cracked fitting on a continuous pipe.
 */
function drawDamagedFitting(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  ctx.fillStyle = "#e7eef6";
  ctx.fillRect(0, 0, w, h);
  paintSyntheticBanner(ctx, "Case 3: Damaged Fitting");

  const y = h / 2 + 20;
  const pipeH = 34;

  // Continuous pipe
  ctx.fillStyle = "#4f646f";
  ctx.fillRect(50, y - pipeH / 2, w - 100, pipeH);
  ctx.strokeStyle = "#243036";
  ctx.lineWidth = 2;
  ctx.strokeRect(50, y - pipeH / 2, w - 100, pipeH);

  // Fitting body
  const fx = w / 2 - 42;
  const fy = y - 42;
  ctx.fillStyle = "#7a8790";
  ctx.fillRect(fx, fy, 84, 84);
  ctx.strokeStyle = "#1c1b19";
  ctx.lineWidth = 2;
  ctx.strokeRect(fx, fy, 84, 84);

  // Crack
  ctx.strokeStyle = "#b00020";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(fx + 18, fy + 12);
  ctx.lineTo(fx + 34, fy + 40);
  ctx.lineTo(fx + 28, fy + 58);
  ctx.lineTo(fx + 55, fy + 72);
  ctx.stroke();

  // Crack emphasis marks
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(fx - 10, fy - 10, 104, 104);
  ctx.setLineDash([]);

  ctx.fillStyle = "#b00020";
  ctx.font = "bold 14px sans-serif";
  ctx.fillText("CRACKED FITTING", fx - 8, fy - 18);

  ctx.fillStyle = "#1c1b19";
  ctx.font = "12px sans-serif";
  ctx.fillText("PIPE RUN", 70, y + 5);
}

function drawDemoScenario(
  ctx: CanvasRenderingContext2D,
  scenarioId: ScenarioId,
  w: number,
  h: number,
): void {
  // Visual key is recorded on-canvas so demo scenes stay auditable as distinct.
  const visualKey = visualKeyForScenario(scenarioId);
  switch (scenarioId) {
    case "missing-pipe-coupling":
      drawMissingPipeCoupling(ctx, w, h);
      break;
    case "area-inaccessible":
      drawAreaInaccessible(ctx, w, h);
      break;
    case "damaged-fitting":
      drawDamagedFitting(ctx, w, h);
      break;
    default: {
      const _exhaustive: never = scenarioId;
      throw new Error(`Unsupported demo scenario: ${_exhaustive}`);
    }
  }
  ctx.fillStyle = "#6b6560";
  ctx.font = "10px sans-serif";
  ctx.fillText(`scene:${visualKey}`, 16, h - 12);
}

function drawFixture(
  ctx: CanvasRenderingContext2D,
  fixtureId: FixtureId,
  w: number,
  h: number,
): void {
  if (fixtureId.includes("generic-field")) {
    drawGenericFieldIssue(ctx, w, h);
    ctx.fillStyle = "#6b6560";
    ctx.font = "10px sans-serif";
    ctx.fillText("scene:generic-field-observation", 16, h - 12);
    return;
  }
  const scenarioId = scenarioIdFromFixtureId(fixtureId);
  drawDemoScenario(ctx, scenarioId, w, h);
}

async function canvasToEncoded(
  canvas: HTMLCanvasElement,
  mimeType: FixtureMime,
): Promise<{ dataUrl: string; inline: InlineDataPart; byteLength: number }> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (!result) {
          reject(new Error(`Failed to encode synthetic ${mimeType} fixture.`));
          return;
        }
        resolve(result);
      },
      mimeType,
      mimeType === "image/jpeg" ? 0.9 : undefined,
    );
  });

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("FileReader did not return a data URL."));
        return;
      }
      resolve(reader.result);
    };
    reader.onerror = () => reject(new Error("FileReader failed."));
    reader.readAsDataURL(blob);
  });

  const base64 = dataUrl.split(",")[1];
  if (!base64) {
    throw new Error("Synthetic fixture base64 payload missing.");
  }

  const padding = (base64.match(/=+$/) || [""])[0].length;
  const byteLength = Math.floor((base64.length * 3) / 4) - padding;

  return {
    dataUrl,
    byteLength,
    inline: {
      inlineData: {
        mimeType,
        data: base64,
      },
    },
  };
}

async function encodeCanvas(
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  mimeType: FixtureMime,
): Promise<{ dataUrl: string; inline: InlineDataPart; byteLength: number }> {
  const canvas = document.createElement("canvas");
  canvas.width = FIXTURE_WIDTH;
  canvas.height = FIXTURE_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable; cannot build synthetic fixture.");
  }
  draw(ctx, canvas.width, canvas.height);
  return canvasToEncoded(canvas, mimeType);
}

async function encodePhotoFixture(
  scenarioId: ScenarioId,
  mimeType: FixtureMime,
): Promise<{ dataUrl: string; inline: InlineDataPart; byteLength: number }> {
  const src = PHOTO_FIXTURE_ASSETS[scenarioId];
  if (!src) {
    throw new Error(`No photo asset mapped for scenario ${scenarioId}`);
  }
  const img = await loadDemoPhoto(src);
  const canvas = document.createElement("canvas");
  canvas.width = FIXTURE_WIDTH;
  canvas.height = FIXTURE_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable; cannot build photo fixture.");
  }
  paintCoverImage(ctx, img, canvas.width, canvas.height);
  // No intrusive on-photo overlay — disclosure lives in Sample chips, captions,
  // detail provenance, and Hybrid prompt context (see scenarios.ts).
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = "10px sans-serif";
  ctx.fillText(`scene:${visualKeyForScenario(scenarioId)}`, 16, canvas.height - 14);
  return canvasToEncoded(canvas, mimeType);
}

async function encodeFixture(
  fixtureId: FixtureId,
  mimeType: FixtureMime,
): Promise<{ dataUrl: string; inline: InlineDataPart; byteLength: number }> {
  const scenarioId = tryScenarioIdFromFixtureId(fixtureId);
  if (scenarioId && PHOTO_FIXTURE_ASSETS[scenarioId]) {
    return encodePhotoFixture(scenarioId, mimeType);
  }
  return encodeCanvas(
    (ctx, w, h) => drawFixture(ctx, fixtureId, w, h),
    mimeType,
  );
}

const partCache = new Map<FixtureId, InlineDataPart>();
const previewCache = new Map<FixtureId, string>();

export async function getFixtureInlinePart(
  fixtureId: FixtureId,
): Promise<InlineDataPart> {
  const cached = partCache.get(fixtureId);
  if (cached) {
    return cached;
  }
  const mime = mimeFromFixtureId(fixtureId);
  const encoded = await encodeFixture(fixtureId, mime);
  partCache.set(fixtureId, encoded.inline);
  previewCache.set(fixtureId, encoded.dataUrl);
  return encoded.inline;
}

export async function getFixturePreviewDataUrl(
  fixtureId: FixtureId,
): Promise<string> {
  const cached = previewCache.get(fixtureId);
  if (cached) {
    return cached;
  }
  await getFixtureInlinePart(fixtureId);
  const dataUrl = previewCache.get(fixtureId);
  if (!dataUrl) {
    throw new Error(`Preview missing for fixture ${fixtureId}`);
  }
  return dataUrl;
}

/** True when preview/payload share the same cached encoding for a fixture. */
export function fixturePreviewMatchesInlineCache(fixtureId: FixtureId): boolean {
  const preview = previewCache.get(fixtureId);
  const inline = partCache.get(fixtureId);
  if (!preview || !inline?.inlineData?.data) {
    return false;
  }
  const base64 = preview.split(",")[1];
  return Boolean(base64 && base64 === inline.inlineData.data);
}

export async function getFixtureImageMeta(fixtureId: FixtureId): Promise<{
  fixtureId: FixtureId;
  mimeType: FixtureMime;
  scenarioId: ScenarioId | null;
  byteLength: number;
  hasJpegSoi: boolean;
  hasPngSignature: boolean;
  validSignature: boolean;
  photoBacked: boolean;
}> {
  const mime = mimeFromFixtureId(fixtureId);
  const scenarioId = tryScenarioIdFromFixtureId(fixtureId);
  const encoded = await encodeFixture(fixtureId, mime);
  const raw = atob(encoded.inline.inlineData.data);
  const bytes = Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
  const valid = validateEncodedImageBytes(mime, bytes);
  return {
    fixtureId,
    mimeType: mime,
    scenarioId,
    byteLength: bytes.byteLength,
    hasJpegSoi: mime === "image/jpeg" && valid,
    hasPngSignature: mime === "image/png" && valid,
    validSignature: valid,
    photoBacked: Boolean(scenarioId && PHOTO_FIXTURE_ASSETS[scenarioId]),
  };
}

/** GATE 2 diagnostics — missing-coupling JPEG. */
export async function getSyntheticJpegPart(): Promise<InlineDataPart> {
  return getFixtureInlinePart("synthetic-jpeg-missing-coupling");
}

/** GATE 2 diagnostics — missing-coupling PNG. */
export async function getSyntheticPngPart(): Promise<InlineDataPart> {
  return getFixtureInlinePart("synthetic-png-missing-coupling");
}
