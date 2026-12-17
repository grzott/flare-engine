/**
 * Cross-platform screenshot capture. The Flare renderer owns a Skia surface;
 * callers hand us a capturable reference + the target image format, and we
 * return a PNG/JPEG byte buffer plus a base64 encoding for sharing.
 */

export type ImageFormat = 'png' | 'jpeg';

export interface CaptureOptions {
  /** Output format, defaults to `png`. */
  format?: ImageFormat;
  /** JPEG quality (0–100). Ignored for PNG. Defaults to 90. */
  quality?: number;
}

export interface Screenshot {
  bytes: Uint8Array;
  base64: string;
  format: ImageFormat;
  width: number;
  height: number;
}

/**
 * Minimal shape of a Skia image that exposes `encodeToBytes` (RN Skia) or
 * `encodeToBase64`. We only rely on one of these — the capture wrapper tries
 * bytes first and falls back.
 */
export interface SkiaImageLike {
  width(): number;
  height(): number;
  encodeToBytes?(format?: number, quality?: number): Uint8Array | null;
  encodeToBase64?(format?: number, quality?: number): string | null;
}

/** Source that yields the current Skia image for capture. */
export interface CaptureSource {
  makeImageSnapshot(): SkiaImageLike | null;
}

/**
 * A Skia image whose encoders return their result or a promise of it:
 * react-native-skia returns the value up to 3.8.1 and a promise from 3.9.0.
 * Every `SkiaImageLike` is one of these.
 */
export interface AsyncSkiaImageLike {
  width(): number;
  height(): number;
  encodeToBytes?(
    format?: number,
    quality?: number,
  ): Uint8Array | null | PromiseLike<Uint8Array | null>;
  encodeToBase64?(format?: number, quality?: number): string | null | PromiseLike<string | null>;
}

/** Source for `captureScreenshotAsync`. Every `CaptureSource` is one of these. */
export interface AsyncCaptureSource {
  makeImageSnapshot(): AsyncSkiaImageLike | null;
}

// Must equal RN-Skia's ImageFormat enum: JPEG=3, PNG=4, WEBP=6
// (@shopify/react-native-skia 2.4.18). Locked by the contract test in capture.test.ts.
const FORMAT_CODES: Record<ImageFormat, number> = { png: 4, jpeg: 3 };

const DEFAULT_FORMAT: ImageFormat = 'png';
const DEFAULT_QUALITY = 90;

/**
 * @deprecated Use `captureScreenshotAsync`. This form reads each encoder's
 * result at once, so it cannot use an encoder that returns a promise, as
 * react-native-skia does from 3.9.0. Removal is planned for the minor that moves Flare
 * to react-native-skia 3.
 */
export function captureScreenshot(
  source: CaptureSource,
  options: CaptureOptions = {},
): Screenshot | null {
  const image = source.makeImageSnapshot();
  if (!image) return null;
  const format = options.format ?? DEFAULT_FORMAT;
  const quality = options.quality ?? DEFAULT_QUALITY;
  const code = FORMAT_CODES[format];
  const bytes = image.encodeToBytes ? image.encodeToBytes(code, quality) : null;
  const base64 = image.encodeToBase64 ? image.encodeToBase64(code, quality) : null;
  return toScreenshot(image, format, bytes ?? null, base64 ?? null);
}

/**
 * `captureScreenshot` with each encoder's result awaited, so the encoders may
 * return a value (react-native-skia up to 3.8.1) or a promise (from 3.9.0).
 * `encodeToBytes` settles before `encodeToBase64` is called. The promise
 * rejects when an encoder throws or rejects.
 */
export async function captureScreenshotAsync(
  source: AsyncCaptureSource,
  options: CaptureOptions = {},
): Promise<Screenshot | null> {
  const image = source.makeImageSnapshot();
  if (!image) return null;
  const format = options.format ?? DEFAULT_FORMAT;
  const quality = options.quality ?? DEFAULT_QUALITY;
  const code = FORMAT_CODES[format];
  const bytes = image.encodeToBytes ? await image.encodeToBytes(code, quality) : null;
  const base64 = image.encodeToBase64 ? await image.encodeToBase64(code, quality) : null;
  return toScreenshot(image, format, bytes ?? null, base64 ?? null);
}

// Fills in whichever encoding the image did not give.
function toScreenshot(
  image: AsyncSkiaImageLike,
  format: ImageFormat,
  bytes: Uint8Array | null,
  base64: string | null,
): Screenshot | null {
  if (!bytes && !base64) return null;
  if (!bytes && base64) bytes = base64ToBytes(base64);
  if (!base64 && bytes) base64 = bytesToBase64(bytes);

  return {
    bytes: bytes as Uint8Array,
    base64: base64 as string,
    format,
    width: image.width(),
    height: image.height(),
  };
}

// --- base64 helpers (platform-agnostic, UTF-8 safe for binary) -------------

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    const hasB1 = b1 !== undefined;
    const hasB2 = b2 !== undefined;
    const n = (b0 << 16) | ((hasB1 ? b1 : 0) << 8) | (hasB2 ? b2 : 0);
    out += BASE64_CHARS[(n >> 18) & 63];
    out += BASE64_CHARS[(n >> 12) & 63];
    out += hasB1 ? BASE64_CHARS[(n >> 6) & 63] : '=';
    out += hasB2 ? BASE64_CHARS[n & 63] : '=';
  }
  return out;
}

export function base64ToBytes(input: string): Uint8Array {
  const clean = input.replace(/[^A-Za-z0-9+/=]/g, '');
  // A loop, not /=+$/: on a long row of '=' that is not at the end, the regex
  // retries from every '=' and takes quadratic time.
  let end = clean.length;
  while (end > 0 && clean[end - 1] === '=') end--;
  const padded = clean.slice(0, end);
  const len = padded.length;
  const outLen = Math.floor((len * 3) / 4);
  const out = new Uint8Array(outLen);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const c0 = BASE64_CHARS.indexOf(padded[i] ?? 'A');
    const c1 = BASE64_CHARS.indexOf(padded[i + 1] ?? 'A');
    const c2 = BASE64_CHARS.indexOf(padded[i + 2] ?? 'A');
    const c3 = BASE64_CHARS.indexOf(padded[i + 3] ?? 'A');
    const n = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (p < outLen) out[p++] = (n >> 16) & 0xff;
    if (p < outLen) out[p++] = (n >> 8) & 0xff;
    if (p < outLen) out[p++] = n & 0xff;
  }
  return out;
}
