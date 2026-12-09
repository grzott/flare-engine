import { beforeEach, describe, expect, it } from 'bun:test';
import { findByType, flatChildren, installGameViewMocks } from './support/game-view-mocks.js';

const rig = await installGameViewMocks();

interface TestPass {
  id: string;
  source: object;
  uniforms: Record<string, number | readonly number[]>;
  children: readonly unknown[];
}

function makePass(
  id: string,
  source: object,
  uniforms: Record<string, number | readonly number[]> = {},
  children: readonly unknown[] = [],
): TestPass {
  return { id, source, uniforms, children };
}

// ---------------------------------------------------------------------------
// Per-frame postfx pass churn — the setPasses gate.
// Each tick pulls a fresh chain from env.buildPasses. run.setArgs.passes holds
// what the passes-state setter was handed, so an unchanged or empty chain must
// leave it alone after the first push.
// ---------------------------------------------------------------------------

describe('GameView — postfx pass gate (per-frame churn)', () => {
  // The native block only builds passes while a chain is bound.
  beforeEach(() => {
    rig.env.hasPostFxBinding = true;
  });

  it('unchanged non-empty chain: setPasses fires once across frames', () => {
    const shader = {};
    // Fresh array + fresh pass/uniform objects each frame — proves the gate is
    // structural, not reference identity.
    rig.env.buildPasses = () => [makePass('flash', shader, { intensity: 1 })];
    rig.mount();
    rig.tick();
    rig.tick();
    rig.tick();
    expect(rig.run.setArgs.passes).toHaveLength(1);
    rig.unmount();
  });

  it('empty chain: setPasses never fires', () => {
    rig.env.buildPasses = () => [];
    rig.mount();
    rig.tick();
    rig.tick();
    rig.tick();
    expect(rig.run.setArgs.passes).toHaveLength(0);
    rig.unmount();
  });

  it('changed uniform with constant id+source propagates (hit-flash decay guard)', () => {
    // Same pass id + same shader ref, only the intensity uniform animates —
    // exactly the flash-decay / timed-trigger shape. An id+source-only signature
    // would freeze here (count stuck at 1); uniforms must be part of the gate.
    const shader = {};
    let intensity = 1;
    rig.env.buildPasses = () => [makePass('flash', shader, { intensity })];
    rig.mount();
    rig.tick(); // empty -> [flash@1] : 1
    intensity = 0.5;
    rig.tick(); // uniform changed : 2
    intensity = 0;
    rig.tick(); // uniform changed : 3
    expect(rig.run.setArgs.passes).toHaveLength(3);
    rig.unmount();
  });

  it('changed vector uniform propagates; a structurally identical vector does not', () => {
    const shader = {};
    let color: readonly number[] = [1, 0, 0];
    rig.env.buildPasses = () => [makePass('vignette', shader, { color })];
    rig.mount();
    rig.tick(); // empty -> [vignette] : 1
    color = [1, 0, 0]; // new array ref, identical elements
    rig.tick(); // no change : 1
    color = [0, 1, 0]; // one element differs
    rig.tick(); // change : 2
    expect(rig.run.setArgs.passes).toHaveLength(2);
    rig.unmount();
  });

  it('changed shader source ref propagates (shader recompile)', () => {
    let shader: object = {};
    rig.env.buildPasses = () => [makePass('x', shader, { a: 1 })];
    rig.mount();
    rig.tick(); // 1
    shader = {}; // new compiled-effect ref, same id + uniforms
    rig.tick(); // 2
    expect(rig.run.setArgs.passes).toHaveLength(2);
    rig.unmount();
  });

  it('changed pass id propagates', () => {
    const shader = {};
    let id = 'a';
    rig.env.buildPasses = () => [makePass(id, shader, {})];
    rig.mount();
    rig.tick(); // 1
    id = 'b';
    rig.tick(); // 2
    expect(rig.run.setArgs.passes).toHaveLength(2);
    rig.unmount();
  });

  it('length transitions both directions propagate; steady stretches are silent', () => {
    const shader = {};
    let has = false;
    rig.env.buildPasses = () => (has ? [makePass('x', shader, { a: 1 })] : []);
    rig.mount();
    rig.tick(); // empty -> empty : 0
    has = true;
    rig.tick(); // empty -> [x] : 1
    rig.tick(); // [x] -> [x] : 1
    has = false;
    rig.tick(); // [x] -> empty : 2
    rig.tick(); // empty -> empty : 2
    expect(rig.run.setArgs.passes).toHaveLength(2);
    rig.unmount();
  });

  it('a second pass appended (length grows) propagates', () => {
    const a = {};
    const b = {};
    let two = false;
    rig.env.buildPasses = () =>
      two ? [makePass('a', a, {}), makePass('b', b, {})] : [makePass('a', a, {})];
    rig.mount();
    rig.tick(); // 1
    two = true;
    rig.tick(); // length 1 -> 2 : 2
    rig.tick(); // unchanged : 2
    expect(rig.run.setArgs.passes).toHaveLength(2);
    rig.unmount();
  });

  it('setPasses is handed the chain the bridge built, with its current uniforms', () => {
    // Guards a value-level regression that keeps the count identical but pushes
    // the wrong array (e.g. setPasses(EMPTY_PASSES) instead of the built chain).
    const shader = {};
    let intensity = 1;
    rig.env.buildPasses = () => [makePass('flash', shader, { intensity })];
    rig.mount();
    rig.tick();
    const first = rig.run.setArgs.passes.at(-1) as readonly TestPass[];
    expect(first).toHaveLength(1);
    expect(first[0]?.id).toBe('flash');
    expect(first[0]?.source).toBe(shader);
    expect(first[0]?.uniforms.intensity).toBe(1);
    intensity = 0.5;
    rig.tick();
    const second = rig.run.setArgs.passes.at(-1) as readonly TestPass[];
    expect(second[0]?.uniforms.intensity).toBe(0.5);
    rig.unmount();
  });

  it('collapses an empty chain to one stable reference (not a fresh [] each frame)', () => {
    // The collapse frame must push the shared EMPTY_PASSES constant, so two
    // independent clears push the *same* reference — a fresh [] would differ.
    const shader = {};
    let has = true;
    rig.env.buildPasses = () => (has ? [makePass('x', shader, {})] : []);
    rig.mount();
    rig.tick(); // -> [x]
    has = false;
    rig.tick(); // -> empty
    const firstEmpty = rig.run.setArgs.passes.at(-1);
    expect(firstEmpty).toHaveLength(0);
    has = true;
    rig.tick(); // -> [x]
    has = false;
    rig.tick(); // -> empty again
    expect(rig.run.setArgs.passes).toHaveLength(4);
    expect(rig.run.setArgs.passes.at(-1)).toBe(firstEmpty);
    rig.unmount();
  });

  it('child-image list is part of the signature: identical is silent, changed ref or length fires', () => {
    // Exercises sameChildren in all three branches. A sameChildren that ignores
    // refs (or always returns true) would miss the ref/length changes below.
    const shader = {};
    const imgA = {};
    let children: readonly unknown[] = [imgA];
    rig.env.buildPasses = () => [makePass('lut', shader, { a: 1 }, children)];
    rig.mount();
    rig.tick(); // empty -> [lut] : 1
    children = [imgA]; // new array ref, identical member
    rig.tick(); // : 1
    children = [{}]; // member ref changed
    rig.tick(); // : 2
    children = [imgA, {}]; // length changed
    rig.tick(); // : 3
    expect(rig.run.setArgs.passes).toHaveLength(3);
    rig.unmount();
  });
});

// ---------------------------------------------------------------------------
// The native block is gated on hasPostFxBinding(), the guard the web branch
// also uses, so a postfx-free GameView does not ask the bridge for a descriptor
// list every frame just to compare it against the empty chain.
// ---------------------------------------------------------------------------

describe('GameView — native postfx binding guard', () => {
  it('native, no binding: buildPostFxPasses is never called from onPreRender', () => {
    rig.env.platformOS = 'ios';
    rig.env.hasPostFxBinding = false;
    rig.mount();
    const camera = rig.run.camera!;
    camera.viewportWidth = 320;
    camera.viewportHeight = 240;

    rig.tick();
    rig.tick();
    rig.tick();

    expect(rig.run.buildPassesCalls).toBe(0);
    expect(rig.run.setArgs.passes).toHaveLength(0);
    rig.unmount();
  });

  it('native, binding: buildPostFxPasses is called once per frame', () => {
    rig.env.platformOS = 'ios';
    rig.env.hasPostFxBinding = true;
    rig.env.buildPasses = () => [makePass('flash', {}, { intensity: 1 })];
    rig.mount();

    rig.tick();
    rig.tick();
    rig.tick();

    expect(rig.run.buildPassesCalls).toBe(3);
    rig.unmount();
  });

  it('native, binding removed after being bound: passes clear once, then stay silent', () => {
    rig.env.platformOS = 'ios';
    rig.env.hasPostFxBinding = true;
    const shader = {};
    rig.env.buildPasses = () => [makePass('flash', shader, { intensity: 1 })];
    rig.mount();
    rig.tick(); // empty -> [flash] : 1
    expect(rig.run.setArgs.passes).toHaveLength(1);
    expect(rig.run.setArgs.passes.at(-1)).toHaveLength(1);

    rig.env.hasPostFxBinding = false;
    rig.tick(); // [flash] -> empty : 2
    expect(rig.run.setArgs.passes).toHaveLength(2);
    expect(rig.run.setArgs.passes.at(-1)).toHaveLength(0);
    const firstEmpty = rig.run.setArgs.passes.at(-1);
    rig.tick(); // empty -> empty : 2
    rig.tick();
    expect(rig.run.setArgs.passes).toHaveLength(2);
    expect(rig.run.buildPassesCalls).toBe(1);

    rig.env.hasPostFxBinding = true;
    rig.tick(); // empty -> [flash] : 3
    expect(rig.run.setArgs.passes).toHaveLength(3);
    expect(rig.run.setArgs.passes.at(-1)).toHaveLength(1);
    rig.env.hasPostFxBinding = false;
    rig.tick(); // [flash] -> the same stable empty reference : 4
    expect(rig.run.setArgs.passes).toHaveLength(4);
    expect(rig.run.setArgs.passes.at(-1)).toBe(firstEmpty);
    rig.unmount();
  });
});

// ---------------------------------------------------------------------------
// Postfx on web runs imperatively inside the scene capture.
//
// RN-Skia's declarative shader nodes cannot run on web (Skia.RuntimeShaderBuilder
// and ImageFilter.MakeRuntimeShaderWithChildren both throw "Not implemented on
// React Native Web"). GameView compiles the bound chain at physical pixels
// (w*pd × h*pd — the surface's size, the space the pass rect is drawn in) and
// hands it to the capture, whose compositor draws each pass in place over the
// one offscreen surface before the snapshot. setPasses never fires on web, so
// the tree stays the plain <Image> — the shape proven leak-free.
// ---------------------------------------------------------------------------

interface CompositeShaderCall {
  uniforms: unknown;
  children: unknown[];
}

/** A compiled pass whose shader records what the compositor hands it. The
 *  children array is copied at call time: the compositor reuses and nulls it. */
function makeCompiledPass(
  id: string,
  uniforms: Float32Array,
  children: readonly unknown[] = [],
): { pass: unknown; calls: CompositeShaderCall[] } {
  const calls: CompositeShaderCall[] = [];
  const shader = {
    makeShaderWithChildren: (u: unknown, c: unknown[]) => {
      calls.push({ uniforms: u, children: c.slice() });
      return { kind: 'passShader' };
    },
  };
  return { pass: { id, shader, uniforms, children }, calls };
}

describe('GameView — web postfx composite', () => {
  it('web + binding: composite receives the scene snapshot and the pass list, compiled at physical pixels', () => {
    rig.env.platformOS = 'web';
    rig.env.pixelRatio = 2;
    rig.env.hasPostFxBinding = true;
    const uniforms = new Float32Array([0.5, 800, 1200]);
    const { pass, calls } = makeCompiledPass('flash', uniforms);
    rig.env.compilePasses = () => [pass];
    rig.mount();
    const camera = rig.run.camera!;
    camera.viewportWidth = 400;
    camera.viewportHeight = 600;

    rig.tick();

    expect(rig.run.compilePassesCalls).toEqual([[null, null, 800, 1200]]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.uniforms).toBe(uniforms);
    expect(calls[0]!.children).toHaveLength(1);
    const src = calls[0]!.children[0] as { kind: string; from: { kind: string } };
    expect(src.kind).toBe('srcShader');
    expect(src.from.kind).toBe('snapshot');
    expect(rig.run.makeOffscreenCalls).toEqual([{ width: 800, height: 1200 }]);
    expect(rig.run.drawRectCount).toBe(1);
    expect(rig.run.drawRectLast).toEqual({ x: 0, y: 0, width: 800, height: 1200 });
    expect(rig.run.makeNonTextureImageCount).toBe(1);
    expect(rig.run.sharedValueSetCount).toBe(1);
    expect(rig.run.sharedValueLastSet).not.toBeNull();
    rig.unmount();
  });

  it('web + binding: never warns, never pushes passes, and the tree is the plain <Image> of the scene texture', () => {
    rig.env.platformOS = 'web';
    rig.env.hasPostFxBinding = true;
    rig.env.viewport = { w: 400, h: 600 };
    const { pass } = makeCompiledPass('flash', new Float32Array([1]));
    rig.env.compilePasses = () => [pass];
    rig.env.buildPasses = () => [makePass('flash', {}, { intensity: 1 })];
    const { tree } = rig.mount();
    const camera = rig.run.camera!;
    camera.viewportWidth = 400;
    camera.viewportHeight = 600;

    rig.tick();
    rig.tick();
    rig.tick();

    expect(rig.run.warnings).toHaveLength(0);
    expect(rig.run.setArgs.passes).toHaveLength(0);
    expect(rig.run.drawRectCount).toBe(3);
    const image = findByType(tree, 'Image');
    expect(image).not.toBeNull();
    expect(image!.props.image).toBe(rig.run.sharedValues[0]);
    expect(flatChildren(image!).filter((k) => k.type === 'RuntimeShader')).toHaveLength(0);
    expect(findByType(tree, 'RuntimeShader')).toBeNull();
    expect(findByType(tree, 'Shader')).toBeNull();
    rig.unmount();
  });

  it('web, no binding: compilePostFxPasses is not called, no shader is built, no warn', () => {
    rig.env.platformOS = 'web';
    rig.env.hasPostFxBinding = false;
    const { pass, calls } = makeCompiledPass('flash', new Float32Array([1]));
    rig.env.compilePasses = () => [pass];
    rig.mount();
    const camera = rig.run.camera!;
    camera.viewportWidth = 320;
    camera.viewportHeight = 240;

    rig.tick();
    rig.tick();
    rig.tick();

    expect(rig.run.compilePassesCalls).toHaveLength(0);
    expect(calls).toHaveLength(0);
    expect(rig.run.drawRectCount).toBe(0);
    expect(rig.run.drawPictureCount).toBe(3);
    expect(rig.run.warnings).toHaveLength(0);
    rig.unmount();
  });

  it('web, binding but an empty compiled chain: the capture still happens, nothing is drawn over it', () => {
    rig.env.platformOS = 'web';
    rig.env.hasPostFxBinding = true;
    rig.env.compilePasses = () => [];
    rig.mount();
    const camera = rig.run.camera!;
    camera.viewportWidth = 320;
    camera.viewportHeight = 240;

    rig.tick();

    expect(rig.run.compilePassesCalls).toHaveLength(1);
    expect(rig.run.drawPictureCount).toBe(1);
    expect(rig.run.makeNonTextureImageCount).toBe(1);
    expect(rig.run.sharedValueSetCount).toBe(1);
    expect(rig.run.drawRectCount).toBe(0);
    rig.unmount();
  });

  it('native with a binding: setPasses fires once and the web composite path is never taken', () => {
    rig.env.platformOS = 'ios';
    rig.env.hasPostFxBinding = true;
    const { pass, calls } = makeCompiledPass('flash', new Float32Array([1]));
    rig.env.compilePasses = () => [pass];
    rig.env.buildPasses = () => [makePass('flash', {}, { intensity: 1 })];
    rig.mount();
    const camera = rig.run.camera!;
    camera.viewportWidth = 320;
    camera.viewportHeight = 240;

    rig.tick();

    expect(rig.run.setArgs.passes).toHaveLength(1);
    expect(rig.run.compilePassesCalls).toHaveLength(0);
    expect(calls).toHaveLength(0);
    expect(rig.run.drawRectCount).toBe(0);
    expect(rig.run.warnings).toHaveLength(0);
    rig.unmount();
  });

  it('web: one Paint set to BlendMode.Src backs the compositor and unmount disposes it', () => {
    rig.env.platformOS = 'web';
    rig.env.hasPostFxBinding = true;
    const { pass } = makeCompiledPass('flash', new Float32Array([1]));
    rig.env.compilePasses = () => [pass];
    rig.mount();
    const camera = rig.run.camera!;
    camera.viewportWidth = 320;
    camera.viewportHeight = 240;

    rig.tick();
    rig.tick();
    rig.tick();

    expect(rig.run.paintCount).toBe(1);
    expect(rig.run.paintBlendModes).toEqual([1]);
    expect(rig.run.paintDisposeCount).toBe(0);
    rig.unmount();
    expect(rig.run.paintDisposeCount).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Passes with sampler children bind through a nested <Shader> chain.
//
// RN-Skia's <RuntimeShader> image filter calls MakeRuntimeShader(rtb, null,
// null) — it binds the implicit source only and never consumes child shaders
// (sksg/Recorder/commands/ImageFilters.ts, 2.4.18 and 2.6.0 alike). For a
// two-child effect such as color-grading-lut Skia returns a null filter and
// the frame draws ungraded. GameView therefore renders every pass up to the
// LAST child-bearing one as a paint shader on a <Rect>: nested <Shader>s whose
// children are bound positionally (src first, then each pass.children entry as
// an <ImageShader>), with any later child-free passes kept as <RuntimeShader>
// image filters on the same <Rect>. A chain with no children keeps the
// <Image>{RuntimeShader…}</Image> tree.
//
// The trees are inspected through the element records the mocked jsx runtime
// returns: component identity is the mocked string type, image identity is the
// exact object handed in.
// ---------------------------------------------------------------------------

const LINEAR_NO_MIPMAP = { filter: 1, mipmap: 0 };

describe('GameView — postfx passes with sampler children', () => {
  it('[A, LUT(children), C] renders Rect{ Shader(LUT){ Shader(A){ ImageShader(scene) }, ImageShader(lut) }, RuntimeShader(C) }', () => {
    const srcA = {};
    const srcLut = {};
    const srcC = {};
    const lutImage = {};
    rig.env.viewport = { w: 400, h: 600 };
    rig.env.passes = [
      makePass('a', srcA, { amount: 1 }),
      makePass('lut', srcLut, { intensity: 0.5 }, [lutImage]),
      makePass('c', srcC, { strength: 2 }),
    ];
    const { tree } = rig.mount();
    const sceneImage = rig.run.sharedValues[0];

    // The whole chain is drawn by one Rect covering the viewport, not an Image.
    expect(findByType(tree, 'Image')).toBeNull();
    const rect = findByType(tree, 'Rect');
    expect(rect).not.toBeNull();
    expect(rect!.props.x).toBe(0);
    expect(rect!.props.y).toBe(0);
    expect(rect!.props.width).toBe(400);
    expect(rect!.props.height).toBe(600);

    // Rect children: the paint shader (LUT, the last child-bearing pass) and
    // then C as an image filter — the split leaves C on the rasterizing path.
    const rectKids = flatChildren(rect!);
    expect(rectKids.map((k) => k.type)).toEqual(['Shader', 'RuntimeShader']);
    const lutShader = rectKids[0]!;
    expect(lutShader.props.source).toBe(srcLut);
    expect(lutShader.props.uniforms).toEqual({ intensity: 0.5 });
    const cFilter = rectKids[1]!;
    expect(cFilter.props.source).toBe(srcC);
    expect(cFilter.props.uniforms).toEqual({ strength: 2 });
    expect(cFilter.key).toBe('c');

    // LUT's children, positional: src = pass A's shader, then the LUT image.
    const lutKids = flatChildren(lutShader);
    expect(lutKids.map((k) => k.type)).toEqual(['Shader', 'ImageShader']);
    const aShader = lutKids[0]!;
    expect(aShader.props.source).toBe(srcA);
    expect(aShader.props.uniforms).toEqual({ amount: 1 });
    const lutChild = lutKids[1]!;
    expect(lutChild.props.image).toBe(lutImage);
    expect(lutChild.props.tx).toBe('clamp');
    expect(lutChild.props.ty).toBe('clamp');
    expect(lutChild.props.sampling).toEqual(LINEAR_NO_MIPMAP);

    // A's only child is the scene texture, fitted to the viewport like <Image>.
    const aKids = flatChildren(aShader);
    expect(aKids.map((k) => k.type)).toEqual(['ImageShader']);
    const scene = aKids[0]!;
    expect(scene.props.image).toBe(sceneImage);
    expect(scene.props.fit).toBe('cover');
    expect(scene.props.rect).toEqual({ x: 0, y: 0, width: 400, height: 600 });
    expect(scene.props.tx).toBe('clamp');
    expect(scene.props.ty).toBe('clamp');
    expect(scene.props.sampling).toEqual(LINEAR_NO_MIPMAP);
    rig.unmount();
  });

  it('a chain with no children still renders an Image whose only children are RuntimeShaders', () => {
    const srcA = {};
    const srcB = {};
    rig.env.viewport = { w: 320, h: 240 };
    rig.env.passes = [makePass('a', srcA, { amount: 1 }), makePass('b', srcB, {})];
    const { tree } = rig.mount();

    const image = findByType(tree, 'Image');
    expect(image).not.toBeNull();
    expect(image!.props.image).toBe(rig.run.sharedValues[0]);
    expect(image!.props.fit).toBe('cover');
    expect(image!.props.width).toBe(320);
    expect(image!.props.height).toBe(240);
    const kids = flatChildren(image!);
    expect(kids.map((k) => k.type)).toEqual(['RuntimeShader', 'RuntimeShader']);
    expect(kids[0]!.props.source).toBe(srcA);
    expect(kids[0]!.key).toBe('a');
    expect(kids[1]!.props.source).toBe(srcB);
    expect(kids[1]!.key).toBe('b');
    expect(findByType(tree, 'Rect')).toBeNull();
    expect(findByType(tree, 'Shader')).toBeNull();
    expect(findByType(tree, 'ImageShader')).toBeNull();
    rig.unmount();
  });

  it('a postfx-free tree is one Image of the scene texture, with no Picture node', () => {
    // The scene reaches the canvas only through the shared-value image, never
    // through a per-frame <Picture>.
    rig.env.viewport = { w: 400, h: 600 };
    const { tree } = rig.mount();

    expect(findByType(tree, 'Picture')).toBeNull();
    const canvas = findByType(tree, 'Canvas');
    const kids = flatChildren(canvas!);
    expect(kids.map((k) => k.type)).toEqual(['Image']);
    expect(kids[0]!.props.image).toBe(rig.run.sharedValues[0]);
    expect(flatChildren(kids[0]!)).toHaveLength(0);
    rig.unmount();
  });
});
