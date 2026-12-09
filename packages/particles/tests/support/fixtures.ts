import type { ParticleBatchLike } from '../../src/draw-particles.js';
import type { Particle, ParticlePool } from '../../src/particle-pool.js';

/** One `drawRaw` call: the arguments by name, plus how many were actually passed. */
export interface RecordedDraw {
  argCount: number;
  image: unknown;
  srcX: number;
  srcY: number;
  srcW: number;
  srcH: number;
  dstX: number;
  dstY: number;
  dstW: number;
  dstH: number;
  effect: unknown;
  anchorX: number | undefined;
  anchorY: number | undefined;
  alpha: number | undefined;
  rotation: number | undefined;
  stretch: boolean | undefined;
  blend: 'normal' | 'additive' | undefined;
  flipX: boolean | undefined;
  flipY: boolean | undefined;
  color: number | undefined;
}

/** A batch double that takes the full `SpriteBatch.drawRaw` parameter list and records it. */
export function fakeBatch(): ParticleBatchLike & { readonly calls: RecordedDraw[] } {
  const calls: RecordedDraw[] = [];
  return {
    calls,
    drawRaw(...args) {
      calls.push({
        argCount: args.length,
        image: args[0],
        srcX: args[1],
        srcY: args[2],
        srcW: args[3],
        srcH: args[4],
        dstX: args[5],
        dstY: args[6],
        dstW: args[7],
        dstH: args[8],
        effect: args[9],
        anchorX: args[10],
        anchorY: args[11],
        alpha: args[12],
        rotation: args[13],
        stretch: args[14],
        blend: args[15],
        flipX: args[16],
        flipY: args[17],
        color: args[18],
      });
    },
  };
}

/** One live particle halfway through its life, visible and opaque unless overridden. */
export function midLifeParticle(pool: ParticlePool, overrides: Partial<Particle> = {}): Particle {
  const p = pool.acquire();
  p.maxLife = 1;
  p.life = 0.5;
  p.startSize = 4;
  p.endSize = 4;
  p.startAlpha = 1;
  p.endAlpha = 1;
  Object.assign(p, overrides);
  return p;
}
