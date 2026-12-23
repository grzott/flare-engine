import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { updateTweens } from '@flare-engine/animation';
import { LIVE_POSE_STRIDE, TOTAL } from '@flare-engine/ui-fx/core';
import {
  animationBenches,
  animatorsRun,
  buildAnimators,
  buildTweens,
} from '../src/animation.bench.js';
import {
  buildDynamicsWorld,
  dynamicsBenches,
  dynamicsNearPairCount,
  dynamicsOutOfPileCount,
  dynamicsStep,
} from '../src/dynamics.bench.js';
import { ecsBenches } from '../src/ecs.bench.js';
import {
  buildEcsWideState,
  ecsWideBenches,
  ecsWideChurnRun,
  ecsWideToggleRun,
  ecsWideTypeOf,
} from '../src/ecs-wide.bench.js';
import { type BenchStats, P99_MIN_SAMPLES, SMOKE_OVERRIDES } from '../src/harness.js';
import { runHeapProbe } from '../src/heap-probe.js';
import {
  buildState,
  frame,
  integrationBenches,
  outOfBoundsCount as integrationOutOfBounds,
} from '../src/integration.bench.js';
import { buildVec2State, mathBenches, vec2Run } from '../src/math.bench.js';
import { particlesBenches } from '../src/particles.bench.js';
import {
  buildParticlesDrawState,
  particlesDrawBenches,
  particlesDrawRun,
} from '../src/particles-draw.bench.js';
import { buildSearchState, pathfindingBenches, searchRun } from '../src/pathfinding.bench.js';
import {
  buildCurtain,
  buildWorld,
  curtainFrame,
  curtainOutOfBoundsCount,
  physicsBenches,
  physicsCurtainBenches,
  outOfBoundsCount as physicsOutOfBounds,
  stepAndMove,
} from '../src/physics.bench.js';
import {
  buildController,
  buildEnabledState,
  buildPassRun,
  buildPassState,
  enabledRun,
  postfxBenches,
} from '../src/postfx.bench.js';
import { heapProbeCommand } from '../src/probe-command.js';
import { renderBenches } from '../src/render.bench.js';
import {
  buildRenderSystemState,
  renderSystemBenches,
  renderSystemRun,
} from '../src/render-system.bench.js';
import { srcDir } from '../src/results.js';
import {
  EXPECTED_HEAP_SCENARIOS,
  EXPECTED_SCENARIOS,
  EXPECTED_SUITE_TITLES,
  findContractViolations,
} from '../src/scenario-contract.js';
import { ECS_WIDE_SCENARIOS, ECS_WIDE_STRIDES, ECS_WIDE_TYPES } from '../src/scenarios/ecs-wide.js';
import { POSE_FRAME_CYCLE, UI_FX_SCENARIOS } from '../src/scenarios/ui-fx.js';
import {
  buildShapesDrawState,
  shapesDrawBenches,
  shapesDrawRun,
} from '../src/shapes-draw.bench.js';
import { cachedFactoryCalls, perFrameFactoryCalls } from '../src/skia-stub.js';
import { buildDrawState, drawRun, tilemapBenches } from '../src/tilemap.bench.js';
import {
  buildFractureState,
  buildLiveSamplesState,
  buildPoseState,
  fractureRun,
  liveSamplesRun,
  poseRun,
  uiFxBenches,
} from '../src/ui-fx.bench.js';

/**
 * Executes every benchmark body at smoke sample counts. Nothing here asserts a
 * timing: the point is that the suites still *run* against the current engine
 * and still produce the scenario names the published doc indexes by. Without
 * this the bench stack only ever ran when a human typed the command, which is
 * how a 3x regression sat unnoticed for three months.
 */

const SUITES: Record<string, () => BenchStats[]> = {
  ECS: () => ecsBenches(SMOKE_OVERRIDES),
  Physics: () => physicsBenches(SMOKE_OVERRIDES),
  Particles: () => particlesBenches(SMOKE_OVERRIDES),
  Render: () => renderBenches(SMOKE_OVERRIDES),
  Integration: () => integrationBenches(SMOKE_OVERRIDES),
  Animation: () => animationBenches(SMOKE_OVERRIDES),
  PostFx: () => postfxBenches(SMOKE_OVERRIDES),
  Tilemap: () => tilemapBenches(SMOKE_OVERRIDES),
  Pathfinding: () => pathfindingBenches(SMOKE_OVERRIDES),
  Math: () => mathBenches(SMOKE_OVERRIDES),
  RenderSystem: () => renderSystemBenches(SMOKE_OVERRIDES),
  ParticlesDraw: () => particlesDrawBenches(SMOKE_OVERRIDES),
  ShapesDraw: () => shapesDrawBenches(SMOKE_OVERRIDES),
  UiFx: () => uiFxBenches(SMOKE_OVERRIDES),
  EcsWide: () => ecsWideBenches(SMOKE_OVERRIDES),
  Dynamics: () => dynamicsBenches(SMOKE_OVERRIDES),
  PhysicsCurtain: () => physicsCurtainBenches(SMOKE_OVERRIDES),
};

describe('microbench smoke', () => {
  for (const title of EXPECTED_SUITE_TITLES) {
    test(`${title} runs and matches the frozen scenario list`, () => {
      const run = SUITES[title] as () => BenchStats[];
      const stats = run();

      expect(stats.map((s) => s.name)).toEqual([...(EXPECTED_SCENARIOS[title] ?? [])]);

      for (const s of stats) {
        expect(Number.isFinite(s.nsPerOp.median)).toBe(true);
        expect(Number.isFinite(s.nsPerOp.mean)).toBe(true);
        expect(Number.isFinite(s.nsPerOp.max)).toBe(true);
        // p99 is withheld below the sample threshold rather than published as
        // the top sample under a percentile's name.
        expect(s.nsPerOp.p99).toBeUndefined();
        // Proves the overrides actually reached runBench — without this a
        // silently-ignored override would make the smoke run take 2 minutes.
        expect(s.samples).toBe(SMOKE_OVERRIDES.samples as number);
        expect(s.innerIters).toBe(SMOKE_OVERRIDES.innerIters as number);
        expect(s.warmupBatches).toBe(0);
      }
    });
  }

  test('a full-sample row does carry a p99', () => {
    const [row] = ecsBenches({ samples: P99_MIN_SAMPLES, innerIters: 1, warmupMs: 0 });
    expect(row?.samples).toBe(P99_MIN_SAMPLES);
    expect(Number.isFinite(row?.nsPerOp.p99)).toBe(true);
  });

  test('the live suites satisfy the contract the published doc is validated against', () => {
    const suites = EXPECTED_SUITE_TITLES.map((title) => ({
      title,
      results: (SUITES[title] as () => BenchStats[])().map((s) => ({ scenario: s.name })),
    }));
    expect(findContractViolations(suites)).toEqual([]);
  });
});

describe('workload stationarity', () => {
  // B16: these workloads used to integrate off the field while being measured,
  // so a "dense" scenario decayed into a sparse one mid-run and the median
  // depended on the sampler configuration. The bound is now machine-checked.
  test('integration entities stay inside the play field across many frames', () => {
    const state = buildState(200);
    for (let i = 0; i < 600; i++) frame(state);
    expect(integrationOutOfBounds(state)).toBe(0);
  });

  test('physics colliders stay inside the play field across many frames', () => {
    const dense = buildWorld(100, 'dense');
    for (let i = 0; i < 600; i++) stepAndMove(dense);
    expect(physicsOutOfBounds(dense)).toBe(0);

    const sparse = buildWorld(100, 'sparse');
    for (let i = 0; i < 600; i++) stepAndMove(sparse);
    expect(physicsOutOfBounds(sparse)).toBe(0);
  });

  test('the bullet curtain keeps its population inside the play field and keeps colliding', () => {
    const state = buildCurtain(400, 40);
    let starts = 0;
    state.world.onCollisionStart.add(() => starts++);
    for (let i = 0; i < 600; i++) curtainFrame(state);
    expect(curtainOutOfBoundsCount(state)).toBe(0);
    expect(state.world.size).toBe(441);
    // Bolts meet shots and the ship all run long; a curtain with no contacts
    // would time an empty narrowphase.
    expect(starts).toBeGreaterThan(100);
  });

  // The dynamics rows time a pile that has already settled. A pile still
  // falling, spilling out of its trough, thinning out or compacting while it
  // is measured would time a different contact count from sample to sample.
  test('the dynamics pile stays in its trough and keeps its touching pairs across many steps', () => {
    const state = buildDynamicsWorld(100);
    expect(state.world.bodies).toHaveLength(103);
    expect(dynamicsOutOfPileCount(state)).toBe(0);
    const pairs = dynamicsNearPairCount(state);
    // More than two near neighbours per box: a pile, not one layer on the floor.
    expect(pairs).toBeGreaterThan(200);

    for (let block = 0; block < 4; block++) {
      for (let i = 0; i < 300; i++) dynamicsStep(state);
      expect(dynamicsOutOfPileCount(state)).toBe(0);
      const now = dynamicsNearPairCount(state);
      expect(Math.abs(now - pairs) / pairs).toBeLessThan(0.1);
    }
  });

  // The animation, postfx and tilemap rows each claim a population that stays
  // live for the whole capture. If one drained — a tween completing, a timed
  // effect expiring — later samples would time an emptier frame than earlier ones.
  test('tweens never complete and animators keep playing across many frames', () => {
    const mgr = buildTweens(200);
    for (let i = 0; i < 600; i++) updateTweens(mgr, 1 / 60);
    expect(mgr.tweens).toHaveLength(200);
    expect(mgr.tweens.some((tw) => tw.done)).toBe(false);

    const animators = buildAnimators(200);
    for (let i = 0; i < 600; i++) animatorsRun(animators);
    expect(animators.every((a) => a.currentAnimation !== null && !a.finished)).toBe(true);
  });

  test('the postfx controller keeps its flash and timed effects live', () => {
    const controller = buildController();
    for (let i = 0; i < 600; i++) controller.update(1 / 60);
    const flash = controller.chain.get('grayscale-flash')?.uniforms;
    expect(flash?.kind === 'grayscale-flash' && flash.intensity > 0.99).toBe(true);
    for (const id of ['chromatic-aberration', 'god-rays', 'weather-clouds', 'crt']) {
      expect(controller.chain.get(id)?.enabled).toBe(true);
    }
  });

  test('chain iteration and buildPass see the five enabled effects, with every shader cached', () => {
    const enabled = buildEnabledState();
    enabledRun(enabled);
    expect(enabled.visited).toBe(5);

    const pass = buildPassState();
    const compiled = pass.stub.counters.runtimeEffectMake;
    for (let i = 0; i < 100; i++) buildPassRun(pass);
    expect(pass.passes).toBe(5);
    expect(compiled).toBe(5);
    expect(pass.stub.counters.runtimeEffectMake).toBe(compiled);
  });

  test('tilemap drawInto queues the same culled set every frame from a warm pool', () => {
    const state = buildDrawState();
    drawRun(state);
    const first = state.queued;
    const allocs = state.batch.allocCount;
    for (let i = 0; i < 100; i++) {
      drawRun(state);
      expect(state.queued).toBe(first);
    }
    // 51 x 38 visible ground cells, plus the decor drawn over a quarter of them.
    expect(first).toBeGreaterThan(51 * 38);
    expect(first).toBeLessThan(51 * 38 * 1.5);
    expect(state.batch.allocCount).toBe(allocs);
    expect(state.batch.count).toBe(0);
  });

  test('the render system queues every sprite each frame from a warm pool', () => {
    const state = buildRenderSystemState({ name: 'smoke', count: 300, zLayers: 3, innerIters: 1 });
    renderSystemRun(state);
    const allocs = state.batch.allocCount;
    for (let i = 0; i < 100; i++) {
      renderSystemRun(state);
      expect(state.queued).toBe(300);
    }
    expect(state.batch.allocCount).toBe(allocs);
    expect(state.batch.count).toBe(0);
  });

  test('coloured, fading particles draw in one atlas call per frame and allocate nothing once warm', () => {
    // Strict: a draw-surface member the stub does not account for throws.
    const state = buildParticlesDrawState({ name: 'smoke', n: 300, innerIters: 1 }, true);
    const { stub, batch, emitter } = state;

    // Every particle has its own age, so the frame holds many alphas and colours.
    const alphas = new Set(emitter.pool.particles.map((p) => emitter.pool.getAlpha(p)));
    const colours = new Set(emitter.pool.particles.map((p) => emitter.pool.getColor(p).g));
    expect(alphas.size).toBeGreaterThan(20);
    expect(colours.size).toBeGreaterThan(20);

    particlesDrawRun(state);
    particlesDrawRun(state);
    const first = state.queued;
    expect(first).toBeGreaterThan(250);
    const allocs = batch.allocCount;
    const created = emitter.pool.created;
    stub.reset();

    const FRAMES = 100;
    for (let i = 0; i < FRAMES; i++) {
      particlesDrawRun(state);
      expect(state.queued).toBe(first);
    }

    const c = stub.counters;
    // One run for the whole stream, whatever its alphas and colours.
    expect(c.drawAtlas).toBe(FRAMES);
    expect(c.drawImageRect).toBe(0);
    expect(c.drawRect).toBe(0);
    // No sprite command, no particle and no Skia object was created.
    expect(batch.allocCount).toBe(allocs);
    expect(emitter.pool.created).toBe(created);
    expect(cachedFactoryCalls(c)).toBe(0);
    expect(perFrameFactoryCalls(c)).toBe(0);
    expect(batch.count).toBe(0);
  });

  test('baked shapes draw in one atlas call per frame and allocate nothing once warm', () => {
    // Strict: a draw-surface member the stub does not account for throws.
    const state = buildShapesDrawState({ name: 'smoke', n: 300, specs: 8, innerIters: 1 }, true);
    const { stub, batch, atlas } = state;
    expect(new Set(atlas.cells).size).toBe(8);

    shapesDrawRun(state);
    shapesDrawRun(state);
    expect(state.queued).toBe(300);
    const allocs = batch.allocCount;
    stub.reset();

    const FRAMES = 100;
    for (let i = 0; i < FRAMES; i++) {
      shapesDrawRun(state);
      expect(state.queued).toBe(300);
    }

    const c = stub.counters;
    // One run for all 300 instances, whatever their spec, rotation and scale.
    expect(c.drawAtlas).toBe(FRAMES);
    expect(c.drawImageRect).toBe(0);
    expect(c.drawRect).toBe(0);
    // No sprite command and no Skia object was created.
    expect(batch.allocCount).toBe(allocs);
    expect(cachedFactoryCalls(c)).toBe(0);
    expect(perFrameFactoryCalls(c)).toBe(0);
    expect(batch.count).toBe(0);
  });

  test('vec2 outputs are identical frame to frame', () => {
    const state = buildVec2State(64);
    vec2Run(state);
    const snapshot = JSON.stringify([state.desired, state.steer, state.next, state.side]);
    for (let i = 0; i < 10; i++) vec2Run(state);
    expect(JSON.stringify([state.desired, state.steer, state.next, state.side])).toBe(snapshot);
  });

  // The ui-fx rows name a piece count and a run. A mesh that came back smaller,
  // or a frame cycle that drifted, would time a different workload than the row says.
  test('ui-fx fracture rows build the same non-empty mesh on every op', () => {
    for (const scenario of UI_FX_SCENARIOS.filter((s) => s.kind === 'fracture')) {
      const state = buildFractureState(scenario);
      fractureRun(state);
      const pieces = state.sink;
      // Radial glass returns at most `count` pieces, and more than half of them here.
      expect(pieces).toBeGreaterThan(scenario.n / 2);
      expect(pieces).toBeLessThanOrEqual(scenario.n);
      for (let i = 0; i < 5; i++) {
        fractureRun(state);
        expect(state.sink).toBe(pieces);
      }
    }
  });

  test('ui-fx pose rows hold their exact piece count and repeat every frame cycle', () => {
    for (const scenario of UI_FX_SCENARIOS.filter((s) => s.kind === 'pose')) {
      const state = buildPoseState(scenario);
      expect(state.mesh.count).toBe(scenario.n);
      // The cycle runs from every piece at home to the end of the run.
      expect(state.times[0]).toBe(0);
      expect(state.times[POSE_FRAME_CYCLE - 1]).toBeCloseTo(state.phys[TOTAL] as number, 6);
      // Full captures time whole cycles, never part of one.
      expect(scenario.innerIters % POSE_FRAME_CYCLE).toBe(0);

      const first: number[] = [];
      for (let f = 0; f < POSE_FRAME_CYCLE; f++) {
        poseRun(state);
        expect(Number.isFinite(state.sink)).toBe(true);
        first.push(state.sink);
      }
      // Pieces move during the run: a cycle of identical frames would time a still image.
      expect(new Set(first).size).toBeGreaterThan(POSE_FRAME_CYCLE / 2);
      for (let f = 0; f < POSE_FRAME_CYCLE; f++) {
        poseRun(state);
        expect(state.sink).toBe(first[f] as number);
      }
    }
  });

  test('ui-fx live sampling fills exactly the rows its row names', () => {
    for (const scenario of UI_FX_SCENARIOS.filter((s) => s.kind === 'live-samples')) {
      const state = buildLiveSamplesState(scenario);
      expect(state.compiled.duration).toBeCloseTo(0.35, 6);
      liveSamplesRun(state);
      expect(state.rows).toBe(scenario.n);
      expect(state.out.length).toBe(scenario.n * LIVE_POSE_STRIDE);
      const snapshot = Array.from(state.out);
      // An enter starts away from rest and ends on it.
      expect(snapshot[1]).not.toBe(0);
      expect(snapshot[(scenario.n - 1) * LIVE_POSE_STRIDE + 1]).toBeCloseTo(0, 6);
      liveSamplesRun(state);
      expect(Array.from(state.out)).toEqual(snapshot);
    }
  });

  // The EcsWide rows exist to time a World past 32 component types. A world
  // that stayed narrower, or a ring whose population drifted, would time
  // something else under the row's name.
  test('ecs.wide rows keep 128 types, four per entity, and a constant population', () => {
    expect(ECS_WIDE_TYPES).toBeGreaterThan(32);
    for (const scenario of ECS_WIDE_SCENARIOS) {
      const state = buildEcsWideState(scenario);
      const run = scenario.kind === 'churn' ? ecsWideChurnRun : ecsWideToggleRun;
      const held = (slot: number): number[] => {
        const id = state.alive[slot] as number;
        return state.defs.flatMap((def, t) => (state.world.has(id, def) ? [t] : []));
      };
      const expected = (slot: number): number[] =>
        ECS_WIDE_STRIDES.map((_, word) => ecsWideTypeOf(slot, word));

      expect(state.defs.length).toBe(ECS_WIDE_TYPES);
      expect(state.world.entityCount).toBe(scenario.n);
      // Every type is held by some entity, so every word of the archetype is in use.
      for (const def of state.defs) expect(state.world.query(def).count).toBeGreaterThan(0);
      const counts = state.queries.map((q) => q.count);
      expect(counts.every((c) => c > 0)).toBe(true);

      // Enough ops for the ring to wrap, so every slot has been churned or toggled.
      const ops = Math.ceil(scenario.n / scenario.changed) + 3;
      for (let i = 0; i < ops; i++) {
        run(state);
        expect(state.world.entityCount).toBe(scenario.n);
        expect(state.queries.map((q) => q.count)).toEqual(counts);
      }
      for (const slot of [0, 1, 31, 32, scenario.n - 1]) {
        expect(held(slot)).toEqual(expected(slot));
      }
    }
  });
});

describe('pathfinding fixtures', () => {
  // With no walls the two searches agree on the optimal diagonal. On the maze
  // they may not: JPS squeezes past a wall corner and A* refuses to (the
  // documented corner-cutting split in packages/pathfinding/README.md), so JPS
  // can only match or undercut A*. Either way the maze must force a far longer
  // route than the open diagonal, or the two rows are not measuring two ends of
  // the cost range.
  test('both searches route corner to corner on both layouts', () => {
    const cost = (algorithm: 'astar' | 'jps', layout: 'open' | 'maze'): number => {
      const state = buildSearchState(algorithm, layout);
      searchRun(state);
      expect(state.last).not.toBeNull();
      return state.last?.cost ?? Number.NaN;
    };
    const open = cost('astar', 'open');
    expect(open).toBeCloseTo(127 * Math.SQRT2, 6);
    expect(cost('jps', 'open')).toBeCloseTo(open, 6);

    const astarMaze = cost('astar', 'maze');
    const jpsMaze = cost('jps', 'maze');
    expect(astarMaze).toBeGreaterThan(open * 4);
    expect(jpsMaze).toBeGreaterThan(open * 4);
    expect(jpsMaze).toBeLessThanOrEqual(astarMaze);
  });
});

describe('isolated heap probe', () => {
  test('the probe body runs and reports the frozen scenario names', () => {
    const names = [500, 1000, 2000].map(
      (entities) =>
        runHeapProbe({
          entities,
          warmupBudgetMs: 0,
          blockFrames: 2,
          blocks: 2,
          gcRounds: 1,
        }).name,
    );
    expect(names).toEqual([...EXPECTED_HEAP_SCENARIOS]);
  });

  test('the probe reports structural invariants, not just a heap number', () => {
    const r = runHeapProbe({ entities: 200, warmupBudgetMs: 0, blockFrames: 4, blocks: 2 });
    expect(Number.isFinite(r.deltaBytes)).toBe(true);
    expect(r.blockBytesPerFrame).toHaveLength(2);
    expect(r.iterations).toBe(8);
    // The claim the heap number cannot make on its own.
    expect(r.spriteBatchAllocs).toBe(0);
    expect(r.particlesCreated).toBe(0);
    expect(r.outOfBounds).toBe(0);
  });

  test('the CLI form runs in a real subprocess and emits one JSON line', () => {
    // The command the capture itself spawns, with the warm-up limit it would hand on.
    const proc = Bun.spawnSync(
      [
        ...heapProbeCommand(100, ['--warmup-ms', '1']),
        '--block-frames',
        '2',
        '--blocks',
        '2',
        '--gc-rounds',
        '1',
      ],
      { cwd: resolve(srcDir(), '..'), stdout: 'pipe', stderr: 'pipe' },
    );
    expect(proc.exitCode).toBe(0);
    const line = proc.stdout.toString().trim().split('\n').pop() ?? '';
    const parsed = JSON.parse(line) as { name: string; outOfBounds: number };
    expect(parsed.name).toBe('integration.heap   100 entities');
    expect(parsed.outOfBounds).toBe(0);
  }, 30_000);
});

describe('contract validation', () => {
  const good = [
    { title: 'ECS', results: (EXPECTED_SCENARIOS.ECS ?? []).map((scenario) => ({ scenario })) },
  ];

  test('a renamed scenario is reported, not tolerated', () => {
    const renamed = [
      { title: 'ECS', results: [{ scenario: 'ecs.tick  1000 entities (Pos+Vel)' }] },
    ];
    const problems = findContractViolations(renamed);
    expect(problems.some((p) => p.includes('missing scenario: ecs.step  1000'))).toBe(true);
    expect(problems.some((p) => p.includes('unexpected scenario: ecs.tick'))).toBe(true);
    expect(problems.some((p) => p.includes('headline prefix "ecs.step  1000"'))).toBe(true);
  });

  test('a dropped suite is reported', () => {
    expect(findContractViolations(good).some((p) => p === 'missing suite: Render')).toBe(true);
  });

  test('a duplicated headline scenario is reported — an ambiguous headline is not publishable', () => {
    const dupe = [
      {
        title: 'ECS',
        results: [
          ...(EXPECTED_SCENARIOS.ECS ?? []).map((scenario) => ({ scenario })),
          { scenario: 'ecs.step  1000 entities (Pos+Vel)' },
        ],
      },
    ];
    expect(
      findContractViolations(dupe).some((p) =>
        p.includes('matches 2 scenarios, expected exactly 1'),
      ),
    ).toBe(true);
  });
});
