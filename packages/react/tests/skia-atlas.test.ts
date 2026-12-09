import { describe, expect, it, mock } from 'bun:test';

// This file runs in its own process, so the mock below is the only one in play.
const mockSkia = {};

mock.module('@shopify/react-native-skia', () => ({
  Skia: mockSkia,
}));

const { skiaAtlasModule } = await import('../src/skia-atlas.js');

// What createProceduralAtlas does with a SkiaAtlasModuleLike is covered in
// packages/assets/tests/procedural-atlas.test.ts.
describe('skiaAtlasModule', () => {
  it("is RN Skia's `Skia` module itself, not a wrapper or a copy", () => {
    expect<unknown>(skiaAtlasModule).toBe(mockSkia);
  });
});
