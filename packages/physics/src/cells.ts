// Uniform-grid cell arithmetic shared by SpatialIndex and CollisionWorld's
// broadphase. Internal — not exported from the package.

// Uniform grid cell size in world units. Tuned for typical game-object sizes (16–64 px).
// It is fixed: neither SpatialIndex nor CollisionWorld takes a cell-size option. In a world
// of one unit per tile, every collider shares a few cells, and a query or a step becomes a
// scan of all of them. Scale world units so a typical collider spans tens of units.
const CELL = 64;

// Packed cell-key encoding.  Supports cell coords in [-32768, 32767],
// i.e. world coordinates ±2 097 152.  All keys fit within Number.MAX_SAFE_INTEGER.
const KEY_RANGE = 65536; // 2^16
const KEY_OFFSET = 32768; // 2^15

export function cellKey(cx: number, cy: number): number {
  return (cx + KEY_OFFSET) * KEY_RANGE + (cy + KEY_OFFSET);
}

/** The `cx` a packed key was made from. */
export function cellKeyX(key: number): number {
  return Math.floor(key / KEY_RANGE) - KEY_OFFSET;
}

/** The `cy` a packed key was made from. */
export function cellKeyY(key: number): number {
  return (key % KEY_RANGE) - KEY_OFFSET;
}

// Supported cell-coordinate range for the packed key above.
const MIN_CELL = -KEY_OFFSET;
const MAX_CELL = KEY_OFFSET - 1;

// Bounds a derived cell coordinate to the packed-key range. Without this, a
// non-finite world coordinate (±Infinity — an unbounded raycast maxDist, or an
// entity parked at Infinity) makes cxMin/cxMax/cyMin/cyMax infinite, and
// `for (cx = cxMin; cx <= cxMax; cx++)` never exits: once cx itself is
// Infinity, `cx <= Infinity` stays true and `cx++` is a no-op, so the loop
// spins forever pushing/reading the same bucket (unbounded memory growth on
// the link side). NaN is left untouched: every comparison against NaN is
// false, so the loop already runs zero times, which is the existing (safe)
// behaviour for a degenerate direction like `0 * Infinity`.
function clampCell(c: number): number {
  if (c > MAX_CELL) return MAX_CELL;
  if (c < MIN_CELL) return MIN_CELL;
  return c;
}

/** Inclusive first cell, clamped, that contains world coordinate `v`. */
export function cellMin(v: number): number {
  return clampCell(Math.floor(v / CELL));
}

/**
 * Inclusive last cell, clamped, for a range running from world coordinate
 * `min` to `max`.
 * Exclusive-end: a coord falling exactly on a cell boundary is NOT part of the
 * adjacent cell — matches the strict-inequality overlap semantics of a query.
 *
 * A range with no extent (`max === min`) is the exception: it takes the cell
 * `cellMin` gives it. On a cell boundary the exclusive end would otherwise
 * fall one cell short of the start, leaving the range in no cell at all,
 * although anything strictly around that coordinate overlaps it and is in
 * that cell.
 */
export function cellMax(min: number, max: number): number {
  return clampCell(max === min ? Math.floor(max / CELL) : Math.ceil(max / CELL) - 1);
}
