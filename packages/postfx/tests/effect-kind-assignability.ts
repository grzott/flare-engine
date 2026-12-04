/**
 * Type-level probe, not a bun test. Checked by the root `bun run typecheck:tests`.
 *
 * `EffectKind` must be exactly these twelve literals: a kind added to or
 * dropped from the union makes the record below fail to compile. A plain `{}`
 * must stay assignable to `SkImageLike`, so a host image needs no cast.
 */
import type { EffectKind } from '../src/effect.js';
import type { SkImageLike } from '../src/runtime.js';

export const everyEffectKind: Record<EffectKind, true> = {
  vignette: true,
  'grayscale-flash': true,
  'chromatic-aberration': true,
  crt: true,
  bloom: true,
  'god-rays': true,
  'color-grading-lut': true,
  'weather-rain': true,
  'weather-sun-shaft': true,
  'weather-dark-vignette': true,
  'weather-clouds': true,
  composite: true,
};

export const plainObjectImage: SkImageLike = {};
