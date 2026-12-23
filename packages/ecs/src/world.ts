import type { ComponentDef } from './component.js';
import { bindQueryFactory, type Query, QueryBuilder, WorldQuery } from './query.js';

interface ComponentSlot {
  /** Which 32-bit word of an archetype holds this type: its registration index / 32. */
  readonly word: number;
  readonly bit: number;
  readonly store: Map<number, unknown>; // entityId → data
}

const INITIAL_ROWS = 64;
const NO_DEFS: readonly ComponentDef<unknown>[] = [];

/**
 * World is the central ECS container.
 *
 * Entities are integer IDs. Components are stored in per-component Maps.
 * Archetype bitmasks enable fast query matching.
 */
export class World {
  // An archetype is as many 32-bit words as the World's registered component types
  // need. Word 0 lives in `archetypes` as a plain number, so a World with 32 types
  // or fewer works on numbers alone. Once a 33rd type is registered, every live
  // entity also owns a row of `highWords` words in the `high` buffer, holding
  // words 1 and up; rows are recycled, so add and remove never allocate.
  private nextId = 1;
  private archetypes = new Map<number, number>(); // entityId → word 0 of its archetype
  private slots = new Map<ComponentDef<unknown>, ComponentSlot>();
  private stores = new Map<ComponentDef<unknown>, Map<number, unknown>>();
  /** Stores in registration order, so a type's index is `word * 32 + bit position`. */
  private storesByBit: Map<number, unknown>[] = [];
  /** Archetype words beyond the first; 0 until a 33rd type is registered. */
  private highWords = 0;
  /** Row-major: the entity in row `r` has word `w` (1 and up) at `r * highWords + w - 1`. */
  private high = new Int32Array(0);
  private rows = new Map<number, number>(); // entityId → row, filled only while highWords > 0
  private freeRows: number[] = [];
  private rowCount = 0;
  private rowCapacity = 0;
  private queries: WorldQuery[] = [];
  private queryIterDepth = 0;
  /**
   * Bumped by every notify and by every widening, so a notify loop can tell that a
   * handler ran another notify or changed the World's width.
   */
  private notifyEpoch = 0;
  private pendingQueryRemove: WorldQuery[] | null = null;
  /** Registered queries that match an entity with no component, so spawn() must notify. */
  private bareQueries = 0;
  private systems: {
    fn: (world: World, dt: number) => void;
    priority: number;
    /** Set by a removeSystem during a step; the entry leaves the list when the step ends. */
    removed: boolean;
  }[] = [];
  private systemsSorted = false;
  private stepDepth = 0;
  private systemRemovePending = false;

  /** Create a new entity. Returns the entity ID. */
  spawn(): number {
    const id = this.nextId++;
    this.archetypes.set(id, 0);
    if (this.highWords !== 0) this.claimRow(id);
    if (this.bareQueries !== 0) this.notifyQueries(id, 0, false);
    return id;
  }

  /** Remove an entity and all its components. */
  destroy(entityId: number): void {
    const arch = this.archetypes.get(entityId);
    if (arch === undefined) return;

    // Clear the lowest set bit each pass, so only the stores this entity is in are touched.
    for (let m = arch; m !== 0; m &= m - 1) {
      this.storesByBit[31 - Math.clz32(m & -m)]?.delete(entityId);
    }
    if (this.highWords !== 0) this.releaseRow(entityId);

    this.archetypes.delete(entityId);

    this.notifyQueries(entityId, 0, true);
  }

  /** Add a component to an entity. */
  add<T>(entityId: number, def: ComponentDef<T>, data?: T): void {
    const arch = this.archetypes.get(entityId);
    if (arch === undefined) return;

    const slot = this.slotFor(def);
    slot.store.set(entityId, data !== undefined ? data : def.create());

    if (slot.word === 0) {
      const newArch = arch | slot.bit;
      this.archetypes.set(entityId, newArch);
      this.notifyQueries(entityId, newArch, false);
    } else {
      const at = this.highOffset(entityId) + slot.word - 1;
      this.high[at] = (this.high[at] as number) | slot.bit;
      this.notifyQueries(entityId, arch, false);
    }
  }

  /** Remove a component from an entity. */
  remove<T>(entityId: number, def: ComponentDef<T>): void {
    const arch = this.archetypes.get(entityId);
    if (arch === undefined) return;

    const slot = this.slots.get(def);
    if (slot === undefined) return;
    slot.store.delete(entityId);

    if (slot.word === 0) {
      const newArch = arch & ~slot.bit;
      this.archetypes.set(entityId, newArch);
      this.notifyQueries(entityId, newArch, false);
    } else {
      const at = this.highOffset(entityId) + slot.word - 1;
      this.high[at] = (this.high[at] as number) & ~slot.bit;
      this.notifyQueries(entityId, arch, false);
    }
  }

  /** Get component data for an entity. */
  get<T>(entityId: number, def: ComponentDef<T>): T | undefined {
    return this.stores.get(def)?.get(entityId) as T | undefined;
  }

  /** Check if entity has a component. */
  has(entityId: number, def: ComponentDef<unknown>): boolean {
    const slot = this.slots.get(def);
    if (slot === undefined) return false;
    const arch = this.archetypes.get(entityId);
    if (arch === undefined) return false;
    if (slot.word === 0) return (arch & slot.bit) !== 0;
    return ((this.high[this.highOffset(entityId) + slot.word - 1] as number) & slot.bit) !== 0;
  }

  /**
   * The slot a definition holds in this World, assigned on first use, in order:
   * the n-th definition a World meets gets bit `n % 32` of word `n / 32`. The
   * definition object is the key, so two definitions never share a slot,
   * whichever copy of the package made them.
   */
  private slotFor(def: ComponentDef<unknown>): ComponentSlot {
    const known = this.slots.get(def);
    if (known !== undefined) return known;

    const index = this.storesByBit.length;
    const word = index >>> 5;
    if (word > this.highWords) this.widen();

    const slot: ComponentSlot = { word, bit: 1 << (index & 31), store: new Map() };
    this.slots.set(def, slot);
    this.stores.set(def, slot.store);
    this.storesByBit.push(slot.store);
    return slot;
  }

  /**
   * Add one word to every archetype. Existing queries need no update: a query's
   * masks end at the last word it names, and the new word is zero for every entity.
   */
  private widen(): void {
    const stride = this.highWords;
    if (stride === 0) {
      for (const entityId of this.archetypes.keys()) {
        this.rows.set(entityId, this.rowCount++);
      }
      this.rowCapacity = Math.max(INITIAL_ROWS, this.rowCount);
    }
    const next = new Int32Array(this.rowCapacity * (stride + 1));
    for (let row = 0; row < this.rowCount; row++) {
      for (let w = 0; w < stride; w++) {
        next[row * (stride + 1) + w] = this.high[row * stride + w] as number;
      }
    }
    this.high = next;
    this.highWords = stride + 1;
    // A handler can widen the World without a notify, by building a query on a new
    // type. A notify loop still walking must then drop the width it read: that query
    // is in its path, and its masks reach into the word just added.
    this.notifyEpoch++;
  }

  /** Give a new entity a zeroed row, reusing a released one when there is one. */
  private claimRow(entityId: number): void {
    const stride = this.highWords;
    let row = this.freeRows.pop();
    if (row === undefined) {
      // Rows at and past rowCount have never been written, so they are still zero.
      row = this.rowCount++;
      if (row === this.rowCapacity) {
        this.rowCapacity *= 2;
        const next = new Int32Array(this.rowCapacity * stride);
        next.set(this.high);
        this.high = next;
      }
    } else {
      this.high.fill(0, row * stride, (row + 1) * stride);
    }
    this.rows.set(entityId, row);
  }

  /** Empty the stores named by a destroyed entity's words 1 and up, and recycle its row. */
  private releaseRow(entityId: number): void {
    const row = this.rows.get(entityId) as number;
    const offset = row * this.highWords;
    for (let w = 0; w < this.highWords; w++) {
      const base = (w + 1) * 32;
      for (let m = this.high[offset + w] as number; m !== 0; m &= m - 1) {
        this.storesByBit[base + 31 - Math.clz32(m & -m)]?.delete(entityId);
      }
    }
    this.rows.delete(entityId);
    this.freeRows.push(row);
  }

  /** Where a live entity's words 1 and up start in `high`. Only valid while `highWords > 0`. */
  private highOffset(entityId: number): number {
    return (this.rows.get(entityId) as number) * this.highWords;
  }

  /** One element per archetype word, word 0 first. */
  private maskOf(defs: readonly ComponentDef<unknown>[]): Int32Array {
    const mask = new Int32Array(this.highWords + 1);
    for (const def of defs) {
      const slot = this.slotFor(def);
      mask[slot.word] = (mask[slot.word] as number) | slot.bit;
    }
    return mask;
  }

  /** Build an unregistered query. */
  private createQuery(
    required: readonly ComponentDef<unknown>[],
    excluded: readonly ComponentDef<unknown>[],
  ): WorldQuery {
    // Assign every slot before sizing either mask, so both come out at the final width.
    for (const def of required) this.slotFor(def);
    for (const def of excluded) this.slotFor(def);
    return new WorldQuery(this.maskOf(required), this.maskOf(excluded));
  }

  /** Check if entity exists. */
  exists(entityId: number): boolean {
    return this.archetypes.has(entityId);
  }

  /** Number of live entities. */
  get entityCount(): number {
    return this.archetypes.size;
  }

  /**
   * Walk every live entity ID. Iterates the live archetype map directly, with no
   * array snapshot. Archetype changes (add/remove component) keep the same entity
   * keys, so iteration is stable across them. Destroying entities inside the
   * callback is safe, but entities spawned inside it are visited in the same pass
   * (live Map iteration) — don't spawn from within.
   */
  forEachEntity(cb: (entity: number) => void): void {
    for (const entityId of this.archetypes.keys()) {
      cb(entityId);
    }
  }

  /**
   * Create a query. Queries auto-update as entities change.
   * Use the QueryBuilder-style chaining:
   *   world.query(Position, Velocity)
   * Or use the builder:
   *   world.queryBuilder().with(Position).without(Dead).build()
   */
  query(...components: ComponentDef<unknown>[]): Query {
    const q = this.createQuery(components, NO_DEFS);
    this.register(q);
    return q;
  }

  /** Create a QueryBuilder for complex queries (with/without). */
  queryBuilder(): QueryBuilder {
    return bindQueryFactory(new QueryBuilder((q) => this.register(q)), (required, excluded) =>
      this.createQuery(required, excluded),
    );
  }

  /** Track a query this World built and populate it with the entities that already match. */
  private register(q: Query): void {
    if (!(q instanceof WorldQuery)) return;
    this.queries.push(q);
    if (q._matchesBare) this.bareQueries++;
    if (this.highWords === 0) {
      for (const [entityId, arch] of this.archetypes) {
        q._check(entityId, arch);
      }
    } else {
      for (const [entityId, arch] of this.archetypes) {
        q._checkWide(entityId, arch, this.high, this.highOffset(entityId));
      }
    }
  }

  /**
   * Dispose a query created by `query()` or `queryBuilder().build()`. Afterwards
   * the world stops updating it, so it no longer costs spawn/add/remove iteration
   * time. The query is left inert — drop the reference to let it be collected.
   *
   * Safe to call from within a Query signal handler (e.g. a one-shot
   * `onEntityAdded` that disposes its own query): the removal is deferred until
   * the in-progress mutation finishes iterating, so no other query is skipped.
   */
  removeQuery(q: Query): void {
    if (!(q instanceof WorldQuery)) return;
    if (this.queryIterDepth > 0) {
      if (this.pendingQueryRemove === null) this.pendingQueryRemove = [];
      this.pendingQueryRemove.push(q);
      return;
    }
    this.unregister(q);
  }

  private unregister(q: WorldQuery): void {
    const idx = this.queries.indexOf(q);
    if (idx === -1) return;
    this.queries.splice(idx, 1);
    if (q._matchesBare) this.bareQueries--;
  }

  /** Notify queries in order, deferring any removeQuery until the loop unwinds. */
  private notifyQueries(entityId: number, arch: number, destroyed: boolean): void {
    this.queryIterDepth++;
    let epoch = ++this.notifyEpoch;
    try {
      if (destroyed) {
        for (const query of this.queries) {
          query._remove(entityId);
        }
        return;
      }
      // Read once and kept together: a signal handler that registers a 33rd, 65th, …
      // type swaps `high` for a wider buffer, and this offset belongs to the current one.
      let word0 = arch;
      let wide = this.highWords !== 0;
      let high = this.high;
      let offset = wide ? this.highOffset(entityId) : 0;
      for (const query of this.queries) {
        if (wide) query._checkWide(entityId, word0, high, offset);
        else query._check(entityId, word0);
        if (this.notifyEpoch === epoch) continue;
        // A signal handler mutated the World or widened it. If it destroyed this
        // entity, checking the rest would put a dead id back; otherwise check them
        // against what the entity holds now, at the World's current width.
        const current = this.archetypes.get(entityId);
        if (current === undefined) return;
        epoch = this.notifyEpoch;
        word0 = current;
        wide = this.highWords !== 0;
        high = this.high;
        offset = wide ? this.highOffset(entityId) : 0;
      }
    } finally {
      this.endQueryIteration();
    }
  }

  /** @internal End a query-notify loop; flush any removeQuery deferred during it. */
  private endQueryIteration(): void {
    this.queryIterDepth--;
    if (this.queryIterDepth === 0 && this.pendingQueryRemove !== null) {
      for (const q of this.pendingQueryRemove) this.unregister(q);
      this.pendingQueryRemove.length = 0;
    }
  }

  /** Register a system function. Lower priority runs first. */
  addSystem(fn: (world: World, dt: number) => void, priority = 0): void {
    this.systems.push({ fn, priority, removed: false });
    this.systemsSorted = false;
  }

  /**
   * Remove a system. Safe to call from a system during `step()`: the removed system does not run
   * again, and every other system still runs in that step.
   */
  removeSystem(fn: (world: World, dt: number) => void): void {
    const idx = this.systems.findIndex((s) => s.fn === fn && !s.removed);
    const sys = this.systems[idx];
    if (sys === undefined) return;
    if (this.stepDepth === 0) {
      this.systems.splice(idx, 1);
      return;
    }
    // Splicing here would shift the systems after it under the walk in step()
    sys.removed = true;
    this.systemRemovePending = true;
  }

  /** Run all systems in priority order. */
  step(dt: number): void {
    if (!this.systemsSorted) {
      this.systems.sort((a, b) => a.priority - b.priority);
      this.systemsSorted = true;
    }
    const systems = this.systems;
    this.stepDepth++;
    try {
      for (let i = 0; i < systems.length; i++) {
        const sys = systems[i];
        if (sys !== undefined && !sys.removed) sys.fn(this, dt);
      }
    } finally {
      this.stepDepth--;
      if (this.stepDepth === 0 && this.systemRemovePending) this.dropRemovedSystems();
    }
  }

  private dropRemovedSystems(): void {
    const systems = this.systems;
    let kept = 0;
    for (let i = 0; i < systems.length; i++) {
      const sys = systems[i];
      if (sys !== undefined && !sys.removed) systems[kept++] = sys;
    }
    systems.length = kept;
    this.systemRemovePending = false;
  }
}
