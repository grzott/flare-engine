import { describe, expect, it } from 'bun:test';
import { Camera2D } from '../src/camera2d.js';

describe('Camera2D', () => {
  it('initializes with defaults', () => {
    const cam = new Camera2D();
    expect(cam.x).toBe(0);
    expect(cam.y).toBe(0);
    expect(cam.zoom).toBe(1);
    expect(cam.rotation).toBe(0);
  });

  it('setViewport sets dimensions', () => {
    const cam = new Camera2D();
    cam.setViewport(800, 600);
    expect(cam.viewportWidth).toBe(800);
    expect(cam.viewportHeight).toBe(600);
  });

  describe('worldToScreen / screenToWorld', () => {
    it('identity camera maps center to center', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      const screen = cam.worldToScreen(0, 0);
      expect(screen.x).toBeCloseTo(400);
      expect(screen.y).toBeCloseTo(300);
    });

    it('offset camera shifts screen position', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.x = 100;
      cam.y = 50;
      const screen = cam.worldToScreen(100, 50);
      expect(screen.x).toBeCloseTo(400);
      expect(screen.y).toBeCloseTo(300);
    });

    it('zoom scales distances', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.zoom = 2;
      const screen = cam.worldToScreen(50, 0);
      // 50 * 2 = 100 from center → 400 + 100 = 500
      expect(screen.x).toBeCloseTo(500);
      expect(screen.y).toBeCloseTo(300);
    });

    it('screenToWorld is inverse of worldToScreen', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.x = 100;
      cam.y = 200;
      cam.zoom = 1.5;
      const screen = cam.worldToScreen(150, 250);
      const world = cam.screenToWorld(screen.x, screen.y);
      expect(world.x).toBeCloseTo(150);
      expect(world.y).toBeCloseTo(250);
    });

    it('screenToWorld is inverse with rotation', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.x = 50;
      cam.y = 50;
      cam.rotation = Math.PI / 4;
      cam.zoom = 2;
      const screen = cam.worldToScreen(100, 75);
      const world = cam.screenToWorld(screen.x, screen.y);
      expect(world.x).toBeCloseTo(100);
      expect(world.y).toBeCloseTo(75);
    });

    // Camera2D documents no rotation direction, so these follow the Renderer:
    // applyCamera rotates the canvas by -rotation about the viewport centre,
    // and a positive canvas angle turns +x towards +y. At rotation PI/2 the
    // canvas turns by -90 degrees, so world +x lands on screen -y.
    it('rotation PI/2 puts world +x above the viewport centre', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.rotation = Math.PI / 2;
      const screen = cam.worldToScreen(10, 0);
      expect(screen.x).toBeCloseTo(400, 9);
      expect(screen.y).toBeCloseTo(290, 9);
    });

    it('rotation composes with position and zoom', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.x = 50;
      cam.y = 50;
      cam.zoom = 2;
      cam.rotation = Math.PI / 2;
      // (60, 55) is (10, 5) from the camera, (20, 10) after zoom; turned by
      // -90 degrees that is (10, -20) from the centre (400, 300).
      const screen = cam.worldToScreen(60, 55);
      expect(screen.x).toBeCloseTo(410, 9);
      expect(screen.y).toBeCloseTo(280, 9);
    });

    it('screenToWorld undoes rotation PI/2', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.rotation = Math.PI / 2;
      const world = cam.screenToWorld(400, 290);
      expect(world.x).toBeCloseTo(10, 9);
      expect(world.y).toBeCloseTo(0, 9);
    });
  });

  describe('Into variants', () => {
    it('worldToScreenInto writes into and returns the passed object', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.zoom = 2;
      const out = { x: -1, y: -1 };
      expect(cam.worldToScreenInto(50, 10, out)).toBe(out);
      expect(out).toEqual({ x: 500, y: 320 });
    });

    it('screenToWorldInto writes into and returns the passed object', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.zoom = 2;
      const out = { x: -1, y: -1 };
      expect(cam.screenToWorldInto(500, 320, out)).toBe(out);
      expect(out).toEqual({ x: 50, y: 10 });
    });

    it('getBoundsInto writes into and returns the passed object', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.x = 100;
      cam.y = 50;
      cam.zoom = 2;
      const out = { x: -1, y: -1, width: -1, height: -1 };
      expect(cam.getBoundsInto(out)).toBe(out);
      // Half extents are 800 / 4 and 600 / 4.
      expect(out).toEqual({ x: -100, y: -100, width: 400, height: 300 });
    });
  });

  describe('getBounds', () => {
    it('returns visible world rect', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.x = 0;
      cam.y = 0;
      const b = cam.getBounds();
      expect(b.x).toBeCloseTo(-400);
      expect(b.y).toBeCloseTo(-300);
      expect(b.width).toBeCloseTo(800);
      expect(b.height).toBeCloseTo(600);
    });

    it('zoom shrinks visible bounds', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.zoom = 2;
      const b = cam.getBounds();
      expect(b.width).toBeCloseTo(400);
      expect(b.height).toBeCloseTo(300);
    });

    it('covers every corner of the screen when the camera is rotated', () => {
      for (const rotation of [Math.PI / 4, -Math.PI / 6, 2.5, Math.PI / 2]) {
        const cam = new Camera2D();
        cam.setViewport(800, 600);
        cam.x = 120;
        cam.y = -40;
        cam.zoom = 2;
        cam.rotation = rotation;
        const b = cam.getBounds();

        let minX = Number.POSITIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;
        for (const [sx, sy] of [
          [0, 0],
          [800, 0],
          [0, 600],
          [800, 600],
        ] as const) {
          const world = cam.screenToWorld(sx, sy);
          minX = Math.min(minX, world.x);
          minY = Math.min(minY, world.y);
          maxX = Math.max(maxX, world.x);
          maxY = Math.max(maxY, world.y);
        }
        // The bounding box of the four corners, and no larger.
        expect(b.x).toBeCloseTo(minX, 6);
        expect(b.y).toBeCloseTo(minY, 6);
        expect(b.x + b.width).toBeCloseTo(maxX, 6);
        expect(b.y + b.height).toBeCloseTo(maxY, 6);
      }
    });

    it('a quarter-turn swaps the visible width and height', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.rotation = Math.PI / 2;
      const b = cam.getBounds();
      expect(b.width).toBeCloseTo(600, 6);
      expect(b.height).toBeCloseTo(800, 6);
    });

    it('getBoundsInto under rotation writes the same rect as getBounds', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.rotation = 0.7;
      const out = { x: 0, y: 0, width: 0, height: 0 };
      expect(cam.getBoundsInto(out)).toEqual(cam.getBounds());
      expect(out.width).toBeGreaterThan(800);
    });

    it('an unrotated camera gets exactly the viewport over the zoom', () => {
      const cam = new Camera2D();
      cam.setViewport(801, 603);
      cam.x = 0.1;
      cam.y = 0.2;
      cam.zoom = 3;
      expect(cam.getBounds()).toEqual({
        x: 0.1 - 801 / 6,
        y: 0.2 - 603 / 6,
        width: (801 / 6) * 2,
        height: (603 / 6) * 2,
      });
    });
  });

  describe('follow', () => {
    it('follows target smoothly', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      const target = { x: 100, y: -40 };
      cam.follow(target, { smoothing: 0.01 });
      cam.update(1 / 60);
      // One step covers 1 - 0.01^(1/60) = 0.0738812 of the distance.
      expect(cam.x).toBeCloseTo(7.3881, 3);
      expect(cam.y).toBeCloseTo(-2.9552, 3);
    });

    it('smoothing 0 reaches target plus offset in one update, on both axes', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.follow({ x: 10, y: 20 }, { smoothing: 0, offset: { x: 5, y: -7 } });
      cam.update(1 / 60);
      expect(cam.x).toBe(15);
      expect(cam.y).toBe(13);
    });

    it('default smoothing is 0.1: one second covers 90% of the distance', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.follow({ x: 100, y: 50 });
      cam.update(1);
      expect(cam.x).toBeCloseTo(90, 9);
      expect(cam.y).toBeCloseTo(45, 9);
    });

    it('follows with offset', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      const target = { x: 0, y: 0 };
      cam.follow(target, { smoothing: 0.001, offset: { x: 50, y: 0 } });
      // After enough time, should converge to offset
      for (let i = 0; i < 600; i++) cam.update(1 / 60);
      expect(cam.x).toBeCloseTo(50, 0);
    });

    it('unfollow stops following', () => {
      const cam = new Camera2D();
      const target = { x: 100, y: 0 };
      cam.follow(target);
      cam.unfollow();
      cam.update(1 / 60);
      expect(cam.x).toBe(0);
    });
  });

  describe('bounds clamping', () => {
    it('clamps camera to world bounds', () => {
      const cam = new Camera2D();
      cam.setViewport(200, 200);
      cam.bounds = { x: 0, y: 0, width: 1000, height: 1000 };
      cam.x = -50; // Would show outside bounds
      cam.update(0);
      expect(cam.x).toBe(100); // min = 0 + 100
    });

    it('centers when viewport larger than bounds', () => {
      const cam = new Camera2D();
      cam.setViewport(800, 600);
      cam.bounds = { x: 0, y: 0, width: 100, height: 100 };
      cam.x = 0;
      cam.y = 0;
      cam.update(0);
      expect(cam.x).toBe(50); // Centered
      expect(cam.y).toBe(50);
    });

    // Bounds span x 100..1100 and y 200..1000. A 200x100 viewport has half
    // extents 100 and 50 at zoom 1, 50 and 25 at zoom 2.
    const clampCases: ReadonlyArray<{
      name: string;
      zoom: number;
      from: { x: number; y: number };
      to: { x: number; y: number };
    }> = [
      { name: 'x below min', zoom: 1, from: { x: -50, y: 600 }, to: { x: 200, y: 600 } },
      { name: 'x above max', zoom: 1, from: { x: 5000, y: 600 }, to: { x: 1000, y: 600 } },
      { name: 'y below min', zoom: 1, from: { x: 600, y: -50 }, to: { x: 600, y: 250 } },
      { name: 'y above max', zoom: 1, from: { x: 600, y: 5000 }, to: { x: 600, y: 950 } },
      { name: 'inside', zoom: 1, from: { x: 321, y: 654 }, to: { x: 321, y: 654 } },
      { name: 'min corner at zoom 2', zoom: 2, from: { x: -50, y: -50 }, to: { x: 150, y: 225 } },
      {
        name: 'max corner at zoom 2',
        zoom: 2,
        from: { x: 5000, y: 5000 },
        to: { x: 1050, y: 975 },
      },
    ];
    for (const { name, zoom, from, to } of clampCases) {
      it(`clamps ${name}`, () => {
        const cam = new Camera2D();
        cam.setViewport(200, 100);
        cam.bounds = { x: 100, y: 200, width: 1000, height: 800 };
        cam.zoom = zoom;
        cam.x = from.x;
        cam.y = from.y;
        cam.update(0);
        expect(cam.x).toBe(to.x);
        expect(cam.y).toBe(to.y);
      });
    }
  });

  describe('shake', () => {
    it('applies shake offset', () => {
      const cam = new Camera2D();
      cam.shake(10, 0.5);
      cam.update(0.1);
      // Shake should produce non-zero offsets
      const hasOffset = cam.effectiveX !== cam.x || cam.effectiveY !== cam.y;
      expect(hasOffset).toBe(true);
    });

    it('shake decays over time', () => {
      // The jitter depends on the shake's ordinal and its elapsed time, not on its
      // duration, so the first shake of two fresh cameras differs only by decay.
      for (const elapsed of [0.1, 0.25, 0.45]) {
        const short = new Camera2D();
        const long = new Camera2D();
        short.shake(10, 0.5);
        long.shake(10, 5);
        short.update(elapsed);
        long.update(elapsed);

        const ratio = (1 - elapsed / 0.5) / (1 - elapsed / 5);
        // A jitter near zero would make the comparison below vacuous.
        expect(Math.abs(long.effectiveX)).toBeGreaterThan(0.1);
        expect(Math.abs(long.effectiveY)).toBeGreaterThan(0.1);
        expect(short.effectiveX).toBeCloseTo(long.effectiveX * ratio, 9);
        expect(short.effectiveY).toBeCloseTo(long.effectiveY * ratio, 9);
      }
    });

    it('shake ends after duration', () => {
      const cam = new Camera2D();
      cam.shake(10, 0.2);
      cam.update(0.3); // Past duration
      expect(cam.effectiveX).toBe(cam.x);
      expect(cam.effectiveY).toBe(cam.y);
    });

    // Mean path of one `shake(10, 1)`, over 8 shakes at 4 frame offsets each, with
    // frame times jittered by up to 3%: a display rarely lands its frames on the
    // jitter samples, and the aligned case is the most flattering one.
    function meanShakePath(hz: number): { x: number; y: number } {
      const cam = new Camera2D();
      let lcg = 12345;
      let sumX = 0;
      let sumY = 0;
      let runs = 0;
      for (let shake = 0; shake < 8; shake++) {
        for (const offset of [0, 0.25, 0.5, 0.75]) {
          cam.shake(10, 1);
          if (offset > 0) cam.update(offset / hz);
          let x = cam.effectiveX;
          let y = cam.effectiveY;
          for (let i = 0; i < hz * 1.1; i++) {
            lcg = (lcg * 16807) % 2147483647;
            cam.update((1 + 0.03 * ((lcg / 2147483647) * 2 - 1)) / hz);
            sumX += Math.abs(cam.effectiveX - x);
            sumY += Math.abs(cam.effectiveY - y);
            x = cam.effectiveX;
            y = cam.effectiveY;
          }
          runs++;
        }
      }
      return { x: sumX / runs, y: sumY / runs };
    }

    it('travels about the same path at 60, 90, 120, 144 and 165 Hz', () => {
      const paths = [60, 90, 120, 144, 165].map(meanShakePath);
      for (const path of [paths.map((p) => p.x), paths.map((p) => p.y)]) {
        const min = Math.min(...path);
        const max = Math.max(...path);
        expect(min).toBeGreaterThan(50);
        // Measured 8% on X and 7% on Y, 60 Hz lowest. One fresh value per update
        // (the old shake) spreads 2.7x here; 60 linear samples per second, 30%.
        expect((max - min) / min).toBeLessThan(0.12);
      }
    });
  });

  describe('motionScale', () => {
    it('defaults to 1', () => {
      const cam = new Camera2D();
      expect(cam.motionScale).toBe(1);
    });

    it('clamps negatives to 0', () => {
      const cam = new Camera2D();
      cam.setMotionScale(-0.5);
      expect(cam.motionScale).toBe(0);
    });

    it('motionScale=0 suppresses shake entirely', () => {
      const cam = new Camera2D();
      cam.setMotionScale(0);
      cam.shake(20, 0.5);
      cam.update(0.1);
      expect(cam.effectiveX).toBe(cam.x);
      expect(cam.effectiveY).toBe(cam.y);
    });

    it('motionScale scales amplitude', () => {
      // Use very small dt so decay ≈ 1 for both — isolates amplitude scaling.
      const camFull = new Camera2D();
      const camHalf = new Camera2D();
      camHalf.setMotionScale(0.5);
      camFull.shake(100, 10);
      camHalf.shake(100, 10);
      camFull.update(1e-4);
      camHalf.update(1e-4);
      const full = Math.abs(camFull.effectiveX - camFull.x);
      const half = Math.abs(camHalf.effectiveX - camHalf.x);
      // camHalf's duration also scales (10 → 5), so decay factors differ by
      // a negligible amount at this dt. Amplitude ratio dominates.
      expect(half / full).toBeCloseTo(0.5, 2);
    });

    it('motionScale scales duration', () => {
      const cam = new Camera2D();
      cam.setMotionScale(0.5);
      cam.shake(10, 0.4); // scaled to 0.2s
      cam.update(0.25); // past scaled duration
      expect(cam.effectiveX).toBe(cam.x);
      expect(cam.effectiveY).toBe(cam.y);
    });

    it('only affects subsequent shake() calls, not in-flight shake', () => {
      const cam = new Camera2D();
      cam.shake(100, 1);
      cam.update(0.05);
      const before = Math.abs(cam.effectiveX - cam.x);
      // Change scale mid-shake
      cam.setMotionScale(0);
      cam.update(0.05);
      // Existing shake continues — still produces an offset
      const after = Math.abs(cam.effectiveX - cam.x);
      expect(before).toBeGreaterThan(0);
      expect(after).toBeGreaterThan(0);
    });

    it('setMotionScale(1) shakes exactly as a camera whose scale was never set', () => {
      const cam = new Camera2D();
      const untouched = new Camera2D();
      cam.setMotionScale(1);
      cam.shake(15, 0.3);
      untouched.shake(15, 0.3);
      cam.update(0.1);
      untouched.update(0.1);
      // A zero offset would make the comparison below vacuous.
      expect(Math.abs(cam.effectiveX - cam.x)).toBeGreaterThan(0);
      expect(cam.effectiveX).toBe(untouched.effectiveX);
      expect(cam.effectiveY).toBe(untouched.effectiveY);
    });
  });

  describe('shakePerlin', () => {
    it('produces non-zero offset within duration', () => {
      const cam = new Camera2D();
      cam.shakePerlin(10, 1.0);
      // Advance 3 frames — floor-of-zero is statistically impossible with FBM noise
      let totalOffset = 0;
      for (let i = 0; i < 3; i++) {
        cam.update(0.05);
        totalOffset += Math.abs(cam.effectiveX - cam.x) + Math.abs(cam.effectiveY - cam.y);
      }
      expect(totalOffset).toBeGreaterThan(1e-6);
    });

    it('returns to zero after duration ends', () => {
      const cam = new Camera2D();
      cam.shakePerlin(10, 0.2);
      cam.update(0.3); // past duration
      expect(cam.effectiveX).toBe(cam.x);
      expect(cam.effectiveY).toBe(cam.y);
    });

    it('motionScale=0 suppresses shakePerlin and both shake+shakePerlin', () => {
      const cam = new Camera2D();
      cam.setMotionScale(0);
      cam.shakePerlin(20, 1.0);
      cam.shake(20, 1.0);
      cam.update(0.1);
      expect(cam.effectiveX).toBe(cam.x);
      expect(cam.effectiveY).toBe(cam.y);
    });

    it('coexists with shake(): the effective position is the sum of both offsets', () => {
      // Fresh cameras start from the same seeds, so each shake alone gives the
      // offset it contributes when both run.
      const shakeOnly = new Camera2D();
      const perlinOnly = new Camera2D();
      const both = new Camera2D();
      shakeOnly.shake(10, 1);
      perlinOnly.shakePerlin(10, 1);
      both.shake(10, 1);
      both.shakePerlin(10, 1);
      shakeOnly.update(0.1);
      perlinOnly.update(0.1);
      both.update(0.1);

      // An offset near zero would let a camera that drops it pass.
      for (const cam of [shakeOnly, perlinOnly]) {
        expect(Math.abs(cam.effectiveX)).toBeGreaterThan(0.01);
        expect(Math.abs(cam.effectiveY)).toBeGreaterThan(0.01);
      }
      expect(both.effectiveX).toBeCloseTo(shakeOnly.effectiveX + perlinOnly.effectiveX, 12);
      expect(both.effectiveY).toBeCloseTo(shakeOnly.effectiveY + perlinOnly.effectiveY, 12);
    });

    it('re-trigger cancels prior shakePerlin (does not stack)', () => {
      const cam = new Camera2D();
      cam.shakePerlin(10, 2.0);
      cam.update(0.3); // first shake in progress
      // Re-trigger — overwrites state
      cam.shakePerlin(10, 0.1);
      // After new duration expires the shakePerlin is gone
      cam.update(0.15); // past new 0.1s duration
      expect(cam.effectiveX).toBe(cam.x);
      expect(cam.effectiveY).toBe(cam.y);
    });

    describe('noise lattice', () => {
      // 1200 steps of 0.05s advance the noise coordinate by 282 units, so the
      // sweep visits every one of the 256 lattice cells on both sample lines.
      const SWEEP_STEPS = 1200;
      const SWEEP_DT = 0.05;
      const SWEEP_DURATION = 1000;

      function sweep(
        intensity: number,
        visit: (cam: Camera2D, noiseT: number, decay: number) => void,
      ): void {
        const cam = new Camera2D();
        cam.shakePerlin(intensity, SWEEP_DURATION);
        let elapsed = 0;
        for (let i = 0; i < SWEEP_STEPS; i++) {
          cam.update(SWEEP_DT);
          elapsed += SWEEP_DT;
          // First shakePerlin on a camera runs with seed 1.
          visit(cam, elapsed * 4.7 + 17.3, 1 - elapsed / SWEEP_DURATION);
        }
      }

      it('Y offset matches a reference Perlin over every lattice cell', () => {
        let worst = 0;
        sweep(1, (cam, noiseT, decay) => {
          const expected = referenceFbm(0, noiseT + 5.4) * decay;
          worst = Math.max(worst, Math.abs(cam.effectiveY - expected));
        });
        expect(worst).toBeLessThan(1e-9);
      });

      it('X offset matches a reference Perlin over every lattice cell', () => {
        let worst = 0;
        sweep(1, (cam, noiseT, decay) => {
          const expected = referenceFbm(noiseT, 0) * decay;
          worst = Math.max(worst, Math.abs(cam.effectiveX - expected));
        });
        expect(worst).toBeLessThan(1e-9);
      });

      it('offsets stay within [-intensity, intensity]', () => {
        const intensity = 10;
        let peak = 0;
        sweep(intensity, (cam) => {
          peak = Math.max(peak, Math.abs(cam.effectiveX), Math.abs(cam.effectiveY));
        });
        expect(peak).toBeGreaterThan(0);
        expect(peak).toBeLessThanOrEqual(intensity);
      });

      it('pins offsets at fixed times', () => {
        // [dt, effectiveX, effectiveY] for shakePerlin(10, 100) after one update(dt).
        // The Y samples at dt 20 and 40 fall in cells whose gradient lookup lands
        // in the mirrored half of the permutation table.
        const goldens: ReadonlyArray<readonly [number, number, number]> = [
          [0.05, -0.879371650476937, 0.08366521533396541],
          [2.5, 0.21517405117758104, -0.029590350127460082],
          [10, -0.8285866399985081, 0.4021767947449208],
          [20, 1.390257431770632, -1.3060206833971333],
          [30, 0.8555287884889938, 0.9532100903111405],
          [40, -0.8269314722436022, 1.1498295431923404],
        ];
        for (const [dt, x, y] of goldens) {
          const cam = new Camera2D();
          cam.shakePerlin(10, 100);
          cam.update(dt);
          expect(cam.effectiveX).toBeCloseTo(x, 12);
          expect(cam.effectiveY).toBeCloseTo(y, 12);
        }
      });
    });
  });
});

// ---------------------------------------------------------------------------
// Reference Perlin for the shakePerlin lattice tests — textbook form: the
// shuffled permutation is repeated into a 512-entry table so `perm[perm[x] + y]`
// never leaves it. Same seed and shuffle as camera2d.ts.
// ---------------------------------------------------------------------------

const REFERENCE_PERM = new Uint8Array(512);
{
  for (let i = 0; i < 256; i++) REFERENCE_PERM[i] = i;
  let s = 0x9e3779b9;
  for (let i = 255; i > 0; i--) {
    s = (s ^ (s >>> 15)) >>> 0;
    s = Math.imul(s, 0x85ebca6b) >>> 0;
    s = (s ^ (s >>> 13)) >>> 0;
    const j = s % (i + 1);
    const t = REFERENCE_PERM[i] ?? 0;
    REFERENCE_PERM[i] = REFERENCE_PERM[j] ?? 0;
    REFERENCE_PERM[j] = t;
  }
  for (let i = 0; i < 256; i++) REFERENCE_PERM[i + 256] = REFERENCE_PERM[i] ?? 0;
}

function referencePerm(index: number): number {
  const value = REFERENCE_PERM[index];
  if (value === undefined) throw new Error(`reference permutation index ${index} out of range`);
  return value;
}

function referenceGrad(hash: number, x: number, y: number): number {
  const d = Math.SQRT1_2;
  switch (hash & 7) {
    case 0:
      return x;
    case 1:
      return d * x + d * y;
    case 2:
      return y;
    case 3:
      return -d * x + d * y;
    case 4:
      return -x;
    case 5:
      return -d * x - d * y;
    case 6:
      return -y;
    default:
      return d * x - d * y;
  }
}

function referenceFade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function referenceNoise(x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const xi = x0 & 255;
  const yi = y0 & 255;
  const xf = x - x0;
  const yf = y - y0;
  const u = referenceFade(xf);
  const v = referenceFade(yf);
  const a = referencePerm(xi);
  const b = referencePerm(xi + 1);
  const n00 = referenceGrad(referencePerm(a + yi), xf, yf);
  const n10 = referenceGrad(referencePerm(b + yi), xf - 1, yf);
  const n01 = referenceGrad(referencePerm(a + yi + 1), xf, yf - 1);
  const n11 = referenceGrad(referencePerm(b + yi + 1), xf - 1, yf - 1);
  const low = n00 + u * (n10 - n00);
  const high = n01 + u * (n11 - n01);
  return low + v * (high - low);
}

function referenceFbm(x: number, y: number): number {
  return 0.6667 * referenceNoise(x, y) + 0.3333 * referenceNoise(x * 2, y * 2);
}

// ---------------------------------------------------------------------------
// Dead-zone follow math
// ---------------------------------------------------------------------------

describe('Camera2D — dead-zone follow', () => {
  // Use smoothing=0.001 and dt=1000 so (smoothing ** dt) ≈ 0, factor ≈ 1.
  // Camera jumps exactly the excess beyond the dead-zone boundary in one update.
  const INSTANT = 1000;
  const SNAP = 0.001;

  it('target outside left edge moves camera by exact excess, not double', () => {
    // deadZone.x = -3: left boundary is camera.x - 3
    // target at camera.x - 5 → excess = 2 units left of left boundary
    // Expected camera move: -(5 - 3) = -2 (camera.x becomes -2)
    const cam = new Camera2D();
    cam.setViewport(200, 100);
    cam.x = 0;
    const target = { x: -5, y: 0 };
    cam.follow(target, { smoothing: SNAP, deadZone: { x: -3, y: -10, width: 6, height: 20 } });
    cam.update(INSTANT);
    expect(cam.x).toBeCloseTo(-2, 5);
  });

  it('target outside right edge moves camera by exact excess, not double', () => {
    // deadZone right boundary at camera.x + dz.x + dz.width = 0 + (-3) + 6 = 3
    // target at x=7 → excess = 7 - 3 = 4 right of right boundary
    // Expected camera move: +4 (camera.x becomes 4)
    const cam = new Camera2D();
    cam.setViewport(200, 100);
    cam.x = 0;
    const target = { x: 7, y: 0 };
    cam.follow(target, { smoothing: SNAP, deadZone: { x: -3, y: -10, width: 6, height: 20 } });
    cam.update(INSTANT);
    expect(cam.x).toBeCloseTo(4, 5);
  });

  it('target inside dead zone does not move camera', () => {
    const cam = new Camera2D();
    cam.setViewport(200, 100);
    cam.x = 0;
    cam.y = 0;
    const target = { x: 1, y: 1 };
    cam.follow(target, { smoothing: SNAP, deadZone: { x: -5, y: -5, width: 10, height: 10 } });
    cam.update(INSTANT);
    expect(cam.x).toBe(0);
    expect(cam.y).toBe(0);
  });

  it('target outside bottom edge moves camera by exact excess', () => {
    // dz.y = -3, dz.height = 6 → bottom boundary at camera.y + 3
    // target at y=8 → excess = 8 - 3 = 5
    const cam = new Camera2D();
    cam.setViewport(200, 100);
    cam.y = 0;
    const target = { x: 0, y: 8 };
    cam.follow(target, { smoothing: SNAP, deadZone: { x: -10, y: -3, width: 20, height: 6 } });
    cam.update(INSTANT);
    expect(cam.y).toBeCloseTo(5, 5);
  });

  it('target outside top edge moves camera by exact excess', () => {
    // dz.y = -3 → top boundary at camera.y - 3
    // target at y=-8 → 5 above the boundary
    const cam = new Camera2D();
    cam.setViewport(200, 100);
    const target = { x: 0, y: -8 };
    cam.follow(target, { smoothing: SNAP, deadZone: { x: -10, y: -3, width: 20, height: 6 } });
    cam.update(INSTANT);
    expect(cam.x).toBe(0);
    expect(cam.y).toBeCloseTo(-5, 5);
  });

  it('offset is added to the excess when the target leaves the dead zone', () => {
    // Right boundary at 3, target x=7 → excess 4, plus offset 2 → 6.
    // Bottom boundary at 3, target y=8 → excess 5, plus offset -4 → 1.
    const cam = new Camera2D();
    cam.setViewport(200, 100);
    const target = { x: 7, y: 8 };
    cam.follow(target, {
      smoothing: SNAP,
      offset: { x: 2, y: -4 },
      deadZone: { x: -3, y: -3, width: 6, height: 6 },
    });
    cam.update(INSTANT);
    expect(cam.x).toBeCloseTo(6, 5);
    expect(cam.y).toBeCloseTo(1, 5);
  });

  it('offset does not move the camera while the target is inside the dead zone', () => {
    const cam = new Camera2D();
    cam.setViewport(200, 100);
    cam.follow(
      { x: 1, y: -1 },
      { smoothing: SNAP, offset: { x: 2, y: -4 }, deadZone: { x: -3, y: -3, width: 6, height: 6 } },
    );
    cam.update(INSTANT);
    expect(cam.x).toBe(0);
    expect(cam.y).toBe(0);
  });
});
