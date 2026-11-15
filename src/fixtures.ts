import type { InlineDataPart } from "firebase/ai";

export type FixtureMime = "image/jpeg" | "image/png";

/**
 * Deterministic synthetic diagram: two pipe segments with a visible gap
 * (missing coupling). Drawn in-browser; not a real jobsite photograph.
 */
function drawMissingCouplingDiagram(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = "#e8eef2";
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "#1c1b19";
  ctx.font = "16px sans-serif";
  ctx.fillText("SYNTHETIC FIXTURE — not a real project photo", 16, 28);
  ctx.font = "14px sans-serif";
  ctx.fillText("Two pipe segments with MISSING coupling", 16, 50);

  const y = h / 2;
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

  // Emphasize the missing coupling gap.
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

async function canvasToInlineData(
  mimeType: FixtureMime,
): Promise<InlineDataPart> {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable; cannot build synthetic fixture.");
  }
  drawMissingCouplingDiagram(ctx, canvas.width, canvas.height);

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
      mimeType === "image/jpeg" ? 0.92 : undefined,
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

  return {
    inlineData: {
      mimeType,
      data: base64,
    },
  };
}

let jpegPart: InlineDataPart | null = null;
let pngPart: InlineDataPart | null = null;

export async function getSyntheticJpegPart(): Promise<InlineDataPart> {
  if (!jpegPart) {
    jpegPart = await canvasToInlineData("image/jpeg");
  }
  return jpegPart;
}

export async function getSyntheticPngPart(): Promise<InlineDataPart> {
  if (!pngPart) {
    pngPart = await canvasToInlineData("image/png");
  }
  return pngPart;
}
