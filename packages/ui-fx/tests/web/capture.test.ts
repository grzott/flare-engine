import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { CAPTURE_PADDING, type WebRasterizer } from '../../src/web/capture';
import { expectNotSameNode, expectSameNode, installDom } from '../support/dom';
import { forgetSource } from '../support/fresh';

installDom();

let { captureView, modernScreenshotRasterizer, setWebRasterizer } = await import(
  '../../src/web/capture'
);

type DomToCanvasOptions = {
  scale: number;
  width: number;
  height: number;
  style: { margin: string; width: string; height: string; display?: string; lineHeight?: string };
};

/** A raster result: only its size is read before it reaches CanvasKit. */
const raster = (width: number, height: number): HTMLCanvasElement =>
  ({ width, height }) as HTMLCanvasElement;

// What modern-screenshot does with the options: a canvas of `width` by `height` at `scale`.
const domToCanvas = mock((_el: HTMLElement, o: DomToCanvasOptions) =>
  Promise.resolve(raster(Math.floor(o.width * o.scale), Math.floor(o.height * o.scale))),
);
mock.module('modern-screenshot', () => ({ domToCanvas }));

function element(width: number, height: number): HTMLElement {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => new DOMRect(10, 20, width, height);
  return el;
}

/**
 * A `span` in the page that is laid out inline, 4 px of border and 2 px of padding above and
 * below its text, in `lines` line boxes.
 */
function inlineElement(width: number, height: number, lines = 1): HTMLElement {
  const el = document.createElement('span');
  // happy-dom computes no `display` for a `span` that sets none.
  el.style.display = 'inline';
  el.style.border = '4px solid';
  el.style.padding = '2px 8px';
  el.getBoundingClientRect = () => new DOMRect(10, 20, width, height);
  el.getClientRects = () =>
    Array.from({ length: lines }, () => new DOMRect()) as unknown as DOMRectList;
  document.body.appendChild(el);
  return el;
}

const warn = spyOn(console, 'warn').mockImplementation(() => {});

beforeEach(async () => {
  // The module remembers what it has warned of for the life of the process, so each test takes
  // a new one: it has warned of nothing, whatever ran before.
  forgetSource('web/capture');
  ({ captureView, modernScreenshotRasterizer, setWebRasterizer } = await import(
    '../../src/web/capture'
  ));
  Reflect.set(globalThis, 'devicePixelRatio', 2);
  warn.mockClear();
  domToCanvas.mockClear();
});

afterEach(() => {
  setWebRasterizer(null);
  document.body.replaceChildren();
});

test('with no rasterizer set it resolves null, and warns once however often it is asked', async () => {
  expect(await captureView(element(100, 40), 2048)).toBeNull();
  expect(await captureView(element(100, 40), 2048)).toBeNull();

  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0]?.[0])).toContain('setWebRasterizer');
});

test('the rasterizer gets the element and the screen pixel ratio, and its result is the handle', async () => {
  const source = raster(200, 80);
  const rasterizer = mock<WebRasterizer>(() => Promise.resolve(source));
  setWebRasterizer(rasterizer);
  const el = element(100, 40);

  const image = await captureView(el, 2048);

  expect(rasterizer).toHaveBeenCalledTimes(1);
  expectSameNode(rasterizer.mock.calls[0]?.[0], el);
  expect(rasterizer.mock.calls[0]?.[1]).toBe(2);
  expect(image).toEqual({ width: 200, height: 80, pixelRatio: 2, padding: 0, handle: source });
  expectSameNode(image?.handle, source);
  expect(warn).not.toHaveBeenCalled();
});

test('a rasterizer throwing SecurityError resolves null, warns once and does not throw', async () => {
  setWebRasterizer(() => {
    throw new DOMException('The canvas has been tainted', 'SecurityError');
  });

  expect(await captureView(element(100, 40), 2048)).toBeNull();
  expect(await captureView(element(100, 40), 2048)).toBeNull();

  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0]?.[0])).toContain('SecurityError');
});

test('a rasterizer that rejects resolves null, and warns once with the reason', async () => {
  setWebRasterizer(() => Promise.reject(new Error('no')));

  expect(await captureView(element(100, 40), 2048)).toBeNull();
  expect(await captureView(element(100, 40), 2048)).toBeNull();

  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0]?.[0])).toContain('Error: no');
});

test('a missing and a failing rasterizer are warned of separately, once each', async () => {
  expect(await captureView(element(100, 40), 2048)).toBeNull();
  setWebRasterizer(() => Promise.reject(new Error('no')));
  expect(await captureView(element(100, 40), 2048)).toBeNull();
  setWebRasterizer(null);
  expect(await captureView(element(100, 40), 2048)).toBeNull();

  expect(warn).toHaveBeenCalledTimes(2);
  expect(String(warn.mock.calls[0]?.[0])).toContain('setWebRasterizer');
  expect(String(warn.mock.calls[1]?.[0])).toContain('the web rasterizer failed');
});

test('in production neither a missing nor a failing rasterizer warns', async () => {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    expect(await captureView(element(100, 40), 2048)).toBeNull();
    setWebRasterizer(() => Promise.reject(new Error('no')));
    expect(await captureView(element(100, 40), 2048)).toBeNull();
  } finally {
    process.env.NODE_ENV = before;
  }

  expect(warn).not.toHaveBeenCalled();
});

test('a rasterizer that resolves null resolves null', async () => {
  setWebRasterizer(() => Promise.resolve(null));
  expect(await captureView(element(100, 40), 2048)).toBeNull();
});

test('a rasterizer whose result has no size resolves null', async () => {
  setWebRasterizer(() => Promise.resolve(raster(0, 0)));
  expect(await captureView(element(100, 40), 2048)).toBeNull();
});

/**
 * Gives every canvas a 2D context that reads `alphaAt(x, y)` as the alpha of each pixel of
 * whatever was drawn on it. Returns what was read, and the function that takes the context away.
 */
function readablePixels(alphaAt: (x: number, y: number) => number) {
  const reads: { y: number; rows: number }[] = [];
  const drawn: unknown[][] = [];
  const getContext = spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({
    drawImage: (...args: unknown[]) => {
      drawn.push(args);
    },
    getImageData: (x: number, y: number, width: number, rows: number) => {
      reads.push({ y, rows });
      const data = new Uint8ClampedArray(width * rows * 4);
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < width; column++) {
          data[(row * width + column) * 4 + 3] = alphaAt(x + column, y + row);
        }
      }
      return { data };
    },
  })) as unknown as HTMLCanvasElement['getContext']);
  return { reads, drawn, restore: () => getContext.mockRestore() };
}

test('a result with no visible pixel resolves null, and warns once', async () => {
  // What a policy without `data:` images leaves of a modern-screenshot capture.
  const rasterizer = mock<WebRasterizer>(() => Promise.resolve(raster(200, 80)));
  setWebRasterizer(rasterizer);
  const pixels = readablePixels(() => 0);

  const first = await captureView(element(100, 40), 2048);
  const second = await captureView(element(100, 40), 2048);
  pixels.restore();

  expect(first).toBeNull();
  expect(second).toBeNull();
  expect(rasterizer).toHaveBeenCalledTimes(2);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0]?.[0])).toContain('no visible pixel');
  // Every row was read before it was called blank.
  expect(pixels.reads.reduce((rows, read) => rows + read.rows, 0)).toBe(160);
});

test('a result whose only visible pixel is its last one is the handle', async () => {
  const source = raster(200, 160);
  setWebRasterizer(() => Promise.resolve(source));
  const pixels = readablePixels((x, y) => (x === 199 && y === 159 ? 1 : 0));

  const image = await captureView(element(100, 80), 2048);
  pixels.restore();

  expectSameNode(image?.handle, source);
  expect(pixels.drawn).toEqual([[source, 0, 0]]);
  expect(warn).not.toHaveBeenCalled();
});

test('the look for a visible pixel stops at the first one', async () => {
  setWebRasterizer(() => Promise.resolve(raster(200, 2000)));
  const pixels = readablePixels(() => 255);

  expect(await captureView(element(100, 1000), 2048)).not.toBeNull();
  pixels.restore();

  expect(pixels.reads).toHaveLength(1);
});

test('a result the page may not read resolves null, as a rasterizer that failed', async () => {
  setWebRasterizer(() => Promise.resolve(raster(200, 80)));
  const getContext = spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({
    drawImage: () => {},
    getImageData: () => {
      throw new DOMException('The canvas has been tainted', 'SecurityError');
    },
  })) as unknown as HTMLCanvasElement['getContext']);

  const image = await captureView(element(100, 40), 2048);
  getContext.mockRestore();

  expect(image).toBeNull();
  expect(String(warn.mock.calls[0]?.[0])).toContain('SecurityError');
});

test('where no 2D canvas can read the result, it is the handle all the same', async () => {
  const source = raster(200, 80);
  setWebRasterizer(() => Promise.resolve(source));
  const getContext = spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    (() => null) as unknown as HTMLCanvasElement['getContext'],
  );

  const image = await captureView(element(100, 40), 2048);
  getContext.mockRestore();

  expectSameNode(image?.handle, source);
  expect(warn).not.toHaveBeenCalled();
});

test.each([
  ['no width', 0, 40],
  ['no height', 100, 0],
])('an element with %s is never rasterized', async (_name, width, height) => {
  const rasterizer = mock<WebRasterizer>(() => Promise.resolve(raster(1, 1)));
  setWebRasterizer(rasterizer);

  expect(await captureView(element(width, height), 2048)).toBeNull();
  expect(rasterizer).not.toHaveBeenCalled();
});

test('where the screen reports no pixel ratio, the rasterizer is asked for 1', async () => {
  Reflect.deleteProperty(globalThis, 'devicePixelRatio');
  expect(typeof devicePixelRatio).toBe('undefined');
  const rasterizer = mock<WebRasterizer>(() => Promise.resolve(raster(100, 40)));
  setWebRasterizer(rasterizer);

  const image = await captureView(element(100, 40), 2048);

  expect(rasterizer.mock.calls[0]?.[1]).toBe(1);
  expect(image?.pixelRatio).toBe(1);
});

test('a 1080×1920 element at pixel ratio 3 is rasterized at a lower ratio, 2048 px on its longer side', async () => {
  Reflect.set(globalThis, 'devicePixelRatio', 3);
  const rasterizer = mock<WebRasterizer>((_el, ratio) =>
    Promise.resolve(raster(Math.round(1080 * ratio), Math.round(1920 * ratio))),
  );
  setWebRasterizer(rasterizer);

  const image = await captureView(element(1080, 1920), 2048);

  expect(rasterizer.mock.calls[0]?.[1]).toBeCloseTo(2048 / 1920, 10);
  expect(image?.pixelRatio).toBeCloseTo(2048 / 1920, 10);
  expect(Math.max(image?.width ?? 0, image?.height ?? 0)).toBe(2048);
  expect(image?.width).toBe(1152);
});

test('a result longer than asked for is redrawn at 2048 px, and its pixel ratio drops to match', async () => {
  Reflect.set(globalThis, 'devicePixelRatio', 3);
  // It ignores the ratio it is given.
  const source = raster(3240, 5760);
  setWebRasterizer(() => Promise.resolve(source));
  const pixels = readablePixels(() => 255);

  const image = await captureView(element(1080, 1920), 2048);
  pixels.restore();

  expect(image?.width).toBe(1152);
  expect(image?.height).toBe(2048);
  expect(image?.pixelRatio).toBeCloseTo((2048 / 1920) * (2048 / 5760), 10);
  expectNotSameNode(image?.handle, source);
  expect(image?.handle instanceof HTMLCanvasElement).toBe(true);
  // Once as it is, to be read, and once at the size asked for.
  expect(pixels.drawn).toEqual([
    [source, 0, 0],
    [source, 0, 0, 1152, 2048],
  ]);
});

test('a result longer than asked for, where no 2D canvas can redraw it, resolves null', async () => {
  setWebRasterizer(() => Promise.resolve(raster(4096, 100)));
  const getContext = spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    (() => null) as unknown as HTMLCanvasElement['getContext'],
  );

  const image = await captureView(element(100, 40), 2048);
  getContext.mockRestore();

  expect(image).toBeNull();
});

test('the modern-screenshot adapter captures the element with its padding on every side', async () => {
  setWebRasterizer(await modernScreenshotRasterizer());
  const el = element(100, 40);

  const image = await captureView(el, 2048);

  expect(CAPTURE_PADDING).toBe(24);
  expect(domToCanvas).toHaveBeenCalledTimes(1);
  expectSameNode(domToCanvas.mock.calls[0]?.[0], el);
  expect(domToCanvas.mock.calls[0]?.[1]).toEqual({
    scale: 2,
    width: 148,
    height: 88,
    // modern-screenshot lays the clone out at `width` by `height`, the padded size, unless its
    // `style` gives the element's own box back.
    style: { margin: '24px', width: '100px', height: '40px' },
  });
  expect(image?.padding).toBe(24);
  expect(image?.width).toBe(296);
  expect(image?.height).toBe(176);
  expect(image?.pixelRatio).toBe(2);
});

test('the modern-screenshot adapter keeps a fractional box as it is measured', async () => {
  setWebRasterizer(await modernScreenshotRasterizer());

  await captureView(element(170.33, 31.5), 2048);

  // Rounded down, the text of an inline-block 170.33 px wide wraps onto a second line.
  expect(domToCanvas.mock.calls[0]?.[1].style).toEqual({
    margin: '24px',
    width: '170.33px',
    height: '31.5px',
  });
});

test('the modern-screenshot adapter captures an inline element as an inline-block', async () => {
  setWebRasterizer(await modernScreenshotRasterizer());

  await captureView(inlineElement(66.8, 28), 2048);

  // An inline box takes no top margin, width or height: left inline, the clone stands at the top
  // of the image with no padding above it. The line is as tall as the text of the inline box,
  // 28 less the borders and the padding, where the line height of a block would move the text.
  expect(domToCanvas.mock.calls[0]?.[1].style).toEqual({
    margin: '24px',
    width: '66.8px',
    height: '28px',
    display: 'inline-block',
    lineHeight: '16px',
  });
});

test('an inline element that wraps over lines keeps its line height', async () => {
  setWebRasterizer(await modernScreenshotRasterizer());

  await captureView(inlineElement(120, 43, 2), 2048);

  // Its height is that of two lines, which is no measure of one.
  expect(domToCanvas.mock.calls[0]?.[1].style).toEqual({
    margin: '24px',
    width: '120px',
    height: '43px',
    display: 'inline-block',
  });
});

test('an inline element with no room for text keeps its line height', async () => {
  setWebRasterizer(await modernScreenshotRasterizer());

  await captureView(inlineElement(120, 12), 2048);

  expect(domToCanvas.mock.calls[0]?.[1].style).toEqual({
    margin: '24px',
    width: '120px',
    height: '12px',
    display: 'inline-block',
  });
});

test('the padding counts towards the 2048 px cap', async () => {
  Reflect.set(globalThis, 'devicePixelRatio', 3);
  setWebRasterizer(await modernScreenshotRasterizer());

  const image = await captureView(element(1080, 1920), 2048);

  expect(image?.pixelRatio).toBeCloseTo(2048 / 1968, 10);
  expect(Math.max(image?.width ?? 0, image?.height ?? 0)).toBeLessThanOrEqual(2048);
  expect(image?.padding).toBe(24);
});

test('setWebRasterizer(null) takes the rasterizer away again', async () => {
  const rasterizer = mock<WebRasterizer>(() => Promise.resolve(raster(200, 80)));
  setWebRasterizer(rasterizer);
  setWebRasterizer(null);

  expect(await captureView(element(100, 40), 2048)).toBeNull();
  expect(rasterizer).not.toHaveBeenCalled();
});
