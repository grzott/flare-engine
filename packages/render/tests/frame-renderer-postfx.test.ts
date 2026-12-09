/**
 * The frame renderer's post-processing surface: `compilePostFxPasses` hands
 * back the runtime's compiled passes, `buildPostFxPasses` turns them into
 * named-uniform descriptors, and both resolve a null runtime or chain from
 * `setPostFxBinding`.
 */
import { describe, expect, it } from 'bun:test';
import type {
  FrameRenderer,
  FrameRendererCompiledPass,
  FrameRendererPostFxChain,
  FrameRendererPostFxRuntime,
} from '../src/frame-renderer.js';
import { createFrameRenderer } from '../src/frame-renderer.js';
import { makeRecordingSkia } from './support/recording-skia.js';

type UniformDecl = { name: string; columns: number; rows: number };

/** A shader that reflects `decls`, laid out back to back from slot 0. */
function makeShader(decls: UniformDecl[]): FrameRendererCompiledPass['shader'] {
  const slots: number[] = [];
  let next = 0;
  for (const decl of decls) {
    slots.push(next);
    next += decl.columns * decl.rows;
  }
  return {
    getUniformCount: () => decls.length,
    getUniformName: (i) => decls[i]?.name ?? '',
    getUniform: (i) => ({
      columns: decls[i]?.columns ?? 1,
      rows: decls[i]?.rows ?? 1,
      slot: slots[i] ?? 0,
    }),
    makeShaderWithChildren: () => ({}),
  };
}

function makePass(
  id: string,
  decls: UniformDecl[],
  values: number[],
  children: readonly unknown[] = [],
): FrameRendererCompiledPass {
  return { id, shader: makeShader(decls), uniforms: new Float32Array(values), children };
}

const SCALAR_X: UniformDecl[] = [{ name: 'x', columns: 1, rows: 1 }];

function makeChain(): FrameRendererPostFxChain {
  return { enabled: () => [] };
}

function runtimeOf(passes: readonly FrameRendererCompiledPass[]): FrameRendererPostFxRuntime {
  return { supported: true, buildPass: () => passes };
}

/** A renderer inside a frame begun at `width` × `height`. */
function beginFrame(width = 800, height = 600, pixelDensity = 1): FrameRenderer {
  const renderer = createFrameRenderer(makeRecordingSkia().module);
  renderer.beginFrame(width, height, 0, pixelDensity);
  return renderer;
}

/** What a float reads back as from the passes' Float32Array uniforms. */
const f = Math.fround;

describe('frame renderer — buildPostFxPasses', () => {
  it('returns [] when runtime is null', () => {
    expect(beginFrame().buildPostFxPasses(null, makeChain(), 800, 600)).toEqual([]);
  });

  it('returns [] when runtime.supported is false', () => {
    const runtime: FrameRendererPostFxRuntime = { supported: false, buildPass: () => [] };
    expect(beginFrame().buildPostFxPasses(runtime, makeChain(), 800, 600)).toEqual([]);
  });

  it('returns [] when runtime.buildPass is undefined', () => {
    const runtime: FrameRendererPostFxRuntime = { supported: true };
    expect(beginFrame().buildPostFxPasses(runtime, makeChain(), 800, 600)).toEqual([]);
  });

  it('returns [] when chain is null and nothing is bound', () => {
    expect(beginFrame().buildPostFxPasses(runtimeOf([]), null, 800, 600)).toEqual([]);
  });

  it('returns [] when buildPass returns no passes', () => {
    expect(beginFrame().buildPostFxPasses(runtimeOf([]), makeChain(), 800, 600)).toEqual([]);
  });

  it("a descriptor carries the pass's id, its shader as source, its named uniforms and its children", () => {
    const lut = { lut: true };
    const pass = makePass('composite', [{ name: 'intensity', columns: 1, rows: 1 }], [0.5], [lut]);
    const result = beginFrame().buildPostFxPasses(runtimeOf([pass]), makeChain(), 800, 600);
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('composite');
    expect(result[0]?.source).toBe(pass.shader);
    expect(result[0]?.uniforms).toEqual({ intensity: 0.5 });
    expect(result[0]?.children).toHaveLength(1);
    expect(result[0]?.children[0]).toBe(lut);
  });

  it('a scalar uniform maps its name to a number', () => {
    const pass = makePass(
      'p',
      [
        { name: 'a', columns: 1, rows: 1 },
        { name: 'b', columns: 1, rows: 1 },
      ],
      [1, 2],
    );
    const [desc] = beginFrame().buildPostFxPasses(runtimeOf([pass]), makeChain(), 800, 600);
    expect(desc?.uniforms).toEqual({ a: 1, b: 2 });
  });

  it('a vector uniform maps its name to a number[] of columns × rows values', () => {
    const pass = makePass('p', [{ name: 'color', columns: 3, rows: 1 }], [0.1, 0.2, 0.3]);
    const [desc] = beginFrame().buildPostFxPasses(runtimeOf([pass]), makeChain(), 800, 600);
    expect(desc?.uniforms).toEqual({ color: [f(0.1), f(0.2), f(0.3)] });
  });

  it('mixed scalar and vector uniforms are each read from their own slot', () => {
    // The vector sits after a scalar and a scalar sits after the vector, with
    // every value distinct, so each uniform's slot differs from both 0 and its
    // own index: vignetteColor is index 1 at slot 1, vignetteSoftness index 2 at slot 4.
    const pass = makePass(
      'composite',
      [
        { name: 'vignetteIntensity', columns: 1, rows: 1 },
        { name: 'vignetteColor', columns: 3, rows: 1 },
        { name: 'vignetteSoftness', columns: 1, rows: 1 },
      ],
      [0.35, 0.1, 0.2, 0.3, 0.9],
    );
    const [desc] = beginFrame().buildPostFxPasses(runtimeOf([pass]), makeChain(), 800, 600);
    expect(desc?.uniforms).toEqual({
      vignetteIntensity: f(0.35),
      vignetteColor: [f(0.1), f(0.2), f(0.3)],
      vignetteSoftness: f(0.9),
    });
  });

  it('uses the bound runtime and chain when both args are null', () => {
    const renderer = beginFrame();
    renderer.setPostFxBinding(runtimeOf([makePass('p', SCALAR_X, [1])]), makeChain());
    const result = renderer.buildPostFxPasses(null, null, 800, 600);
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('p');
  });

  it('beginFrame clears the binding, so the next frame returns no stale passes', () => {
    const renderer = beginFrame();
    renderer.setPostFxBinding(runtimeOf([makePass('p', SCALAR_X, [1])]), makeChain());
    renderer.endFrame();
    renderer.beginFrame(800, 600);
    expect(renderer.buildPostFxPasses(null, null, 800, 600)).toEqual([]);
  });

  it('descriptors keep the order of the compiled passes', () => {
    const passes = [makePass('bloom', SCALAR_X, [1]), makePass('vignette', SCALAR_X, [2])];
    const result = beginFrame().buildPostFxPasses(runtimeOf(passes), makeChain(), 800, 600);
    expect(result.map((desc) => desc.id)).toEqual(['bloom', 'vignette']);
  });

  it('forwards the width and height it is given to buildPass, whatever the frame pixelDensity', () => {
    // The frame records at 800×1200 physical; the arguments are logical.
    const renderer = beginFrame(400, 600, 2);
    const sizes: [number, number][] = [];
    const runtime: FrameRendererPostFxRuntime = {
      supported: true,
      buildPass: (_chain, w, h) => {
        sizes.push([w, h]);
        return [];
      },
    };
    renderer.buildPostFxPasses(runtime, makeChain(), 400, 600);
    expect(sizes).toEqual([[400, 600]]);
  });
});

describe('frame renderer — hasPostFxBinding', () => {
  it('is false when nothing has been bound', () => {
    expect(beginFrame().hasPostFxBinding()).toBe(false);
  });

  it('is false when a runtime is bound but the chain is null', () => {
    const renderer = beginFrame();
    renderer.setPostFxBinding(runtimeOf([]), null);
    expect(renderer.hasPostFxBinding()).toBe(false);
  });

  it('is false when a chain is bound but runtime.supported is false', () => {
    const renderer = beginFrame();
    renderer.setPostFxBinding({ supported: false, buildPass: () => [] }, makeChain());
    expect(renderer.hasPostFxBinding()).toBe(false);
  });

  it('is false when runtime and chain are bound but buildPass is absent', () => {
    const renderer = beginFrame();
    renderer.setPostFxBinding({ supported: true }, makeChain());
    expect(renderer.hasPostFxBinding()).toBe(false);
  });

  it('is true when a supported runtime with buildPass and a chain are both bound', () => {
    const renderer = beginFrame();
    renderer.setPostFxBinding(runtimeOf([]), makeChain());
    expect(renderer.hasPostFxBinding()).toBe(true);
  });

  it('does not call runtime.buildPass — building would throw on web', () => {
    const renderer = beginFrame();
    const runtime: FrameRendererPostFxRuntime = {
      supported: true,
      buildPass: (): never => {
        throw new Error('buildPass must not be called');
      },
    };
    renderer.setPostFxBinding(runtime, makeChain());
    expect(renderer.hasPostFxBinding()).toBe(true);
  });
});

// The result is rt.buildPass's array itself (packed Float32Array uniforms),
// not the named-uniform descriptors.
describe('frame renderer — compilePostFxPasses', () => {
  it("returns buildPass's array itself, the passes and their Float32Array uniforms untouched", () => {
    const pass = makePass('composite', [{ name: 'i', columns: 1, rows: 1 }], [0.5]);
    const built = [pass];
    const result = beginFrame().compilePostFxPasses(runtimeOf(built), makeChain(), 800, 600);
    expect(result).toBe(built);
    expect(result[0]).toBe(pass);
    expect(result[0]?.uniforms).toBeInstanceOf(Float32Array);
    expect(result[0]?.uniforms[0]).toBe(0.5);
  });

  it('returns [] when runtime is null', () => {
    expect(beginFrame().compilePostFxPasses(null, makeChain(), 800, 600)).toEqual([]);
  });

  it('returns [] when runtime.supported is false', () => {
    const runtime: FrameRendererPostFxRuntime = {
      supported: false,
      buildPass: () => [makePass('p', SCALAR_X, [1])],
    };
    expect(beginFrame().compilePostFxPasses(runtime, makeChain(), 800, 600)).toEqual([]);
  });

  it('returns [] when runtime.buildPass is undefined', () => {
    const runtime: FrameRendererPostFxRuntime = { supported: true };
    expect(beginFrame().compilePostFxPasses(runtime, makeChain(), 800, 600)).toEqual([]);
  });

  it('returns [] when chain is null and nothing is bound', () => {
    const runtime = runtimeOf([makePass('p', SCALAR_X, [1])]);
    expect(beginFrame().compilePostFxPasses(runtime, null, 800, 600)).toEqual([]);
  });

  it('uses the bound runtime and chain when both args are null', () => {
    const renderer = beginFrame();
    const built = [makePass('p', SCALAR_X, [1])];
    const chain = makeChain();
    const seenChains: unknown[] = [];
    const runtime: FrameRendererPostFxRuntime = {
      supported: true,
      buildPass: (ch) => {
        seenChains.push(ch);
        return built;
      },
    };
    renderer.setPostFxBinding(runtime, chain);
    expect(renderer.compilePostFxPasses(null, null, 800, 600)).toBe(built);
    expect(seenChains).toEqual([chain]);
  });

  it('forwards the width and height to buildPass as given (physical pixels on web)', () => {
    const renderer = beginFrame(400, 600, 2);
    const sizes: [number, number][] = [];
    const runtime: FrameRendererPostFxRuntime = {
      supported: true,
      buildPass: (_chain, w, h) => {
        sizes.push([w, h]);
        return [];
      },
    };
    renderer.compilePostFxPasses(runtime, makeChain(), 800, 1200);
    expect(sizes).toEqual([[800, 1200]]);
  });

  it('buildPostFxPasses derives its descriptors from the same compiled passes', () => {
    const renderer = beginFrame();
    const runtime = runtimeOf([makePass('p', SCALAR_X, [7])]);
    const compiled = renderer.compilePostFxPasses(runtime, makeChain(), 800, 600);
    const [desc] = renderer.buildPostFxPasses(runtime, makeChain(), 800, 600);
    expect(desc?.source).toBe(compiled[0]?.shader);
    expect(desc?.uniforms).toEqual({ x: 7 });
  });
});
