/** Image resizing that matches Pillow's `Image.resize` (bicubic, antialiased).
 *
 * The fingerprint index is built with Pillow. A browser canvas resizes with a
 * different filter, which shifts similarity scores (measured: 0.55 against 0.77
 * on one crop), so the app resamples with the same convolution Pillow uses.
 */

/** Keys' cubic kernel with a = -0.5, as in Pillow. */
function cubic(x: number): number {
  const a = -0.5;
  const t = Math.abs(x);
  if (t < 1) return ((a + 2) * t - (a + 3)) * t * t + 1;
  if (t < 2) return (((t - 5) * t + 8) * t - 4) * a;
  return 0;
}

interface Taps {
  start: Int32Array;
  count: Int32Array;
  weights: Float64Array;
  width: number;
}

/** Per-output-pixel filter taps for one axis, following Pillow's `precompute_coeffs`. */
function taps(inSize: number, outSize: number): Taps {
  const scale = inSize / outSize;
  const filterScale = Math.max(scale, 1);
  const support = 2 * filterScale;
  const width = Math.ceil(support) * 2 + 1;
  const start = new Int32Array(outSize);
  const count = new Int32Array(outSize);
  const weights = new Float64Array(outSize * width);
  for (let out = 0; out < outSize; out++) {
    const centre = (out + 0.5) * scale;
    const lo = Math.max(0, Math.trunc(centre - support + 0.5));
    const hi = Math.min(inSize, Math.trunc(centre + support + 0.5));
    let total = 0;
    for (let x = lo; x < hi; x++) {
      const w = cubic((x - centre + 0.5) / filterScale);
      weights[out * width + (x - lo)] = w;
      total += w;
    }
    for (let k = 0; k < hi - lo; k++) weights[out * width + k] /= total;
    start[out] = lo;
    count[out] = hi - lo;
  }
  return { start, count, weights, width };
}

function clamp8(value: number): number {
  const rounded = Math.round(value);
  return rounded < 0 ? 0 : rounded > 255 ? 255 : rounded;
}

/**
 * Resize interleaved 8-bit RGB (or RGBA, alpha ignored) pixels to RGB.
 *
 * @param src Source pixels, `channels` values per pixel.
 * @param width Source width.
 * @param height Source height.
 * @param channels 3 for RGB, 4 for RGBA.
 * @param outWidth Target width.
 * @param outHeight Target height.
 * @returns Interleaved RGB pixels of the target size.
 */
export function resizeBicubic(
  src: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  channels: 3 | 4,
  outWidth: number,
  outHeight: number,
): Uint8Array {
  // Pillow resizes horizontally first, storing 8-bit intermediates, then vertically.
  const horizontal = taps(width, outWidth);
  const middle = new Uint8Array(outWidth * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < outWidth; x++) {
      let r = 0, g = 0, b = 0;
      const base = x * horizontal.width;
      for (let k = 0; k < horizontal.count[x]; k++) {
        const w = horizontal.weights[base + k];
        const i = (y * width + horizontal.start[x] + k) * channels;
        r += src[i] * w;
        g += src[i + 1] * w;
        b += src[i + 2] * w;
      }
      const o = (y * outWidth + x) * 3;
      middle[o] = clamp8(r);
      middle[o + 1] = clamp8(g);
      middle[o + 2] = clamp8(b);
    }
  }
  const vertical = taps(height, outHeight);
  const out = new Uint8Array(outWidth * outHeight * 3);
  for (let y = 0; y < outHeight; y++) {
    const base = y * vertical.width;
    for (let x = 0; x < outWidth; x++) {
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < vertical.count[y]; k++) {
        const w = vertical.weights[base + k];
        const i = ((vertical.start[y] + k) * outWidth + x) * 3;
        r += middle[i] * w;
        g += middle[i + 1] * w;
        b += middle[i + 2] * w;
      }
      const o = (y * outWidth + x) * 3;
      out[o] = clamp8(r);
      out[o + 1] = clamp8(g);
      out[o + 2] = clamp8(b);
    }
  }
  return out;
}

/** Copy a fractional box out of interleaved RGB pixels (same rounding and clamping as the server). */
export function cropFraction(
  src: Uint8Array,
  width: number,
  height: number,
  box: readonly [number, number, number, number],
): { data: Uint8Array; width: number; height: number } {
  const x0 = Math.max(0, Math.min(width - 1, Math.round(box[0] * width)));
  const x1 = Math.max(x0 + 1, Math.min(width, Math.round(box[2] * width)));
  const y0 = Math.max(0, Math.min(height - 1, Math.round(box[1] * height)));
  const y1 = Math.max(y0 + 1, Math.min(height, Math.round(box[3] * height)));
  const w = x1 - x0, h = y1 - y0;
  const data = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    data.set(src.subarray(((y0 + y) * width + x0) * 3, ((y0 + y) * width + x1) * 3), y * w * 3);
  }
  return { data, width: w, height: h };
}
