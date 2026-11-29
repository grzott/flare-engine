import {
  type CompiledLive,
  compileLive,
  disintegrate,
  FRAG_STRIDE,
  type FractureMesh,
  type FragmentPose,
  type FragmentSpec,
  fragmentPoseInto,
  generateFracture,
  initFragmentsInto,
  LIVE_POSE_STRIDE,
  PHYS_LEN,
  packPhysicsInto,
  sampleLivePosesInto,
  shatter,
  slide,
  TOTAL,
} from '@flare-engine/ui-fx/core';
import { type BenchOverrides, type BenchStats, runBench } from './harness.js';
import {
  LIVE_SAMPLE_FPS,
  POSE_FRAME_CYCLE,
  UI_FX_SCENARIOS,
  type UiFxScenario,
} from './scenarios/ui-fx.js';

export type FractureState = {
  readonly spec: FragmentSpec;
  readonly width: number;
  readonly height: number;
  /** The piece count of the last mesh, so the call cannot be dropped as dead. */
  sink: number;
};

/** `shatter`'s own fragment spec at `count: n`: radial glass, which has no press point here. */
export function buildFractureState(scenario: UiFxScenario): FractureState {
  const spec = shatter({ fragment: { count: scenario.n } }).fragment;
  return { spec, width: scenario.width, height: scenario.height, sink: 0 };
}

/**
 * One uncached `generateFracture`: no cache is passed, so every op builds the
 * mesh. Its typed arrays are the engine's own allocation and part of the cost.
 */
export function fractureRun(state: FractureState): void {
  state.sink = generateFracture(state.spec, state.width, state.height).count;
}

export type PoseState = {
  readonly mesh: FractureMesh;
  readonly state: Float32Array;
  readonly phys: Float32Array;
  readonly pose: FragmentPose;
  /** Seconds into the run of each frame of the cycle. */
  readonly times: Float64Array;
  frame: number;
  sink: number;
};

/**
 * `n` pieces of a `'grid'` mesh, launched by the scenario's preset. The grid
 * gives an exact count at any size, where `'cells'` stops at 3000; the pose
 * function reads only the launch state, never the mesh, so the pattern does
 * not change what is timed.
 */
export function buildPoseState(scenario: UiFxScenario): PoseState {
  const { n, width, height } = scenario;
  const preset = scenario.motion === 'shatter' ? shatter() : disintegrate();
  const mesh = generateFracture({ ...preset.fragment, pattern: 'grid', count: n }, width, height);
  const state = new Float32Array(mesh.count * FRAG_STRIDE);
  initFragmentsInto(mesh, preset, width, height, null, state);
  const phys = packPhysicsInto(preset, new Float32Array(PHYS_LEN));
  const total = phys[TOTAL] as number;
  const times = new Float64Array(POSE_FRAME_CYCLE);
  for (let f = 0; f < POSE_FRAME_CYCLE; f++) times[f] = (total * f) / (POSE_FRAME_CYCLE - 1);
  return {
    mesh,
    state,
    phys,
    pose: { x: 0, y: 0, rotation: 0, scale: 1, alpha: 1 },
    times,
    frame: 0,
    sink: 0,
  };
}

/**
 * One frame of a forward run: the pose of every piece at that frame's time.
 * Frames cycle through the whole run, from every piece at home to every piece
 * at the end of its life, so a row is the mean frame of a run and not its
 * cheapest or dearest moment. The cycle repeats exactly, which keeps the
 * workload the same from the first sample to the last.
 */
export function poseRun(s: PoseState): void {
  const { state, phys, pose } = s;
  const count = s.mesh.count;
  const t = s.times[s.frame] as number;
  let sink = 0;
  for (let i = 0; i < count; i++) {
    fragmentPoseInto(state, i, t, phys, pose);
    sink += pose.x + pose.y + pose.rotation + pose.scale + pose.alpha;
  }
  s.sink = sink;
  s.frame = (s.frame + 1) % POSE_FRAME_CYCLE;
}

export type LiveSamplesState = {
  readonly compiled: CompiledLive;
  readonly out: Float32Array;
  rows: number;
};

/** The default `slide`, 0.35 s, compiled once: `compileLive` is not timed. */
export function buildLiveSamplesState(scenario: UiFxScenario): LiveSamplesState {
  const compiled = compileLive(slide(), scenario.width, scenario.height, false);
  return { compiled, out: new Float32Array(scenario.n * LIVE_POSE_STRIDE), rows: 0 };
}

/** One enter direction sampled into a reused buffer, what the web driver does once per run. */
export function liveSamplesRun(s: LiveSamplesState): void {
  s.rows = sampleLivePosesInto(s.compiled, 1, LIVE_SAMPLE_FPS, s.out);
}

function benchFor(scenario: UiFxScenario, overrides?: BenchOverrides): BenchStats {
  const { name, innerIters } = scenario;
  switch (scenario.kind) {
    case 'fracture':
      return runBench(
        { name, setup: () => buildFractureState(scenario), run: fractureRun, innerIters },
        overrides,
      );
    case 'pose':
      return runBench(
        { name, setup: () => buildPoseState(scenario), run: poseRun, innerIters },
        overrides,
      );
    case 'live-samples':
      return runBench(
        { name, setup: () => buildLiveSamplesState(scenario), run: liveSamplesRun, innerIters },
        overrides,
      );
  }
}

export function uiFxBenches(overrides?: BenchOverrides): BenchStats[] {
  return UI_FX_SCENARIOS.map((scenario) => benchFor(scenario, overrides));
}
