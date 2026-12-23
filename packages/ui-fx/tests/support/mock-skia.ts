import { mock } from 'bun:test';
import { createElement, type ReactNode, useEffect } from 'react';
import { uniformReflection } from './sksl-uniforms';

type Props = Record<string, unknown> & { children?: ReactNode };

/** A stand-in for an `SkImage`. */
export interface MockImage {
  width(): number;
  height(): number;
  dispose(): void;
  disposed: boolean;
  makeShaderOptions(tx: number, ty: number, filter: number, mipmap: number): MockImageShader;
}

/** What `makeShaderOptions` of a `MockImage` was called with, and on which image. */
export interface MockImageShader {
  image: MockImage;
  tx: number;
  ty: number;
  filter: number;
  mipmap: number;
}

/** A stand-in for an `SkPaint`: what its setters were last given. */
export interface MockPaint {
  antiAlias: boolean;
  shader: MockImageShader | null;
  setAntiAlias(antiAlias: boolean): void;
  setShader(shader: MockImageShader | null): void;
}

interface MockRect {
  x: number;
  y: number;
  width: number;
  height: number;
  setXYWH(x: number, y: number, width: number, height: number): void;
}

interface MockRSXform {
  scos: number;
  ssin: number;
  tx: number;
  ty: number;
  set(scos: number, ssin: number, tx: number, ty: number): void;
}

/** One `Skia.Surface.Make` call and what was drawn into the surface it returned. */
export interface MockSurface {
  width: number;
  height: number;
  draws: { image: MockImage; src: MockRect; dest: MockRect; filter: number; mipmap: number }[];
  flushes: number;
  /** The image `makeImageSnapshot` returned, or `null` before it was called. */
  snapshot: MockImage | null;
  /** How often the surface was disposed of. */
  disposes: number;
}

/** Every node of one mocked component: how often it mounted, and its latest props. */
export interface MockNodes {
  mounts: number;
  unmounts: number;
  props: Props | null;
}

const nodes = (): MockNodes => ({ mounts: 0, unmounts: 0, props: null });

export const createMockImage = (width: number, height: number): MockImage => {
  const image: MockImage = {
    width: () => width,
    height: () => height,
    dispose() {
      image.disposed = true;
    },
    disposed: false,
    makeShaderOptions: (tx, ty, filter, mipmap) => ({ image, tx, ty, filter, mipmap }),
  };
  return image;
};

/** What the tests drive and read. */
export const skia = {
  canvas: nodes(),
  atlas: nodes(),
  image: nodes(),
  group: nodes(),
  vertices: nodes(),
  imageShader: nodes(),
  rect: nodes(),
  shader: nodes(),
  /** The image filter. No effect may mount one: it is not implemented on the web (spec §3.3). */
  runtimeShader: nodes(),
  /** The source of every `Skia.RuntimeEffect.Make` call. */
  effects: [] as string[],
  /**
   * `Skia.RuntimeEffect.Make` fails, as it does for SkSL that does not compile: `true` and
   * `'throw'` make it throw, `'null'` makes it return `null`.
   */
  failEffect: false as boolean | 'throw' | 'null',
  /** The `current` of the ref each `makeImageFromView` call was given. */
  captured: [] as unknown[],
  /** What the next `makeImageFromView` resolves with under `captureResult: 'image'`. */
  nextImage: null as MockImage | null,
  /**
   * How `makeImageFromView` settles: `'image'` resolves with `nextImage`, and rejects when that is
   * `null`; `'null'` resolves with `null`; `'reject'` rejects.
   */
  captureResult: 'image' as 'image' | 'null' | 'reject',
  surfaces: [] as MockSurface[],
  /**
   * The name of the raster surface factory: `Make` on react-native-skia 2, `MakeRaster` on 3. The
   * other name is absent.
   */
  surfaceFactory: 'Make' as 'Make' | 'MakeRaster',
  /** The surface factory fails: `true` returns `null` (v2), `'throws'` throws (v3). */
  failSurface: false as boolean | 'throws',
  /** Every paint `Skia.Paint` made. */
  paints: [] as MockPaint[],
  reset(): void {
    for (const kind of [
      skia.canvas,
      skia.atlas,
      skia.image,
      skia.group,
      skia.vertices,
      skia.imageShader,
      skia.rect,
      skia.shader,
      skia.runtimeShader,
    ]) {
      kind.mounts = 0;
      kind.unmounts = 0;
      kind.props = null;
    }
    skia.captured = [];
    skia.nextImage = null;
    skia.captureResult = 'image';
    skia.surfaces = [];
    skia.surfaceFactory = 'Make';
    skia.failSurface = false;
    skia.paints = [];
    skia.effects = [];
    skia.failEffect = false;
  },
};

const recorded = (kind: MockNodes, tag: string | null, withChildren = false) =>
  function Node(props: Props): ReactNode {
    kind.props = props;
    useEffect(() => {
      kind.mounts++;
      return () => {
        kind.unmounts++;
      };
    }, []);
    if (tag === null) return withChildren ? props.children : null;
    return createElement(tag, { 'data-skia': 'canvas' }, props.children);
  };

const rect = (x: number, y: number, width: number, height: number): MockRect => {
  const made: MockRect = {
    x,
    y,
    width,
    height,
    setXYWH(nx, ny, nw, nh) {
      made.x = nx;
      made.y = ny;
      made.width = nw;
      made.height = nh;
    },
  };
  return made;
};

const rsxform = (scos: number, ssin: number, tx: number, ty: number): MockRSXform => {
  const made: MockRSXform = {
    scos,
    ssin,
    tx,
    ty,
    set(nscos, nssin, ntx, nty) {
      made.scos = nscos;
      made.ssin = nssin;
      made.tx = ntx;
      made.ty = nty;
    },
  };
  return made;
};

/** As RN-Skia's buffers: `size` host objects made once, and rewritten by `modifier` on each read. */
const buffer =
  <T>(initial: () => T) =>
  (size: number, modifier: (item: T, index: number) => void): { readonly value: T[] } => {
    const items = Array.from({ length: size }, initial);
    return {
      get value(): T[] {
        items.forEach(modifier);
        return items;
      },
    };
  };

const makeSurface = (width: number, height: number) => {
  const surface: MockSurface = {
    width,
    height,
    draws: [],
    flushes: 0,
    snapshot: null,
    disposes: 0,
  };
  skia.surfaces.push(surface);
  if (skia.failSurface === 'throws') throw new Error('mock-skia: no surface');
  if (skia.failSurface) return null;
  return {
    getCanvas: () => ({
      drawImageRectOptions(
        image: MockImage,
        src: MockRect,
        dest: MockRect,
        filter: number,
        mipmap: number,
      ): void {
        surface.draws.push({ image, src, dest, filter, mipmap });
      },
    }),
    flush(): void {
      surface.flushes++;
    },
    makeImageSnapshot(): MockImage {
      surface.snapshot = createMockImage(width, height);
      return surface.snapshot;
    },
    dispose(): void {
      surface.disposes++;
    },
  };
};

const skiaModule = {
  Canvas: recorded(skia.canvas, 'div'),
  Atlas: recorded(skia.atlas, null),
  Image: recorded(skia.image, null),
  Group: recorded(skia.group, null, true),
  Vertices: recorded(skia.vertices, null, true),
  ImageShader: recorded(skia.imageShader, null),
  Rect: recorded(skia.rect, null, true),
  Shader: recorded(skia.shader, null, true),
  RuntimeShader: recorded(skia.runtimeShader, null, true),
  FilterMode: { Nearest: 0, Linear: 1 },
  MipmapMode: { None: 0, Nearest: 1, Linear: 2 },
  TileMode: { Clamp: 0, Repeat: 1, Mirror: 2, Decal: 3 },
  useRSXformBuffer: buffer(() => rsxform(1, 0, 0, 0)),
  useRectBuffer: buffer(() => rect(0, 0, 0, 0)),
  useColorBuffer: buffer(() => new Float32Array([0, 0, 0, 1])),
  makeImageFromView(ref: { current: unknown }): Promise<MockImage | null> {
    skia.captured.push(ref.current);
    if (skia.captureResult === 'null') return Promise.resolve(null);
    const image = skia.nextImage;
    return image === null || skia.captureResult === 'reject'
      ? Promise.reject(new Error('mock-skia: the capture failed'))
      : Promise.resolve(image);
  },
  Skia: {
    XYWHRect: rect,
    RSXform: rsxform,
    Paint(): MockPaint {
      const paint: MockPaint = {
        antiAlias: false,
        shader: null,
        setAntiAlias(antiAlias) {
          paint.antiAlias = antiAlias;
        },
        setShader(shader) {
          paint.shader = shader;
        },
      };
      skia.paints.push(paint);
      return paint;
    },
    RuntimeEffect: {
      Make(source: string): { source: string } | null {
        skia.effects.push(source);
        if (skia.failEffect === 'null') return null;
        if (skia.failEffect !== false) throw new Error('mock-skia: the SkSL did not compile');
        // The reflection sits on the prototype, so the effect still equals `{ source }`.
        const effect: { source: string } = Object.create(uniformReflection(source));
        effect.source = source;
        return effect;
      },
    },
    Surface: {
      get Make() {
        return skia.surfaceFactory === 'Make' ? makeSurface : undefined;
      },
      get MakeRaster() {
        return skia.surfaceFactory === 'MakeRaster' ? makeSurface : undefined;
      },
    },
  },
};

/**
 * Replaces `@shopify/react-native-skia`. Call it before importing the module under test.
 *
 * `Canvas` renders a `div` around its children, and `Group`, `Vertices`, `Rect`, `Shader` and
 * `RuntimeShader` render their children alone; `Atlas`, `Image` and `ImageShader` render nothing.
 * Each records its mounts and its latest props. `makeImageFromView` settles as
 * `skia.captureResult` says, `Skia.Surface.Make` records what is drawn into the surface it
 * returns and how often it is disposed of, `Skia.RuntimeEffect.Make` records the SkSL it is
 * given and reports the uniforms it declares, and `Skia.Paint` records the paints it makes.
 */
export const installSkiaMock = (): typeof skia => {
  mock.module('@shopify/react-native-skia', () => skiaModule);
  return skia;
};
