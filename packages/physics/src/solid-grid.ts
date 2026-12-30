import type { Vec2 } from '@flare-engine/math';

/**
 * Minimal structural type for a solid tile position in grid coordinates.
 * `TileCollider[]` from `@flare-engine/tilemap` is structurally assignable here
 * so callers can pass `extractColliders(map)` directly — no tilemap dep needed.
 */
export interface SolidTile {
  readonly row: number;
  readonly col: number;
}

/**
 * How `isBlockedAABB` treats cells outside the grid.
 * `'solid'` — the map edge is a wall; any box that leaves the map is blocked.
 * `'open'` — cells outside the grid are empty, so a body can walk off the map;
 * use it for seams between adjacent region maps.
 */
export type SolidGridOutside = 'solid' | 'open';

export interface SolidGridOptions {
  /** Defaults to `'solid'`. */
  readonly outside?: SolidGridOutside;
}

/**
 * Precomputed solid-tile lookup used by `isBlockedAABB` and `moveAndSlideInto`.
 * `solid` has `width * height` cells indexed `row * width + col`; non-zero means
 * solid. Build once per map load via `buildSolidGrid`.
 */
export interface SolidGrid {
  readonly width: number;
  readonly height: number;
  readonly tileSize: number;
  readonly solid: Uint8Array;
  readonly outside: SolidGridOutside;
}

/**
 * Build a `SolidGrid` from a list of solid tile positions.
 * Input is structurally typed (`readonly SolidTile[]`) so the caller does not
 * need to import `@flare-engine/tilemap` — physics stays tilemap-free.
 * A tile that names no cell of the grid (out of range, or not an integer) is
 * ignored, as `setSolidAt` ignores it.
 */
export function buildSolidGrid(
  width: number,
  height: number,
  tileSize: number,
  tiles: readonly SolidTile[],
  options?: SolidGridOptions,
): SolidGrid {
  const solid = new Uint8Array(width * height);
  const grid: SolidGrid = { width, height, tileSize, solid, outside: options?.outside ?? 'solid' };
  for (const t of tiles) {
    if (isCell(grid, t.col, t.row)) solid[t.row * width + t.col] = 1;
  }
  return grid;
}

/**
 * Half-open boundary constant: the AABB is treated as [min, max) so a box
 * whose max edge lands exactly on a tile boundary does NOT overlap that tile.
 */
const EDGE = 1e-4;

/**
 * Returns `true` when an axis-aligned box centered at (`x`, `y`) with
 * half-extents (`halfW`, `halfH`) overlaps a solid tile. Leaving the map
 * blocks only when the grid was built with `outside: 'solid'` (the default);
 * with `'open'` the out-of-grid cells are empty and only the in-grid cells the
 * box overlaps are tested. Uses half-open EDGE semantics on max edges.
 *
 * A box with no extent on an axis is a point on that axis and tests the tile
 * the point is in: on a tile boundary, the tile that starts there.
 */
export function isBlockedAABB(
  grid: SolidGrid,
  x: number,
  y: number,
  halfW: number,
  halfH: number,
): boolean {
  const ts = grid.tileSize;
  let minCol = Math.floor((x - halfW) / ts);
  let maxCol = Math.floor((x + halfW - EDGE) / ts);
  let minRow = Math.floor((y - halfH) / ts);
  let maxRow = Math.floor((y + halfH - EDGE) / ts);
  // A box thinner than EDGE just past a tile boundary would end one tile short
  // of where it starts and read no tile at all.
  if (maxCol < minCol) maxCol = minCol;
  if (maxRow < minRow) maxRow = minRow;
  if (minCol < 0 || minRow < 0 || maxCol >= grid.width || maxRow >= grid.height) {
    if (grid.outside === 'solid') return true;
    // Clamp to the in-grid cells; a box fully outside yields an empty range.
    if (minCol < 0) minCol = 0;
    if (minRow < 0) minRow = 0;
    if (maxCol >= grid.width) maxCol = grid.width - 1;
    if (maxRow >= grid.height) maxRow = grid.height - 1;
  }
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      if (grid.solid[row * grid.width + col] !== 0) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Whether the cell at (`col`, `row`) is solid. Coordinates that name no cell
 * (out of range, or not an integer) follow the grid's own `outside` rule, like
 * `isBlockedAABB` at the map edge: solid on an `outside: 'solid'` grid, empty
 * on an `'open'` one. Zero-alloc.
 */
export function isSolidAt(grid: SolidGrid, col: number, row: number): boolean {
  if (!isCell(grid, col, row)) return grid.outside === 'solid';
  return grid.solid[row * grid.width + col] !== 0;
}

/**
 * Mark the cell at (`col`, `row`) solid or empty, for a door or a breakable
 * wall. Returns `true` when the cell was written, `false` (and writes nothing)
 * when the coordinates are out of range or not integers. Zero-alloc.
 */
export function setSolidAt(grid: SolidGrid, col: number, row: number, solid: boolean): boolean {
  if (!isCell(grid, col, row)) return false;
  grid.solid[row * grid.width + col] = solid ? 1 : 0;
  return true;
}

function isCell(grid: SolidGrid, col: number, row: number): boolean {
  return (
    Number.isInteger(col) &&
    Number.isInteger(row) &&
    col >= 0 &&
    col < grid.width &&
    row >= 0 &&
    row < grid.height
  );
}

/**
 * Axis-separated slide movement. Attempts to move by (`dx`, `dy`); each axis
 * is applied independently so a blocked diagonal input slides along the wall.
 * The y-check uses the already-updated x position.
 * Zero-alloc: writes result into the provided `out` Vec2 and returns it.
 *
 * Each axis is tested once, at its destination. Keep `|dx|` and `|dy|` at or
 * below `grid.tileSize`: a longer step can end on the far side of a wall. A
 * blocked axis does not move to contact; it keeps its old value, so the body
 * can rest up to one step short of the wall. `moveAndSlideSweptInto` has
 * neither limit.
 */
export function moveAndSlideInto(
  grid: SolidGrid,
  x: number,
  y: number,
  dx: number,
  dy: number,
  halfW: number,
  halfH: number,
  out: Vec2,
): Vec2 {
  let nx = x;
  let ny = y;
  if (dx !== 0 && !isBlockedAABB(grid, nx + dx, ny, halfW, halfH)) nx += dx;
  if (dy !== 0 && !isBlockedAABB(grid, nx, ny + dy, halfW, halfH)) ny += dy;
  out.x = nx;
  out.y = ny;
  return out;
}

/**
 * `moveAndSlideInto` with a sweep: a step of any length stops at the first
 * wall on its way, and a blocked axis moves to contact with that wall. Same
 * arguments, same axis order (x, then y from the new x), same zero-alloc
 * `out` contract. A move that meets nothing returns exactly `x + dx` and
 * `y + dy`.
 *
 * Each axis advances one tile at a time, by tile index, and tests the box in
 * each tile its leading edge enters, so the cost of a call grows with the
 * tiles crossed, up to the width or height of the grid. An axis whose delta
 * is not finite is left unchanged. A body that starts inside a solid tile, or
 * a grid whose `tileSize` is not positive, gets the single destination test of
 * `moveAndSlideInto` instead.
 */
export function moveAndSlideSweptInto(
  grid: SolidGrid,
  x: number,
  y: number,
  dx: number,
  dy: number,
  halfW: number,
  halfH: number,
  out: Vec2,
): Vec2 {
  const nx = sweepAxis(grid, x, y, dx, halfW, halfH, true);
  const ny = sweepAxis(grid, nx, y, dy, halfW, halfH, false);
  out.x = nx;
  out.y = ny;
  return out;
}

function blockedOnAxis(
  grid: SolidGrid,
  x: number,
  y: number,
  pos: number,
  halfW: number,
  halfH: number,
  horizontal: boolean,
): boolean {
  return horizontal
    ? isBlockedAABB(grid, pos, y, halfW, halfH)
    : isBlockedAABB(grid, x, pos, halfW, halfH);
}

/** Moves one axis by `delta` from (`x`, `y`) and returns its new coordinate. */
function sweepAxis(
  grid: SolidGrid,
  x: number,
  y: number,
  delta: number,
  halfW: number,
  halfH: number,
  horizontal: boolean,
): number {
  const start = horizontal ? x : y;
  if (delta === 0 || !Number.isFinite(delta)) return start;
  const dest = start + delta;
  const ts = grid.tileSize;
  if (!(ts > 0) || blockedOnAxis(grid, x, y, start, halfW, halfH, horizontal)) {
    return blockedOnAxis(grid, x, y, dest, halfW, halfH, horizontal) ? start : dest;
  }

  const half = horizontal ? halfW : halfH;
  const forward = delta > 0;
  const count = horizontal ? grid.width : grid.height;
  // The walk goes by the index of the tile the leading edge is in, one test per
  // tile entered. Stepping the position by `ts` instead would let rounding
  // carry a thin box over a tile when `ts` is not a binary fraction. Tiles
  // outside the grid are all alike, so one on each side is enough.
  const first = leadingTile(start, half, ts, forward);
  const last = leadingTile(dest, half, ts, forward);
  let free = start;
  if (forward) {
    const stop = last < count + 1 ? last : count + 1;
    for (let tile = first > -2 ? first + 1 : -1; tile < stop; tile++) {
      // The leading edge, less EDGE, sits in the middle of `tile`.
      const pos = (tile + 0.5) * ts + EDGE - half;
      if (blockedOnAxis(grid, x, y, pos, halfW, halfH, horizontal)) {
        return contact(grid, x, y, free, pos, halfW, halfH, horizontal);
      }
      free = pos;
    }
  } else {
    const stop = last > -2 ? last : -2;
    for (let tile = first < count + 1 ? first - 1 : count; tile > stop; tile--) {
      const pos = (tile + 0.5) * ts + half;
      if (blockedOnAxis(grid, x, y, pos, halfW, halfH, horizontal)) {
        return contact(grid, x, y, free, pos, halfW, halfH, horizontal);
      }
      free = pos;
    }
  }
  if (blockedOnAxis(grid, x, y, dest, halfW, halfH, horizontal)) {
    return contact(grid, x, y, free, dest, halfW, halfH, horizontal);
  }
  return dest;
}

/**
 * Index of the tile under the leading edge of the box at `pos`: the max tile
 * `isBlockedAABB` reads when moving forward, the min tile when moving back.
 */
function leadingTile(pos: number, half: number, ts: number, forward: boolean): number {
  const minTile = Math.floor((pos - half) / ts);
  if (!forward) return minTile;
  const maxTile = Math.floor((pos + half - EDGE) / ts);
  return maxTile < minTile ? minTile : maxTile;
}

/**
 * The position touching the tile edge the box crossed between `free` (not
 * blocked) and `blocked`. Never further back than `free`.
 */
function contact(
  grid: SolidGrid,
  x: number,
  y: number,
  free: number,
  blocked: number,
  halfW: number,
  halfH: number,
  horizontal: boolean,
): number {
  const ts = grid.tileSize;
  const half = horizontal ? halfW : halfH;
  const forward = blocked > free;
  const minTile = Math.floor((blocked - half) / ts);
  let snap: number;
  if (forward) {
    // The same max tile `isBlockedAABB` reads, thin boxes included.
    const maxTile = Math.floor((blocked + half - EDGE) / ts);
    snap = (maxTile < minTile ? minTile : maxTile) * ts - half;
  } else {
    snap = (minTile + 1) * ts + half;
  }
  for (let nudge = 0; nudge < 2; nudge++) {
    if (forward ? snap <= free : snap >= free) return free;
    if (!blockedOnAxis(grid, x, y, snap, halfW, halfH, horizontal)) return snap;
    // Rounding, or a box with no extent, left the snapped box inside the tile.
    snap += forward ? -EDGE : EDGE;
  }
  return free;
}
