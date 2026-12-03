/**
 * Diff-based layer compositing utilities.
 *
 * computeDiff: compares two images pixel-by-pixel and returns a transparent PNG
 * containing only the changed pixels (with a small feather at boundaries).
 *
 * compositeStack: draws an ordered stack of layers (base + diffs) onto a canvas,
 * respecting each layer's visibility and opacity, returning a data URL.
 */

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url.slice(0, 80)}`));
    img.src = url.startsWith("http") || url.startsWith("data:")
      ? url
      : `${window.location.origin}${url}`;
  });
}

/**
 * Compare two images and return a data URL containing only changed pixels.
 * Unchanged pixels become fully transparent.
 * A small 1px dilate is applied at diff boundaries to avoid hard seams.
 */
export async function computeDiff(
  beforeUrl: string,
  afterUrl: string,
  threshold = 10
): Promise<string> {
  const [beforeImg, afterImg] = await Promise.all([
    loadImage(beforeUrl),
    loadImage(afterUrl),
  ]);

  const w = afterImg.naturalWidth;
  const h = afterImg.naturalHeight;

  // Draw before image (scale to match after dimensions)
  const bCanvas = document.createElement("canvas");
  bCanvas.width = w;
  bCanvas.height = h;
  const bCtx = bCanvas.getContext("2d")!;
  bCtx.drawImage(beforeImg, 0, 0, w, h);
  const bData = bCtx.getImageData(0, 0, w, h);

  // Draw after image
  const aCanvas = document.createElement("canvas");
  aCanvas.width = w;
  aCanvas.height = h;
  const aCtx = aCanvas.getContext("2d")!;
  aCtx.drawImage(afterImg, 0, 0, w, h);
  const aData = aCtx.getImageData(0, 0, w, h);

  // Build a boolean mask of changed pixels
  const changed = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    const dr = Math.abs(aData.data[idx] - bData.data[idx]);
    const dg = Math.abs(aData.data[idx + 1] - bData.data[idx + 1]);
    const db = Math.abs(aData.data[idx + 2] - bData.data[idx + 2]);
    if (dr > threshold || dg > threshold || db > threshold) {
      changed[i] = 1;
    }
  }

  // Dilate the mask by 1px to feather boundaries
  const dilated = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (changed[idx]) {
        dilated[idx] = 1;
        continue;
      }
      // Check 4-connected neighbors
      if (
        (x > 0 && changed[idx - 1]) ||
        (x < w - 1 && changed[idx + 1]) ||
        (y > 0 && changed[idx - w]) ||
        (y < h - 1 && changed[idx + w])
      ) {
        dilated[idx] = 1;
      }
    }
  }

  // Build diff image: keep after pixels where dilated, transparent elsewhere
  const diffData = aCtx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    if (dilated[i]) {
      diffData.data[idx] = aData.data[idx];
      diffData.data[idx + 1] = aData.data[idx + 1];
      diffData.data[idx + 2] = aData.data[idx + 2];
      diffData.data[idx + 3] = aData.data[idx + 3];
    }
    // else all zeros (transparent) — default
  }

  const outCanvas = document.createElement("canvas");
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext("2d")!;
  outCtx.putImageData(diffData, 0, 0);
  return outCanvas.toDataURL("image/png");
}

/**
 * Compare two images and return a binary alpha mask suitable for the OpenAI Edits API.
 * Changed pixels → white RGB + full alpha (255). Unchanged → white RGB + zero alpha (transparent).
 * A configurable dilate radius is applied at boundaries for smooth blending.
 */
export async function computeChangeMask(
  beforeUrl: string,
  afterUrl: string,
  threshold = 10,
  dilateRadius = 8
): Promise<string> {
  const [beforeImg, afterImg] = await Promise.all([
    loadImage(beforeUrl),
    loadImage(afterUrl),
  ]);

  const w = afterImg.naturalWidth;
  const h = afterImg.naturalHeight;

  const bCanvas = document.createElement("canvas");
  bCanvas.width = w;
  bCanvas.height = h;
  const bCtx = bCanvas.getContext("2d")!;
  bCtx.drawImage(beforeImg, 0, 0, w, h);
  const bData = bCtx.getImageData(0, 0, w, h);

  const aCanvas = document.createElement("canvas");
  aCanvas.width = w;
  aCanvas.height = h;
  const aCtx = aCanvas.getContext("2d")!;
  aCtx.drawImage(afterImg, 0, 0, w, h);
  const aData = aCtx.getImageData(0, 0, w, h);

  // Build boolean mask of changed pixels
  const changed = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    const dr = Math.abs(aData.data[idx] - bData.data[idx]);
    const dg = Math.abs(aData.data[idx + 1] - bData.data[idx + 1]);
    const db = Math.abs(aData.data[idx + 2] - bData.data[idx + 2]);
    if (dr > threshold || dg > threshold || db > threshold) {
      changed[i] = 1;
    }
  }

  // Dilate mask by radius using distance-based approach
  const dilated = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (changed[idx]) {
        dilated[idx] = 1;
        continue;
      }
      // Check within dilateRadius
      let found = false;
      for (let dy = -dilateRadius; dy <= dilateRadius && !found; dy++) {
        for (let dx = -dilateRadius; dx <= dilateRadius && !found; dx++) {
          const ny = y + dy;
          const nx = x + dx;
          if (ny >= 0 && ny < h && nx >= 0 && nx < w) {
            if (changed[ny * w + nx] && (dx * dx + dy * dy) <= dilateRadius * dilateRadius) {
              found = true;
            }
          }
        }
      }
      if (found) dilated[idx] = 1;
    }
  }

  // Build mask: white RGB, alpha = 0 where changed (transparent = editable for OpenAI), 255 where unchanged
  const maskData = aCtx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    maskData.data[idx] = 255;     // R
    maskData.data[idx + 1] = 255; // G
    maskData.data[idx + 2] = 255; // B
    maskData.data[idx + 3] = dilated[i] ? 0 : 255; // transparent = editable
  }

  const outCanvas = document.createElement("canvas");
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext("2d")!;
  outCtx.putImageData(maskData, 0, 0);
  return outCanvas.toDataURL("image/png");
}

/**
 * Blend newImage pixels into existingImage using a change mask.
 * Where the mask is transparent (alpha=0, i.e. changed region), take pixels from newImage.
 * Where the mask is opaque (alpha=255, i.e. unchanged region), keep pixels from existingImage.
 * This ensures new elements (e.g. trees added in refinement) appear in the downstream image
 * before the AI processes them.
 */
export async function blendWithMask(
  existingUrl: string,
  newUrl: string,
  maskUrl: string
): Promise<string> {
  const [existingImg, newImg, maskImg] = await Promise.all([
    loadImage(existingUrl),
    loadImage(newUrl),
    loadImage(maskUrl),
  ]);

  const w = existingImg.naturalWidth;
  const h = existingImg.naturalHeight;

  // Draw existing image
  const eCanvas = document.createElement("canvas");
  eCanvas.width = w;
  eCanvas.height = h;
  const eCtx = eCanvas.getContext("2d")!;
  eCtx.drawImage(existingImg, 0, 0, w, h);
  const eData = eCtx.getImageData(0, 0, w, h);

  // Draw new image
  const nCanvas = document.createElement("canvas");
  nCanvas.width = w;
  nCanvas.height = h;
  const nCtx = nCanvas.getContext("2d")!;
  nCtx.drawImage(newImg, 0, 0, w, h);
  const nData = nCtx.getImageData(0, 0, w, h);

  // Draw mask
  const mCanvas = document.createElement("canvas");
  mCanvas.width = w;
  mCanvas.height = h;
  const mCtx = mCanvas.getContext("2d")!;
  mCtx.drawImage(maskImg, 0, 0, w, h);
  const mData = mCtx.getImageData(0, 0, w, h);

  // Blend: where mask alpha is 0 (transparent = changed region), use new pixels
  const outData = eCtx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    const maskAlpha = mData.data[idx + 3]; // 0 = changed, 255 = unchanged
    const t = maskAlpha / 255; // 1 = keep existing, 0 = use new
    outData.data[idx]     = Math.round(eData.data[idx]     * t + nData.data[idx]     * (1 - t));
    outData.data[idx + 1] = Math.round(eData.data[idx + 1] * t + nData.data[idx + 1] * (1 - t));
    outData.data[idx + 2] = Math.round(eData.data[idx + 2] * t + nData.data[idx + 2] * (1 - t));
    outData.data[idx + 3] = 255;
  }

  const outCanvas = document.createElement("canvas");
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext("2d")!;
  outCtx.putImageData(outData, 0, 0);
  return outCanvas.toDataURL("image/png");
}

export interface CompositeLayer {
  url: string;
  visible: boolean;
  opacity: number; // 0-100
}

/**
 * Composite a stack of layers (bottom to top) onto a single canvas.
 * Each layer's opacity is applied via globalAlpha.
 * Invisible layers are skipped.
 * Returns a data URL of the result.
 */
/**
 * Take any image URL and return a data URL guaranteed to have a solid white
 * background. Use this before sending images to AI models so transparent
 * pixels don't bleed black RGB values into the result.
 */
export async function opaqueComposite(url: string): Promise<string> {
  const img = await loadImage(url);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  return canvas.toDataURL("image/png");
}

export async function compositeStack(
  layers: CompositeLayer[]
): Promise<string> {
  const visibleLayers = layers.filter((l) => l.visible && l.opacity > 0);
  if (visibleLayers.length === 0) {
    // Return a 1x1 transparent pixel
    const c = document.createElement("canvas");
    c.width = 1;
    c.height = 1;
    return c.toDataURL("image/png");
  }

  // Load all visible layer images
  const images = await Promise.all(visibleLayers.map((l) => loadImage(l.url)));

  // Use first image dimensions as canvas size
  const w = images[0].naturalWidth;
  const h = images[0].naturalHeight;

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  // Fill with solid white to prevent transparent areas from being
  // interpreted as black when the composite is sent to AI models.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < visibleLayers.length; i++) {
    ctx.globalAlpha = visibleLayers[i].opacity / 100;
    ctx.drawImage(images[i], 0, 0, w, h);
  }

  ctx.globalAlpha = 1;
  return canvas.toDataURL("image/png");
}

/**
 * Whether an image has a white background: at least 60% of the pixels in a
 * band around its edges are near-white and nearly neutral.
 */
export async function hasWhiteBackground(url: string): Promise<boolean> {
  const img = await loadImage(url);
  const w = 256;
  const h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * w));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.04));
  let white = 0;
  let total = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= band && x < w - band && y >= band && y < h - band) continue;
      const p = (y * w + x) * 4;
      const lo = Math.min(data[p], data[p + 1], data[p + 2]);
      const hi = Math.max(data[p], data[p + 1], data[p + 2]);
      if (lo >= 235 && hi - lo <= 12) white++;
      total++;
    }
  }
  return white / total >= 0.6;
}
