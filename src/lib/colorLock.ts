/**
 * Color lock for the lighting and style stages.
 *
 * The image model re-renders every pixel, so hues and saturation drift away
 * from the colors of the image it was given. This keeps the model's output
 * luminance (its light, shadow, and texture) and restores the colors of the
 * image that was sent to it.
 *
 * Works in linear RGB: neutral light scales R, G, and B by the same factor,
 * which leaves chromaticity (R, G, B divided by their sum) unchanged. For
 * each pixel we keep the lit image's luminance and move its chromaticity
 * back to the reference's.
 *
 * The model also moves edges by a few pixels, so the chromaticity
 * correction is blurred before it is applied. A per-pixel copy would leave
 * colored halos where an edge moved. The blur is weighted by brightness,
 * because the chromaticity of near-black pixels is noise.
 *
 * Where the model made an area much brighter than the input (for example, a
 * dark background turned white), the input's chromaticity would turn into an
 * oversaturated color, so the correction fades out there and the model's
 * colors are kept.
 */

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url.slice(0, 80)}`));
    img.src = url;
  });
}

function readPixels(img: HTMLImageElement, w: number, h: number): Uint8ClampedArray {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}

// sRGB byte -> linear value.
const TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

// Linear value -> sRGB byte, through a 4096-entry table.
const LUT_SIZE = 4096;
const TO_SRGB = new Uint8ClampedArray(LUT_SIZE + 1);
for (let i = 0; i <= LUT_SIZE; i++) {
  const c = i / LUT_SIZE;
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  TO_SRGB[i] = Math.round(s * 255);
}
const toSrgb = (v: number) => TO_SRGB[Math.round(Math.min(1, Math.max(0, v)) * LUT_SIZE)];

const LR = 0.2126, LG = 0.7152, LB = 0.0722;

/** One pass of a separable box blur, in place, with the given radius. */
function boxBlur(src: Float32Array, w: number, h: number, r: number, tmp: Float32Array) {
  const norm = 1 / (2 * r + 1);
  // Horizontal: src -> tmp
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc * norm;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  // Vertical: tmp -> src
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      src[y * w + x] = acc * norm;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
}

/** Approximate Gaussian blur: three box-blur passes. */
function blur(field: Float32Array, w: number, h: number, r: number, tmp: Float32Array) {
  for (let i = 0; i < 3; i++) boxBlur(field, w, h, r, tmp);
}

/**
 * Restore the colors of `referenceUrl` in `litUrl` (the model's output),
 * keeping its luminance. Returns a PNG data URL the size of the output.
 *
 * @param strength 0 keeps the lit image as is; 1 restores the reference colors fully.
 */
export async function lockColors(
  referenceUrl: string,
  litUrl: string,
  strength = 1
): Promise<string> {
  const [refImg, litImg] = await Promise.all([loadImage(referenceUrl), loadImage(litUrl)]);
  const w = litImg.naturalWidth;
  const h = litImg.naturalHeight;
  const n = w * h;
  const ref = readPixels(refImg, w, h);
  const lit = readPixels(litImg, w, h);

  // Weighted chromaticity differences (reference - lit) and their weights.
  const dr = new Float32Array(n);
  const dg = new Float32Array(n);
  const wt = new Float32Array(n);
  const conf = new Float32Array(n);
  const litCr = new Float32Array(n);
  const litCg = new Float32Array(n);
  const litY = new Float32Array(n);

  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const rR = TO_LINEAR[ref[p]], rG = TO_LINEAR[ref[p + 1]], rB = TO_LINEAR[ref[p + 2]];
    const lR = TO_LINEAR[lit[p]], lG = TO_LINEAR[lit[p + 1]], lB = TO_LINEAR[lit[p + 2]];
    const rSum = rR + rG + rB + 1e-6;
    const lSum = lR + lG + lB + 1e-6;
    const lcr = lR / lSum, lcg = lG / lSum;
    litCr[i] = lcr;
    litCg[i] = lcg;
    litY[i] = LR * lR + LG * lG + LB * lB;
    const weight = Math.min(rSum, lSum);
    // Full correction up to 3x brighter than the input, none beyond 6x.
    const rY = LR * rR + LG * rG + LB * rB;
    conf[i] = Math.min(1, Math.max(0, 2.585 - Math.log2((litY[i] + 1e-4) / (rY + 1e-4))));
    wt[i] = weight;
    dr[i] = weight * (rR / rSum - lcr);
    dg[i] = weight * (rG / rSum - lcg);
  }

  const radius = Math.max(2, Math.round(Math.max(w, h) * 0.004));
  const tmp = new Float32Array(n);
  blur(dr, w, h, radius, tmp);
  blur(dg, w, h, radius, tmp);
  blur(wt, w, h, radius, tmp);
  blur(conf, w, h, radius, tmp);

  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const weight = wt[i];
    let cr = litCr[i], cg = litCg[i];
    if (weight > 1e-4) {
      const k = strength * conf[i];
      cr += (k * dr[i]) / weight;
      cg += (k * dg[i]) / weight;
    }
    let cb = 1 - cr - cg;
    cr = Math.max(0, cr); cg = Math.max(0, cg); cb = Math.max(0, cb);
    const s = cr + cg + cb || 1;
    cr /= s; cg /= s; cb /= s;

    // Scale the chromaticity so its luminance matches the lit pixel.
    const yc = LR * cr + LG * cg + LB * cb;
    const k = yc > 1e-6 ? litY[i] / yc : 0;
    out[p] = toSrgb(cr * k);
    out[p + 1] = toSrgb(cg * k);
    out[p + 2] = toSrgb(cb * k);
    out[p + 3] = 255;
  }

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.putImageData(new ImageData(out, w, h), 0, 0);
  return canvas.toDataURL("image/png");
}
