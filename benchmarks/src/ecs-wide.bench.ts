import { type ComponentDef, defineComponent, type Query, World } from '@flare-engine/ecs';
import { type BenchOverrides, type BenchStats, runBench } from './harness.js';
import {
  ECS_WIDE_EXCLUDED_OFFSET,
  ECS_WIDE_QUERIES,
  ECS_WIDE_REQUIRED_STEP,
  ECS_WIDE_SCENARIOS,
  ECS_WIDE_STRIDES,
  ECS_WIDE_TYPES,
  ECS_WIDE_WORD,
  type EcsWideScenario,
} from './scenarios/ecs-wide.js';

export type EcsWideState = {
  readonly world: World;
  readonly defs: readonly ComponentDef<undefined>[];
  readonly queries: readonly Query[];
  /** Ring of live entity ids; `cursor` is the slot the next change lands on. */
  readonly alive: number[];
  readonly changed: number;
  cursor: number;
};

/** The type ring slot `slot` holds in word `word`. */
export function ecsWideTypeOf(slot: number, word: number): number {
  return word * ECS_WIDE_WORD + ((slot * (ECS_WIDE_STRIDES[word] as number)) % ECS_WIDE_WORD);
}

function addComponents(state: EcsWideState, id: number, slot: number): void {
  for (let word = 0; word < ECS_WIDE_STRIDES.length; word++) {
    state.world.add(id, state.defs[ecsWideTypeOf(slot, word)] as ComponentDef<undefined>);
  }
}

/**
 * Every component is a tag, so no row allocates a payload and none is GC-bound.
 * All 128 types are registered, in order, before the queries and the entities
 * exist: the World is at its full width for the whole measurement, and growing
 * it is not what these rows time.
 */
export function buildEcsWideState(scenario: EcsWideScenario): EcsWideState {
  const world = new World();
  const defs = Array.from({ length: ECS_WIDE_TYPES }, (_, i) => defineComponent(`Wide${i}`));
  const registrar = world.spawn();
  for (const def of defs) world.add(registrar, def);
  world.destroy(registrar);

  const queries: Query[] = [];
  for (let k = 0; k < ECS_WIDE_QUERIES; k++) {
    const required = k * ECS_WIDE_REQUIRED_STEP;
    const excluded = (required + ECS_WIDE_EXCLUDED_OFFSET) % ECS_WIDE_TYPES;
    queries.push(
      world
        .queryBuilder()
        .with(defs[required] as ComponentDef<undefined>)
        .without(defs[excluded] as ComponentDef<undefined>)
        .build(),
    );
  }

  const state: EcsWideState = {
    world,
    defs,
    queries,
    alive: [],
    changed: scenario.changed,
    cursor: 0,
  };
  for (let slot = 0; slot < scenario.n; slot++) {
    const id = world.spawn();
    addComponents(state, id, slot);
    state.alive.push(id);
  }
  return state;
}

/**
 * Destroys the oldest entities of the ring and spawns their successors. A slot's
 * components depend on the slot alone, so the population each query sees is the
 * same after every op. Destroying the oldest, as the `ECS` churn rows do, puts
 * the removed id at an arbitrary offset inside each query's array.
 */
export function ecsWideChurnRun(state: EcsWideState): void {
  const { world, alive } = state;
  for (let i = 0; i < state.changed; i++) {
    const slot = state.cursor;
    world.destroy(alive[slot] as number);
    const id = world.spawn();
    addComponents(state, id, slot);
    alive[slot] = id;
    state.cursor = (slot + 1) % alive.length;
  }
}

/** Removes each entity's last-word component and adds it back: no spawn, no destroy. */
export function ecsWideToggleRun(state: EcsWideState): void {
  const { world, alive, defs } = state;
  const word = ECS_WIDE_STRIDES.length - 1;
  for (let i = 0; i < state.changed; i++) {
    const slot = state.cursor;
    const id = alive[slot] as number;
    const def = defs[ecsWideTypeOf(slot, word)] as ComponentDef<undefined>;
    world.remove(id, def);
    world.add(id, def);
    state.cursor = (slot + 1) % alive.length;
  }
}

export function ecsWideBenches(overrides?: BenchOverrides): BenchStats[] {
  return ECS_WIDE_SCENARIOS.map((scenario) =>
    runBench(
      {
        name: scenario.name,
        setup: () => buildEcsWideState(scenario),
        run: scenario.kind === 'churn' ? ecsWideChurnRun : ecsWideToggleRun,
        innerIters: scenario.innerIters,
      },
      overrides,
    ),
  );
}
