import { describe, expect, test } from 'bun:test';
import {
  createBloom,
  createChromaticAberration,
  createCrt,
  createGrayscaleFlash,
  createVignette,
} from '../src/effect.js';

describe('effect factories', () => {
  test('vignette has sensible defaults', () => {
    const e = createVignette();
    expect(e.id).toBe('vignette');
    expect(e.enabled).toBe(true);
    expect(e.uniforms).toEqual({ kind: 'vignette', intensity: 0.4, radius: 0.8, color: [0, 0, 0] });
  });

  test('grayscale-flash defaults to 0 intensity (off)', () => {
    const e = createGrayscaleFlash();
    expect(e.uniforms).toEqual({ kind: 'grayscale-flash', intensity: 0 });
  });

  test('chromatic-aberration has small default amount', () => {
    const e = createChromaticAberration();
    expect(e.uniforms).toEqual({ kind: 'chromatic-aberration', amount: 0.005 });
  });

  test('crt exposes scanline + curvature', () => {
    const e = createCrt();
    expect(e.uniforms).toEqual({ kind: 'crt', scanlineIntensity: 0.25, curvature: 0.12 });
  });

  test('bloom exposes threshold + intensity', () => {
    const e = createBloom('custom-bloom', { threshold: 0.5, intensity: 1.2 });
    expect(e.id).toBe('custom-bloom');
    expect(e.uniforms).toEqual({ kind: 'bloom', threshold: 0.5, intensity: 1.2 });
  });
});
