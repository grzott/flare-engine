import type { ComponentDef, Query, World } from '@flare-engine/ecs';

// One singleton Query per (world, component definition), memoized so repeat serializeScene
// calls reuse them instead of registering a fresh (leaked) query each call.
// Queries auto-update, so reuse always reflects current world state. Bounded: at
// most one query per distinct component per world, all released when the world is
// garbage-collected (the WeakMap holds no strong ref beyond the world's lifetime).
const singletonQueries = new WeakMap<World, Map<ComponentDef<unknown>, Query>>();

function singletonQuery(world: World, def: ComponentDef<unknown>): Query {
  let byComponent = singletonQueries.get(world);
  if (byComponent === undefined) {
    byComponent = new Map();
    singletonQueries.set(world, byComponent);
  }
  let q = byComponent.get(def);
  if (q === undefined) {
    q = world.query(def);
    byComponent.set(def, q);
  }
  return q;
}

/**
 * A single entity in a snapshot. Component names come from `ComponentDef.name`.
 */
export interface SceneSnapshotEntity {
  id: number;
  components: Record<string, unknown>;
}

export interface SceneSnapshot {
  entities: SceneSnapshotEntity[];
}

function isTypedArray(value: object): value is ArrayBufferView {
  return ArrayBuffer.isView(value) && !(value instanceof DataView);
}

// The `slice` every typed array inherits. A typed array's own `slice` cannot be
// trusted to copy: Node's and Bun's `Buffer` overrides it to return a view on
// the same memory.
const sliceTypedArray: (this: ArrayBufferView) => ArrayBufferView = Uint8Array.prototype.slice;

// Copies what `snapshotsEqual` compares structurally: plain objects, arrays and
// typed arrays. `seen` maps each source object to its copy, so a value that is
// referenced twice, or refers to itself, is copied once.
function copyValue(value: unknown, seen: Map<object, unknown>): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const done = seen.get(value);
  if (done !== undefined) return done;
  if (Array.isArray(value)) {
    const out: unknown[] = new Array(value.length);
    seen.set(value, out);
    for (let i = 0; i < value.length; i++) out[i] = copyValue(value[i], seen);
    return out;
  }
  if (isTypedArray(value)) {
    const out = sliceTypedArray.call(value);
    seen.set(value, out);
    return out;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const source = value as Record<string, unknown>;
  const out: Record<string, unknown> = proto === null ? Object.create(null) : {};
  seen.set(value, out);
  for (const key of Object.keys(source)) out[key] = copyValue(source[key], seen);
  return out;
}

/**
 * Serialize every entity that has at least one of the supplied components into
 * a stable, deterministic snapshot. Entities are sorted by id; component keys
 * are inserted in the order the components are passed.
 *
 * Component data is copied, so a snapshot keeps its values while the world
 * goes on mutating its components in place. The copy covers plain objects,
 * arrays and typed arrays (a `Buffer` included), at any depth. Anything else
 * (a function, a class instance, a `Date`, a `Map`, a `Set`) is kept by
 * reference and still follows the world. A value that is referenced twice, or
 * refers to itself, is copied once and keeps that shape.
 */
export function serializeScene(
  world: World,
  components: readonly ComponentDef<unknown>[],
): SceneSnapshot {
  // Collect every entity that has ANY of the supplied components (union of the
  // per-component queries). A separate ALL query would be redundant — anything
  // matching ALL already matches each singleton.
  const ids = new Set<number>();
  for (const def of components) {
    for (const id of singletonQuery(world, def)) ids.add(id);
  }

  const sortedIds = [...ids].sort((a, b) => a - b);
  const entities: SceneSnapshotEntity[] = [];
  const seen = new Map<object, unknown>();
  for (const id of sortedIds) {
    const comps: Record<string, unknown> = {};
    for (const def of components) {
      if (world.has(id, def)) comps[def.name] = copyValue(world.get(id, def), seen);
    }
    entities.push({ id, components: comps });
  }
  return { entities };
}

/**
 * Deep-equal comparison good enough for snapshot assertions. Compares plain
 * objects, arrays, and primitives — no Date, Map or Set.
 * Primitives are compared with `Object.is`, so `NaN` equals `NaN` and `0` does
 * not equal `-0`. An array never equals a plain object, whatever its keys.
 * Values that refer to themselves are compared by their shape: each pair of
 * objects is walked once.
 */
export function snapshotsEqual(a: SceneSnapshot, b: SceneSnapshot): boolean {
  return deepEqual(a, b, new Map());
}

// `compared` holds every pair of objects the walk has entered. Meeting a pair
// again means it is still being walked, which is how a cyclic value comes back
// to itself, or that it was found equal: one unequal pair ends the whole walk.
function deepEqual(a: unknown, b: unknown, compared: Map<object, Set<object>>): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if (a === null || b === null) return false;
  let partners = compared.get(a);
  if (partners === undefined) {
    partners = new Set();
    compared.set(a, partners);
  } else if (partners.has(b)) {
    return true;
  }
  partners.add(b);
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i], compared)) return false;
    }
    return true;
  }
  if (Array.isArray(b)) return false;
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao);
  const bk = Object.keys(bo);
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    if (!Object.hasOwn(bo, k)) return false;
    if (!deepEqual(ao[k], bo[k], compared)) return false;
  }
  return true;
}
