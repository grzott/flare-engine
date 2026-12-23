/**
 * Real-CanvasKit test for the shard atlas bake. `MakeSurface` allocates the surface's pixels on
 * the WASM heap, and only the surface's `dispose()` frees them, so the mock-kit tests in
 * `shatter.test.ts` cannot tell whether a bake gives its memory back. This one reads the heap.
 */
import { beforeAll, expect, test } from 'bun:test';
import type { CanvasKit, Image as CKImage } from 'canvaskit-wasm';
import type { FractureMesh, ShardPacking } from '../../src/core/fracture/types';
import { bakeShardAtlas } from '../../src/fx/web/bake';
import type { FxImage } from '../../src/runtime/contracts';
import { H, loadCanvasKit, PADDING, PIXEL_RATIO, redCapture, W } from '../support/web-pixels';

let kit: CanvasKit;
/** An opaque red element, captured at 2x with 8 clear layout pixels around it. */
let capture: CKImage;

beforeAll(async () => {
  kit = await loadCanvasKit();
  capture = redCapture(kit);
}, 30_000);

const WIDTH_PX = W * PIXEL_RATIO;
const HEIGHT_PX = H * PIXEL_RATIO;

const IMAGE: FxImage = {
  width: (W + 2 * PADDING) * PIXEL_RATIO,
  height: (H + 2 * PADDING) * PIXEL_RATIO,
  pixelRatio: PIXEL_RATIO,
  padding: PADDING,
  handle: null,
};

/** The element cut along a diagonal into two triangles. */
const MESH: FractureMesh = {
  count: 2,
  vertexStart: new Uint32Array([0, 3, 6]),
  vertices: new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
  centroids: new Float32Array([1 / 3, 1 / 3, 2 / 3, 2 / 3]),
  areas: new Float32Array([0.5, 0.5]),
  bounds: new Float32Array([0, 0, 1, 1, 0, 0, 1, 1]),
  rectangular: false,
};

const ATLAS = 1024;
const ATLAS_BYTES = ATLAS * ATLAS * 4;

const PACKING: ShardPacking = {
  atlasW: ATLAS,
  atlasH: ATLAS,
  scale: 1,
  rects: new Float32Array([0, 0, WIDTH_PX, HEIGHT_PX, 300, 0, WIDTH_PX, HEIGHT_PX]),
};

const bake = (): CKImage => bakeShardAtlas(kit, capture, IMAGE, MESH, PACKING, WIDTH_PX, HEIGHT_PX);

/** The size of the WASM heap, which grows and never shrinks. */
function heapBytes(): number {
  const probe = kit.Malloc(Uint8Array, 1);
  const bytes = probe.toTypedArray().buffer.byteLength;
  kit.Free(probe);
  return bytes;
}

/** The RGBA bytes of `image` at (`x`, `y`). */
function pixelOf(image: CKImage, x: number, y: number): number[] {
  const pixels = image.readPixels(x, y, {
    width: 1,
    height: 1,
    colorType: kit.ColorType.RGBA_8888,
    alphaType: kit.AlphaType.Unpremul,
    colorSpace: kit.ColorSpace.SRGB,
  });
  if (pixels === null) throw new Error('the atlas gave no pixels');
  return Array.from(pixels);
}

test('a bake gives the pixels of its surface back to the heap', () => {
  // The first bakes may grow the heap to the size one bake needs.
  for (let i = 0; i < 4; i++) bake().delete();
  const before = heapBytes();

  // 80 surfaces of 4 MB: kept, they would outgrow any room the heap has to spare.
  const BAKES = 80;
  for (let i = 0; i < BAKES; i++) bake().delete();

  expect(heapBytes() - before).toBeLessThan(ATLAS_BYTES * 8);
});

test('the atlas outlives the surface it was drawn on', () => {
  const atlas = bake();
  // Whatever takes the room the surface gave back does not change the atlas.
  const filler = kit.Malloc(Uint8Array, ATLAS_BYTES);
  filler.toTypedArray().fill(0);

  // Inside the first triangle, and inside the second, which is packed 300 pixels to the right.
  expect(pixelOf(atlas, 20, 10)).toEqual([255, 0, 0, 255]);
  expect(pixelOf(atlas, 300 + WIDTH_PX - 20, HEIGHT_PX - 10)).toEqual([255, 0, 0, 255]);
  // Between the two, where no piece is.
  expect(pixelOf(atlas, 250, 10)).toEqual([0, 0, 0, 0]);

  kit.Free(filler);
  atlas.delete();
});
