import { isDevelopment } from '../core/dev';
import type { FxImage } from '../runtime/contracts';

/**
 * Draws `el` at `pixelRatio` image pixels per layout pixel. Resolves `null` when it has nothing
 * to give; it may also throw or reject, which a capture treats the same way.
 */
export type WebRasterizer = (
  el: HTMLElement,
  pixelRatio: number,
) => Promise<HTMLCanvasElement | ImageBitmap | null>;

/**
 * How far a `modernScreenshotRasterizer` capture reaches beyond its element on every side, in
 * layout pixels (C36).
 */
export const CAPTURE_PADDING = 24;

let rasterizer: WebRasterizer | null = null;

// How far each padded rasterizer's result reaches beyond the element. One that is not here
// draws the element's own box.
const paddings = new WeakMap<WebRasterizer, number>();

const warned = new Set<string>();

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return;
  if (!isDevelopment()) return;
  warned.add(key);
  console.warn(message);
}

/**
 * Set what captures an element for a snapshot effect on the web, or `null` for nothing. With
 * nothing set, snapshot presets play their live fallback.
 */
export function setWebRasterizer(r: WebRasterizer | null): void {
  rasterizer = r;
}

/**
 * A rasterizer over `modern-screenshot`, which is loaded here, on the first call:
 * `setWebRasterizer(await modernScreenshotRasterizer())`. It rejects when the package is not
 * installed.
 *
 * Its captures reach `CAPTURE_PADDING` layout pixels beyond the element on every side, so a
 * `box-shadow` is part of the image.
 *
 * An element whose `display` is `inline`, as a `span` is unless it is styled, is drawn as an
 * `inline-block` of the size it measures. On one line that is how it shows. One that wraps over
 * lines is drawn as a single box with its text wrapped anew, and one that holds something taller
 * than its text is drawn with its content lower in the box than it shows.
 */
export async function modernScreenshotRasterizer(): Promise<WebRasterizer> {
  let domToCanvas: typeof import('modern-screenshot').domToCanvas;
  // Inside a `try`, a bundler that cannot find the optional package warns. Outside it, Next.js
  // fails the build of an app that sets a rasterizer of its own.
  try {
    ({ domToCanvas } = await import('modern-screenshot'));
  } catch (cause) {
    throw new Error('ui-fx: modernScreenshotRasterizer() needs `modern-screenshot` installed.', {
      cause,
    });
  }
  const rasterize: WebRasterizer = (el, pixelRatio) => {
    const rect = el.getBoundingClientRect();
    // The library lays the clone out at `width` by `height`, so its own box is given back.
    const style: Record<string, string> = {
      margin: `${CAPTURE_PADDING}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    };
    const computed = getComputedStyle(el);
    if (computed.display === 'inline') {
      // An inline box takes no top margin, width or height, so the clone would stand at the top
      // of the image, cut off. As an inline-block it takes all three.
      style.display = 'inline-block';
      // An inline box is as tall as its text whatever its line height, and a block's first line
      // is as tall as its line height, with the text in the middle. A line of the height of the
      // text keeps the text where it is in the box.
      const text =
        rect.height -
        Number.parseFloat(computed.borderTopWidth) -
        Number.parseFloat(computed.paddingTop) -
        Number.parseFloat(computed.paddingBottom) -
        Number.parseFloat(computed.borderBottomWidth);
      if (text > 0 && el.getClientRects().length === 1) style.lineHeight = `${text}px`;
    }
    return domToCanvas(el, {
      scale: pixelRatio,
      width: rect.width + 2 * CAPTURE_PADDING,
      height: rect.height + 2 * CAPTURE_PADDING,
      style,
    });
  };
  paddings.set(rasterize, CAPTURE_PADDING);
  return rasterize;
}

/** `source` redrawn at `width` by `height`, or `null` when no 2D canvas can be had. */
function downscale(
  source: HTMLCanvasElement | ImageBitmap,
  width: number,
  height: number,
): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

// How many rows of a capture are read at a time on the look for a pixel that shows.
const SCAN_ROWS = 64;

let scan: HTMLCanvasElement | null = null;

/**
 * Whether `source` has a pixel that is not fully transparent. Also `true` where no 2D canvas can
 * be had to read it on. It throws for a source the page may not read, as a tainted canvas.
 */
function hasVisiblePixel(source: HTMLCanvasElement | ImageBitmap): boolean {
  scan ??= document.createElement('canvas');
  const { width, height } = source;
  scan.width = width;
  scan.height = height;
  // It is read in strips, which a browser warns of on a canvas that was not made for reading.
  const context = scan.getContext('2d', { willReadFrequently: true });
  if (context === null) return true;
  try {
    context.drawImage(source, 0, 0);
    for (let y = 0; y < height; y += SCAN_ROWS) {
      const { data } = context.getImageData(0, y, width, Math.min(SCAN_ROWS, height - y));
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] !== 0) return true;
      }
    }
    return false;
  } finally {
    // The copy is not kept until the next capture.
    scan.width = 0;
    scan.height = 0;
  }
}

/**
 * Capture `el` with the rasterizer `setWebRasterizer` was given. Resolves `null` when no capture
 * can be taken: no rasterizer is set, the element has no size, the rasterizer failed, or what it
 * drew has no visible pixel. It never rejects, and warns once in development for a missing
 * rasterizer, for a failing one and for a capture with nothing to see.
 *
 * The rasterizer is asked for the screen's pixel ratio, or for less when that would make the
 * capture longer than `maxPx` image pixels on its longer side. A result that is longer all the
 * same is redrawn at that size. `handle` is the canvas or bitmap, which CanvasKit uploads.
 */
export async function captureView(el: HTMLElement, maxPx: number): Promise<FxImage | null> {
  const rasterize = rasterizer;
  if (rasterize === null) {
    warnOnce(
      'none',
      'ui-fx: no web rasterizer is set, so snapshot effects play their live fallback. Call setWebRasterizer(await modernScreenshotRasterizer()).',
    );
    return null;
  }
  const rect = el.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return null;

  const padding = paddings.get(rasterize) ?? 0;
  const longest = Math.max(rect.width, rect.height) + 2 * padding;
  const screenRatio = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
  const pixelRatio = Math.min(screenRatio, maxPx / longest);

  try {
    const source = await rasterize(el, pixelRatio);
    if (source === null || !(source.width > 0 && source.height > 0)) return null;
    // An overlay that took the element over with such a capture would show nothing in its place.
    if (!hasVisiblePixel(source)) {
      warnOnce(
        'blank',
        'ui-fx: a capture has no visible pixel, so the snapshot effect plays its live fallback. A Content-Security-Policy without `data:` in `img-src` leaves modernScreenshotRasterizer() nothing to draw.',
      );
      return null;
    }
    const drawn = Math.max(source.width, source.height);
    if (drawn <= maxPx) {
      return { width: source.width, height: source.height, pixelRatio, padding, handle: source };
    }

    const scale = maxPx / drawn;
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    const scaled = downscale(source, width, height);
    if (scaled === null) return null;
    return { width, height, pixelRatio: pixelRatio * scale, padding, handle: scaled };
  } catch (error) {
    // A tainted canvas, as from a cross-origin image without CORS, throws `SecurityError`.
    warnOnce(
      'failed',
      `ui-fx: the web rasterizer failed, so snapshot effects play their live fallback. ${String(error)}`,
    );
    return null;
  }
}
