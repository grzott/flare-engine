import { Signal } from '@flare-engine/events';
import type { ComponentDef } from './component.js';

/**
 * The entities of one World that hold every required component and none of the
 * excluded ones. A World creates it (`world.query()`, `world.queryBuilder()`)
 * and keeps it up to date; it cannot be constructed directly.
 *
 * Two ways to walk the matches:
 * - `entities` — the live id array, for an indexed `for` loop. Allocates
 *   nothing; this is the form for systems and anything else that runs per frame.
 * - `for...of` — the convenience form. It creates an iterator, and on Hermes
 *   (React Native) one `{ value, done }` object per entity per pass, so keep
 *   it off the frame path.
 */
export abstract class Query {
  /** Fires when an entity is added to this query's results. */
  abstract readonly onEntityAdded: Signal<number>;
  /** Fires when an entity is removed from this query's results. */
  abstract readonly onEntityRemoved: Signal<number>;

  /**
   * Matching entity IDs — the live array, not a copy, so reading it allocates
   * nothing and it reflects every add and remove as it happens. Walk it by
   * index on hot paths:
   *
   *   const ids = query.entities;
   *   for (let i = 0; i < ids.length; i++) { const id = ids[i]!; ... }
   *
   * Because it is live, destroying an entity or changing its components mid-walk
   * swap-removes from this array under the loop and skips an entity: collect
   * first and act after, as the built-in systems do.
   *
   * Order is not guaranteed. Entities are appended as they begin matching and
   * removed by swapping the last element into the hole, so the order reflects
   * match history, not id. It was previously documented as "sorted", which was
   * never true: an entity that starts matching later has always landed after
   * entities with higher ids (spawn 1,2,3 then add the missing component to 3
   * first and the array reads `[3, 1, 2]`).
   *
   * The one consumer that cares is `render-system`, whose `sortByDrawOrder` is
   * a *stable* insertion sort on `z` alone — so this order is the tie-break
   * between equal-`z` sprites. It is deliberately not a guarantee: depend on
   * `z`, not on the order entities happen to occupy here.
   */
  abstract get entities(): readonly number[];

  /**
   * Iterate matching entity IDs. Convenience form: it allocates an iterator,
   * and on Hermes a result object per entity — walk `entities` by index on
   * hot paths.
   */
  abstract [Symbol.iterator](): IterableIterator<number>;

  /** Number of matching entities. */
  abstract get count(): number;

  /** Check if an entity matches this query. */
  abstract has(entityId: number): boolean;
}

/**
 * The Query a World builds (not exported from the package). It carries the
 * masks, whose shape is the World's business: bit `i` of word `w` stands for the
 * World's `w * 32 + i`-th registered component type.
 *
 * Word 0 is a plain number, so a World with 32 types or fewer matches with two
 * integer ANDs. `requiredHigh` / `excludedHigh` hold words 1 and up, and stop at
 * the last word this query names; both are null when it names none. A word past
 * their end is all zeros, which is why a query stays correct as its World widens.
 */
export class WorldQuery extends Query {
  readonly onEntityAdded: Signal<number> = new Signal<number>();
  readonly onEntityRemoved: Signal<number> = new Signal<number>();

  private readonly required: number;
  private readonly excluded: number;
  private readonly requiredHigh: Int32Array | null;
  private readonly excludedHigh: Int32Array | null;
  /**
   * Whether an entity with no component matches: no required type in any word. The World
   * reads it to know that spawn() has a query to notify.
   */
  readonly _matchesBare: boolean;

  private ids: number[] = [];
  /**
   * `entityId -> index into ids`. Serves membership *and* position, which
   * is what makes removal O(1): the previous pair of a `Set` plus `indexOf`
   * made every removal a linear scan, so churn cost grew as `n * removals`
   * rather than with the number of removals.
   */
  private index = new Map<number, number>();

  /** Both masks are one element per World word, word 0 first, and equally long. */
  constructor(required: Int32Array, excluded: Int32Array) {
    super();
    this.required = required[0] as number;
    this.excluded = excluded[0] as number;
    let words = required.length;
    while (words > 1 && required[words - 1] === 0 && excluded[words - 1] === 0) words--;
    this.requiredHigh = words > 1 ? required.slice(1, words) : null;
    this.excludedHigh = words > 1 ? excluded.slice(1, words) : null;
    let matchesBare = true;
    for (let w = 0; w < words; w++) {
      if (required[w] !== 0) matchesBare = false;
    }
    this._matchesBare = matchesBare;
  }

  /** Called by a one-word World when an entity's archetype changes. */
  _check(entityId: number, archetype: number): void {
    this.settle(
      entityId,
      (archetype & this.required) === this.required && (archetype & this.excluded) === 0,
    );
  }

  /**
   * `_check` for a World of more than one word: `archetype` is word 0, and the
   * entity's words 1 and up start at `high[offset]`.
   */
  _checkWide(entityId: number, archetype: number, high: Int32Array, offset: number): void {
    let isMatch =
      (archetype & this.required) === this.required && (archetype & this.excluded) === 0;
    const required = this.requiredHigh;
    const excluded = this.excludedHigh;
    if (isMatch && required !== null && excluded !== null) {
      for (let w = 0; w < required.length; w++) {
        const bits = high[offset + w] as number;
        if (
          (bits & (required[w] as number)) !== required[w] ||
          (bits & (excluded[w] as number)) !== 0
        ) {
          isMatch = false;
          break;
        }
      }
    }
    this.settle(entityId, isMatch);
  }

  /** Called by World when an entity is removed entirely. */
  _remove(entityId: number): void {
    if (this.index.has(entityId)) {
      this.swapRemove(entityId);
      this.onEntityRemoved.emit(entityId);
    }
  }

  private settle(entityId: number, isMatch: boolean): void {
    const wasMatch = this.index.has(entityId);

    if (isMatch && !wasMatch) {
      this.index.set(entityId, this.ids.length);
      this.ids.push(entityId);
      this.onEntityAdded.emit(entityId);
    } else if (!isMatch && wasMatch) {
      this.swapRemove(entityId);
      this.onEntityRemoved.emit(entityId);
    }
  }

  /**
   * O(1) removal: move the last element into the hole and shorten by one.
   *
   * Order-preserving removal cannot be O(1) here — `splice` shifts every later
   * element, and a position map would then need every shifted index rewritten,
   * so it costs the same scan it was meant to remove. A tombstone would keep
   * order but puts a branch in iteration, which at realistic churn runs far
   * more often than removal and would slow the steady-state path to speed up
   * the rare one.
   */
  private swapRemove(entityId: number): void {
    const idx = this.index.get(entityId) as number;
    const last = this.ids.length - 1;
    const lastId = this.ids[last] as number;
    this.ids[idx] = lastId;
    this.index.set(lastId, idx);
    this.ids.pop();
    this.index.delete(entityId);
  }

  get entities(): readonly number[] {
    return this.ids;
  }

  [Symbol.iterator](): IterableIterator<number> {
    return this.ids[Symbol.iterator]();
  }

  get count(): number {
    return this.ids.length;
  }

  has(entityId: number): boolean {
    return this.index.has(entityId);
  }
}

/**
 * Builder for creating queries with .with() / .without() chaining.
 *
 * Obtain one from `world.queryBuilder()`. `build()` hands the finished Query to
 * the World it came from, which is what keeps it populated; the registration
 * hook is a required constructor argument so a builder cannot exist without a
 * World behind it, and the orphan `new QueryBuilder().build()` does not compile.
 * Only a World can turn component definitions into a Query, so `build()` on a
 * builder constructed by hand throws.
 */
export class QueryBuilder {
  private readonly required: ComponentDef<unknown>[] = [];
  private readonly excluded: ComponentDef<unknown>[] = [];
  private readonly register: (q: Query) => void;

  constructor(register: (q: Query) => void) {
    this.register = register;
  }

  with(...components: ComponentDef<unknown>[]): this {
    for (const c of components) this.required.push(c);
    return this;
  }

  without(...components: ComponentDef<unknown>[]): this {
    for (const c of components) this.excluded.push(c);
    return this;
  }

  /** Build the query and register it with the owning World. */
  build(): Query {
    const create = queryFactories.get(this);
    if (create === undefined) {
      throw new Error(
        'QueryBuilder.build(): no World is behind this builder. Get one from world.queryBuilder().',
      );
    }
    const q = create(this.required, this.excluded);
    this.register(q);
    return q;
  }
}

type QueryFactory = (
  required: readonly ComponentDef<unknown>[],
  excluded: readonly ComponentDef<unknown>[],
) => Query;

// Kept off QueryBuilder's public surface: the mask representation is not part of
// the contract (#173), so the World attaches the step that turns definitions
// into a Query here, not through the constructor.
const queryFactories = new WeakMap<QueryBuilder, QueryFactory>();

/** World-only (not exported from the package): let a builder create its World's queries. */
export function bindQueryFactory(builder: QueryBuilder, create: QueryFactory): QueryBuilder {
  queryFactories.set(builder, create);
  return builder;
}
