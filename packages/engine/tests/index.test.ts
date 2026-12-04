import { describe, expect, it, mock } from 'bun:test';
import type { Body, World } from '@flare-engine/dynamics';
import type { CompiledShader, SkImageLike } from '@flare-engine/postfx';
import type { GameConfig } from '@flare-engine/react';
import type {
  DynamicsBody,
  DynamicsWorld,
  GameViewConfig,
  PostFxCompiledShader,
  PostFxSkImageLike,
} from '../src/index.js';

// The main entry pulls in @flare-engine/react, whose module scope needs the
// native peers. They cannot load outside React Native, so they are stubbed with
// exactly the names @flare-engine/react imports; react itself is the real one.
// Nothing under @flare-engine/* is mocked — those are what this file measures.
mock.module('react-native', () => ({
  Dimensions: { addEventListener: () => ({ remove: () => {} }) },
  PixelRatio: { get: () => 1 },
  Platform: { OS: 'ios' },
  StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
  View: 'View',
}));
mock.module('react-native-reanimated', () => ({
  useSharedValue: (value: unknown) => ({ value }),
}));
mock.module('react-native-safe-area-context', () => ({
  SafeAreaInsetsContext: 'SafeAreaInsetsContext',
}));
mock.module('react-native-worklets', () => ({
  scheduleOnUI: () => {},
}));
mock.module('@shopify/react-native-skia', () => ({
  Canvas: 'Canvas',
  FilterMode: {},
  Image: 'Image',
  ImageShader: 'ImageShader',
  MipmapMode: {},
  Rect: 'Rect',
  RuntimeShader: 'RuntimeShader',
  Shader: 'Shader',
  Skia: {},
  useCanvasRef: () => ({ current: null }),
}));

type Exports = Record<string, unknown>;

// Imported after the mock.module registrations above.
const index: Exports = await import('../src/index.js');
const headless: Exports = await import('../src/headless.js');
const dynamics: Exports = await import('@flare-engine/dynamics');
const postfx: Exports = await import('@flare-engine/postfx');
const react: Exports = await import('@flare-engine/react');

// The curated subsets, written out from the three explicit export lists in
// src/index.ts. Type-only exports have no runtime name and are not listed.
const DYNAMICS_NAMES = ['addBody', 'createBody', 'createWorld', 'step'];

const POSTFX_NAMES = [
  'BLOOM_SKSL',
  'CHROMATIC_ABERRATION_SKSL',
  'COLOR_GRADING_LUT_SKSL',
  'COMPOSITE_SKSL',
  'CRT_SKSL',
  'EffectChain',
  'GOD_RAYS_SKSL',
  'GRAYSCALE_FLASH_SKSL',
  'VIGNETTE_SKSL',
  'WEATHER_CLOUDS_SKSL',
  'WEATHER_DARK_VIGNETTE_SKSL',
  'WEATHER_RAIN_SKSL',
  'WEATHER_SUN_SHAFT_SKSL',
  'createBloom',
  'createChromaticAberration',
  'createColorGradingLut',
  'createCrt',
  'createGodRays',
  'createGrayscaleFlash',
  'createNeutralLutBytes',
  'createPostFxComposite',
  'createPostFxController',
  'createPostFxRuntime',
  'createVignette',
  'createWeatherClouds',
  'createWeatherDarkVignette',
  'createWeatherRain',
  'createWeatherSunShaft',
];

const REACT_NAMES = [
  'GameContext',
  'GameView',
  'LoadingScreen',
  'SafeAreaContext',
  'VirtualButton',
  'VirtualJoystick',
  'createSkiaFrameRenderer',
  'renderShapesToImage',
  'skiaAtlasModule',
  'useCountUp',
  'useEntity',
  'useGame',
  'useGameLoop',
  'useOverlayFade',
  'useSafeArea',
  'useSignalState',
];

describe('engine main entry', () => {
  // The headless half is `export *` over 14 packages — several hundred names
  // that belong to those packages' own contracts, so it is held by relation to
  // ../src/headless.js rather than by a second literal copy. What index.ts adds
  // on top is hand-curated, and that part is pinned name by name.
  it('exports the headless names plus exactly the curated dynamics, postfx and react names', () => {
    const headlessNames = Object.keys(headless);
    expect(headlessNames).toContain('createGame');
    expect(headlessNames).toContain('createTier2Wiring');
    const expected = new Set([
      ...headlessNames,
      ...DYNAMICS_NAMES,
      ...POSTFX_NAMES,
      ...REACT_NAMES,
    ]);
    expect(Object.keys(index).sort()).toEqual([...expected].sort());
  });

  // `step` is the one name both halves claim: headless has the @flare-engine/math
  // easing through `export *`, and index.ts's explicit dynamics export of the
  // same name takes precedence over it. Every other headless name passes through.
  it('rebinds no headless name except step, which is the dynamics one', () => {
    const rebound = Object.keys(headless).filter((name) => index[name] !== headless[name]);
    expect(rebound).toEqual(['step']);
  });

  it.each([
    ['@flare-engine/dynamics', dynamics, DYNAMICS_NAMES],
    ['@flare-engine/postfx', postfx, POSTFX_NAMES],
    ['@flare-engine/react', react, REACT_NAMES],
  ] as const)('binds each curated name to the %s export of that name', (_pkg, leaf, names) => {
    // The leaf must really have the name: undefined === undefined is not identity.
    expect(names.filter((name) => !Object.hasOwn(leaf, name))).toEqual([]);
    expect(names.filter((name) => index[name] !== leaf[name])).toEqual([]);
  });
});

// The five renames in src/index.ts are all type-only (each dodges a name the
// headless set already uses), so they have no runtime value to compare. This is
// checked by `bun run typecheck:tests`: a rename pointed at a different type
// makes its slot `false` and the `true` below stops compiling.
type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

export const ALIASES_MATCH_THEIR_LEAF_TYPES: [
  Same<DynamicsBody, Body>,
  Same<DynamicsWorld, World>,
  Same<PostFxCompiledShader, CompiledShader>,
  Same<PostFxSkImageLike, SkImageLike>,
  Same<GameViewConfig, GameConfig>,
] = [true, true, true, true, true];
