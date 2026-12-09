import { expect } from 'bun:test';
import type { Vec2 } from '@flare-engine/math';
import type { Grid } from '../../src/grid.js';
import { createGrid } from '../../src/grid.js';
import { createNavMesh, type NavMesh, type NavMeshPolygon } from '../../src/navmesh.js';

// ─── Hashed 64x64 grid ───────────────────────────────────────────

export const HASHED_GRID_SIZE = 64;

// A plain multiplicative hash lines up into diagonal walls on a 64-wide grid; this mixer scatters.
function mix(i: number): number {
  let h = Math.imul(i ^ (i >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

const CROSS: readonly [number, number][] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** 64x64, ~20% blocked, deterministic. Each cell in `keepOpen` and its cardinal neighbours are cleared. */
export function hashedGrid(keepOpen: readonly [number, number][] = []): Grid {
  const n = HASHED_GRID_SIZE;
  const data = new Uint8Array(n * n).fill(1);
  for (let i = 0; i < data.length; i++) if (mix(i) % 5 === 0) data[i] = 0;
  for (const [x, y] of keepOpen) {
    for (const [dx, dy] of CROSS) {
      const px = x + dx;
      const py = y + dy;
      if (px >= 0 && py >= 0 && px < n && py < n) data[py * n + px] = 1;
    }
  }
  return createGrid({ width: n, height: n, data });
}

/** Deterministic `[startX, startY, endX, endY]` on the hashed grid; some pairs have no route. */
export function hashPair(k: number): [number, number, number, number] {
  const h = mix(1000 + k);
  return [h & 63, (h >>> 6) & 63, (h >>> 12) & 63, (h >>> 18) & 63];
}

// ─── Three-square row navmesh ────────────────────────────────────

const plain = (x: number, y: number): Vec2 => ({ x, y });

function column(x0: number, x1: number, vertex: (x: number, y: number) => Vec2): Vec2[] {
  return [vertex(x0, 0), vertex(x1, 0), vertex(x1, 4), vertex(x0, 4)];
}

/**
 * Three 4x4 squares in a row, ids 0 | 1 | 2 from x = 0 to x = 12:
 *
 *  0: (0,0)-(4,0)-(4,4)-(0,4)   1: (4,0)-(8,0)-(8,4)-(4,4)   2: (8,0)-(12,0)-(12,4)-(8,4)
 *
 * `order` picks the array order; `middleVertex` builds the vertices of polygon 1.
 */
export function rowMesh(
  order: readonly number[] = [0, 1, 2],
  middleVertex: (x: number, y: number) => Vec2 = plain,
): NavMesh {
  const polys: NavMeshPolygon[] = [
    {
      id: 0,
      vertices: column(0, 4, plain),
      portals: [{ neighborId: 1, a: { x: 4, y: 0 }, b: { x: 4, y: 4 } }],
    },
    {
      id: 1,
      vertices: column(4, 8, middleVertex),
      portals: [
        { neighborId: 0, a: { x: 4, y: 4 }, b: { x: 4, y: 0 } },
        { neighborId: 2, a: { x: 8, y: 0 }, b: { x: 8, y: 4 } },
      ],
    },
    {
      id: 2,
      vertices: column(8, 12, plain),
      portals: [{ neighborId: 1, a: { x: 8, y: 4 }, b: { x: 8, y: 0 } }],
    },
  ];
  return createNavMesh(order.map((i) => polys[i]!));
}

// ─── Path legality ───────────────────────────────────────────────

type Pt = { x: number; y: number };

function tileCost(grid: Grid, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return 0;
  return grid.data[y * grid.width + x]!;
}

/**
 * The path runs `from` → `to`, every step moves one cell onto a walkable cell,
 * no diagonal squeezes a corner, and the step lengths — each times the cost of
 * the tile stepped onto — sum to `cost`.
 */
export function expectLegalPath(
  grid: Grid,
  path: readonly Pt[],
  cost: number,
  from: Pt,
  to: Pt,
): void {
  expect(path[0]).toEqual(from);
  expect(path[path.length - 1]).toEqual(to);
  let sum = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    expect(Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && (dx !== 0 || dy !== 0)).toBe(true);
    const tile = tileCost(grid, b.x, b.y);
    expect(tile > 0).toBe(true);
    if (dx !== 0 && dy !== 0) {
      expect(tileCost(grid, a.x + dx, a.y) > 0 && tileCost(grid, a.x, a.y + dy) > 0).toBe(true);
      sum += Math.SQRT2 * tile;
    } else {
      sum += tile;
    }
  }
  expect(cost).toBeCloseTo(sum, 9);
}
