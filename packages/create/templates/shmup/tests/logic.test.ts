/**
 * Headless tests for the shmup logic module.
 *
 * No Skia, no React Native — just a real World and the pure game logic.
 * This is the "old shmup leaked Positions / new shmup pools them" proof.
 *
 * Each test builds its own World. Components are defined once at module level
 * and shared by every World in the run.
 */
import { describe, expect, test } from 'bun:test';
import type { Query } from '@flare-engine/ecs';
import { Position, World } from '@flare-engine/ecs';
import type { SpriteData } from '@flare-engine/render';
import { Camera2D } from '@flare-engine/render';
import {
  aabbOverlap,
  anchorCameraTopLeft,
  createShmupState,
  fireBullet,
  MAX_BULLETS,
  MAX_ENEMIES,
  setupShmup,
  spawnEnemy,
  stepShmup,
} from '../src/logic';

// Fake SpriteData — logic.ts stores the reference but never accesses fields.
const FAKE_SPRITE = {} as unknown as SpriteData;

/** `[x, y]` of every entity in the query, sorted by x then y. */
function positionsOf(world: World, query: Query): [number, number][] {
  const out: [number, number][] = [];
  for (const id of query) {
    const pos = world.get(id, Position);
    if (pos !== undefined) out.push([pos.x, pos.y]);
  }
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/** A world with its state wired up. stepShmup never steps the world, so nothing moves or culls. */
function makeGame() {
  const world = new World();
  const { stateRef } = setupShmup(world);
  const state = createShmupState(world, FAKE_SPRITE, FAKE_SPRITE);
  stateRef.current = state;
  return { world, state };
}

// ─── aabbOverlap ─────────────────────────────────────────────────────────────

describe('aabbOverlap', () => {
  test('true when boxes overlap', () => {
    // A: center (0,0) hw=5 hh=5; B: center (3,3) hw=5 hh=5 — clearly overlapping
    expect(aabbOverlap(0, 0, 5, 5, 3, 3, 5, 5)).toBe(true);
  });

  test('false when boxes are clearly separated', () => {
    // A: center (0,0) hw=5; B: center (20,0) hw=5 — gap of 10
    expect(aabbOverlap(0, 0, 5, 5, 20, 0, 5, 5)).toBe(false);
  });

  test('true on edge-touch (inclusive boundary)', () => {
    // A right edge at 0+5=5; B left edge at 10-5=5 → touching, inclusive → true
    expect(aabbOverlap(0, 0, 5, 5, 10, 0, 5, 5)).toBe(true);
  });

  test('false just outside touch boundary', () => {
    // x-distance = 11, sum of hw = 10 → separated
    expect(aabbOverlap(0, 0, 5, 5, 11, 0, 5, 5)).toBe(false);
  });
});

// ─── anchorCameraTopLeft ─────────────────────────────────────────────────────

describe('anchorCameraTopLeft', () => {
  test.each([
    [412, 915],
    [390, 844],
    [1280, 720],
  ])(
    'on a %dx%d viewport, world coordinates are screen coordinates from the top-left corner',
    (vw, vh) => {
      const camera = new Camera2D();
      camera.setViewport(vw, vh);

      anchorCameraTopLeft(camera, vw, vh);

      expect(camera.worldToScreen(0, 0)).toEqual({ x: 0, y: 0 });
      expect(camera.worldToScreen(vw, vh)).toEqual({ x: vw, y: vh });
      // The player's start in App.tsx, and an enemy's spawn point above the top edge.
      expect(camera.worldToScreen(160, 600)).toEqual({ x: 160, y: 600 });
      expect(camera.worldToScreen(24, -16)).toEqual({ x: 24, y: -16 });
    },
  );

  test('follows the viewport when it changes size', () => {
    const camera = new Camera2D();
    camera.setViewport(412, 915);
    anchorCameraTopLeft(camera, 412, 915);

    camera.setViewport(915, 412);
    anchorCameraTopLeft(camera, 915, 412);

    expect(camera.worldToScreen(0, 0)).toEqual({ x: 0, y: 0 });
  });
});

// ─── fireBullet pool behaviour ────────────────────────────────────────────────

describe('fireBullet', () => {
  test('bullet query count rises after firing', () => {
    const world = new World();
    const { stateRef } = setupShmup(world);
    const state = createShmupState(world, FAKE_SPRITE, FAKE_SPRITE);
    stateRef.current = state;

    fireBullet(world, state, 100, 400, FAKE_SPRITE);
    fireBullet(world, state, 100, 400, FAKE_SPRITE);
    fireBullet(world, state, 100, 400, FAKE_SPRITE);

    let count = 0;
    for (const _ of state.bulletQuery) count++;
    expect(count).toBe(3);
  });

  test('bullets culled at top bound — query empties, pool fully returned (no leak)', () => {
    // This is the fail-old / pass-new proof: the old shmup never returned
    // Positions to a pool; the new one does so in the cull callback.
    const world = new World();
    const { bounds, stateRef } = setupShmup(world);
    const state = createShmupState(world, FAKE_SPRITE, FAKE_SPRITE);
    stateRef.current = state;

    // Cull anything above y = 0 (bullets travel upward).
    bounds.minY = 0;
    bounds.maxY = 1000;
    bounds.minX = -1000;
    bounds.maxX = 1000;

    // Fire 4 bullets from y = 10.
    // BULLET_SPEED px/s upward; dt = 0.1 → dy = -42 → new y = -32 < minY = 0 → culled.
    for (let i = 0; i < 4; i++) fireBullet(world, state, 100, 10, FAKE_SPRITE);

    let countBefore = 0;
    for (const _ of state.bulletQuery) countBefore++;
    expect(countBefore).toBe(4);
    expect(state.bulletPool.length).toBe(MAX_BULLETS - 4);

    // world.step runs: movement (priority 0) → cull (priority 2).
    world.step(0.1);

    let countAfter = 0;
    for (const _ of state.bulletQuery) countAfter++;
    expect(countAfter).toBe(0); // all culled

    // All Positions must be back in the pool — zero leak.
    expect(state.bulletPool.length).toBe(MAX_BULLETS);
  });

  test('pool exhaustion silently skips — no throw, count stays at cap', () => {
    const world = new World();
    const { stateRef } = setupShmup(world);
    const state = createShmupState(world, FAKE_SPRITE, FAKE_SPRITE);
    stateRef.current = state;

    for (let i = 0; i < MAX_BULLETS; i++) fireBullet(world, state, 100, 400, FAKE_SPRITE);
    expect(state.bulletPool.length).toBe(0);

    // Extra fires must silently no-op — no throw, no new entities.
    expect(() => {
      fireBullet(world, state, 100, 400, FAKE_SPRITE);
      fireBullet(world, state, 100, 400, FAKE_SPRITE);
    }).not.toThrow();

    let count = 0;
    for (const _ of state.bulletQuery) count++;
    expect(count).toBe(MAX_BULLETS); // unchanged
  });
});

// ─── spawnEnemy pool behaviour ────────────────────────────────────────────────

describe('spawnEnemy', () => {
  test('enemy pool exhaustion silently skips', () => {
    const world = new World();
    const { stateRef } = setupShmup(world);
    const state = createShmupState(world, FAKE_SPRITE, FAKE_SPRITE);
    stateRef.current = state;

    for (let i = 0; i < MAX_ENEMIES; i++) spawnEnemy(world, state, 100, FAKE_SPRITE);
    expect(state.enemyPool.length).toBe(0);

    expect(() => spawnEnemy(world, state, 100, FAKE_SPRITE)).not.toThrow();

    let count = 0;
    for (const _ of state.enemyQuery) count++;
    expect(count).toBe(MAX_ENEMIES);
  });

  test('enemies culled at the bottom bound return their Positions to the enemy pool', () => {
    const world = new World();
    const { bounds, stateRef } = setupShmup(world);
    const state = createShmupState(world, FAKE_SPRITE, FAKE_SPRITE);
    stateRef.current = state;

    bounds.minX = -1000;
    bounds.maxX = 1000;
    bounds.minY = -1000;
    bounds.maxY = 100;

    for (let i = 0; i < 3; i++) spawnEnemy(world, state, 100, FAKE_SPRITE);
    expect(state.enemyPool.length).toBe(MAX_ENEMIES - 3);

    // 80 px/s downward from y = -16: one second leaves them at 64, still inside.
    world.step(1);
    expect(positionsOf(world, state.enemyQuery).length).toBe(3);

    // A second step puts them at 144, past maxY = 100.
    world.step(1);
    expect(positionsOf(world, state.enemyQuery)).toEqual([]);
    expect(state.enemyPool.length).toBe(MAX_ENEMIES);
    expect(state.bulletPool.length).toBe(MAX_BULLETS);
  });
});

// ─── Collision and score ──────────────────────────────────────────────────────

describe('stepShmup collision', () => {
  test('bullet-enemy overlap destroys both, increments score, returns pools', () => {
    const world = new World();
    const { bounds, stateRef } = setupShmup(world);
    // Wide bounds so nothing is culled during this test.
    bounds.minX = -9999;
    bounds.maxX = 9999;
    bounds.minY = -9999;
    bounds.maxY = 9999;

    const state = createShmupState(world, FAKE_SPRITE, FAKE_SPRITE);
    stateRef.current = state;

    // Spawn a bullet and an enemy.
    fireBullet(world, state, 100, 100, FAKE_SPRITE);
    spawnEnemy(world, state, 100, FAKE_SPRITE); // enemy starts at y=-16

    // Move the enemy to the bullet's y so they overlap.
    // world.get with the live Position ComponentDef (same module-cache entry).
    let enemyId: number | undefined;
    for (const id of state.enemyQuery) {
      enemyId = id;
      break;
    }
    expect(enemyId).not.toBeUndefined();

    const ePos = world.get(enemyId!, Position);
    expect(ePos).not.toBeUndefined();
    ePos!.y = 100; // bullet is at (100, 100); now enemy is too

    // With dt = 0.001: fireTimer stays below FIRE_INTERVAL, spawnTimer stays
    // below SPAWN_INTERVAL → only collision detection runs.
    const kills = stepShmup(world, state, 0.001, 0, 900);

    expect(kills).toBe(1);
    expect(state.score).toBe(1);

    // Both entities destroyed.
    let bCount = 0;
    for (const _ of state.bulletQuery) bCount++;
    expect(bCount).toBe(0);

    let eCount = 0;
    for (const _ of state.enemyQuery) eCount++;
    expect(eCount).toBe(0);

    // Positions returned to pools — zero leak.
    expect(state.bulletPool.length).toBe(MAX_BULLETS);
    expect(state.enemyPool.length).toBe(MAX_ENEMIES);
  });

  test('two bullets on one enemy count one kill and return both bullet Positions', () => {
    const world = new World();
    const { stateRef } = setupShmup(world);
    const state = createShmupState(world, FAKE_SPRITE, FAKE_SPRITE);
    stateRef.current = state;

    fireBullet(world, state, 100, 100, FAKE_SPRITE);
    fireBullet(world, state, 100, 100, FAKE_SPRITE);
    spawnEnemy(world, state, 100, FAKE_SPRITE);

    const enemyId = state.enemyQuery.entities[0];
    if (enemyId === undefined) throw new Error('expected one enemy');
    const ePos = world.get(enemyId, Position);
    if (ePos === undefined) throw new Error('expected the enemy to have a Position');
    ePos.y = 100;

    // dt = 0.001 keeps both timers idle, so only collision detection runs.
    const kills = stepShmup(world, state, 0.001, 0, 900);

    expect(kills).toBe(1);
    expect(state.score).toBe(1);
    expect(positionsOf(world, state.bulletQuery)).toEqual([]);
    expect(positionsOf(world, state.enemyQuery)).toEqual([]);
    expect(state.bulletPool.length).toBe(MAX_BULLETS);
    expect(state.enemyPool.length).toBe(MAX_ENEMIES);
  });

  test('non-overlapping bullet and enemy produce zero kills', () => {
    const world = new World();
    const { bounds, stateRef } = setupShmup(world);
    bounds.minX = -9999;
    bounds.maxX = 9999;
    bounds.minY = -9999;
    bounds.maxY = 9999;

    const state = createShmupState(world, FAKE_SPRITE, FAKE_SPRITE);
    stateRef.current = state;

    fireBullet(world, state, 100, 100, FAKE_SPRITE);
    spawnEnemy(world, state, 300, FAKE_SPRITE); // far away in x

    const kills = stepShmup(world, state, 0.001, 0, 900);
    expect(kills).toBe(0);
    expect(state.score).toBe(0);
  });
});

// ─── Timers ───────────────────────────────────────────────────────────────────

// The player sits far below the spawn row in every timer test: bullets appear
// 16 px above the player and enemies at y = -16, so nothing collides and the
// counts below are pure timer output.

describe('stepShmup fire timer', () => {
  test('fires nothing before 0.12 s, then one bullet 16 px above the player', () => {
    const { world, state } = makeGame();

    stepShmup(world, state, 0.1, 150, 900);
    expect(positionsOf(world, state.bulletQuery)).toEqual([]);

    stepShmup(world, state, 0.05, 150, 900); // 0.15 s elapsed
    expect(positionsOf(world, state.bulletQuery)).toEqual([[150, 884]]);
  });

  test('a long frame catches up: 0.5 s is four 0.12 s shots', () => {
    const { world, state } = makeGame();

    stepShmup(world, state, 0.5, 40, 900);

    expect(positionsOf(world, state.bulletQuery)).toEqual([
      [40, 884],
      [40, 884],
      [40, 884],
      [40, 884],
    ]);
    expect(state.bulletPool.length).toBe(60);
  });

  test('the remainder past the interval carries into the next shot', () => {
    const { world, state } = makeGame();

    stepShmup(world, state, 0.5, 40, 900); // four shots, 0.02 s left over
    stepShmup(world, state, 0.09, 40, 900); // 0.11 s — still short
    expect(positionsOf(world, state.bulletQuery).length).toBe(4);

    // 0.13 s with the carry; only 0.11 s if the timer had been reset to zero.
    stepShmup(world, state, 0.02, 40, 900);
    expect(positionsOf(world, state.bulletQuery).length).toBe(5);
  });

  test('each shot uses the player position of the frame that fired it', () => {
    const { world, state } = makeGame();

    stepShmup(world, state, 0.12, 10, 900);
    stepShmup(world, state, 0.12, 200, 500);

    expect(positionsOf(world, state.bulletQuery)).toEqual([
      [10, 884],
      [200, 484],
    ]);
  });
});

describe('stepShmup spawn timer', () => {
  test('spawns nothing before 1.4 s, then one enemy at x = 24 above the screen', () => {
    const { world, state } = makeGame();

    stepShmup(world, state, 1.3, 150, 900);
    expect(positionsOf(world, state.enemyQuery)).toEqual([]);

    stepShmup(world, state, 0.2, 150, 900); // 1.5 s elapsed
    expect(positionsOf(world, state.enemyQuery)).toEqual([[24, -16]]);
    expect(state.enemyPool.length).toBe(15);
  });

  test('the remainder past the interval carries into the next spawn', () => {
    const { world, state } = makeGame();

    stepShmup(world, state, 1.5, 150, 900); // first enemy, 0.1 s left over
    stepShmup(world, state, 1.25, 150, 900); // 1.35 s — still short
    expect(positionsOf(world, state.enemyQuery)).toEqual([[24, -16]]);

    // 1.45 s with the carry; only 1.35 s if the timer had been reset to zero.
    stepShmup(world, state, 0.1, 150, 900);
    expect(positionsOf(world, state.enemyQuery)).toEqual([
      [24, -16],
      [72, -16],
    ]);
  });

  test('spawn x walks the seven lanes in order and wraps on the eighth', () => {
    const { world, state } = makeGame();
    const seen: number[] = [];

    for (let i = 0; i < 8; i++) {
      const before = new Set(state.enemyQuery.entities);
      stepShmup(world, state, 1.5, 150, 900);
      for (const id of state.enemyQuery) {
        if (!before.has(id)) seen.push(world.get(id, Position)!.x);
      }
    }

    expect(seen).toEqual([24, 72, 120, 168, 216, 264, 312, 24]);
  });
});
