import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { Vec2 } from '@flare-engine/math';
import { findPath, octileDistance } from '../src/astar.js';
import type { Grid } from '../src/grid.js';
import { createGrid, setWalkable } from '../src/grid.js';
import { findPathJPS } from '../src/jps.js';
import {
  createNavMesh,
  findNavMeshPath,
  type NavMeshPolygon,
  type Portal,
} from '../src/navmesh.js';

// ─── #123 — findNavMeshPath: id index per mesh, centroids once per search ───

function column(x0: number, x1: number, vertex: (x: number, y: number) => Vec2): Vec2[] {
  return [vertex(x0, 0), vertex(x1, 0), vertex(x1, 4), vertex(x0, 4)];
}

const plain = (x: number, y: number): Vec2 => ({ x, y });

/** Three 4x4 squares in a row, ids 0 | 1 | 2 from x = 0 to x = 12; `order` picks the array order. */
function rowMesh(order: readonly number[], middleVertex: (x: number, y: number) => Vec2) {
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

/** Axis-aligned rectangle (x0, y0)-(x1, y1) with plain vertices. */
function rect(id: number, x0: number, y0: number, x1: number, y1: number, portals: Portal[]) {
  const vertices: Vec2[] = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return { id, vertices, portals } satisfies NavMeshPolygon;
}

/** Portal across the vertical edge x = `x`, from (x, ya) to (x, yb). */
function portal(neighborId: number, x: number, ya: number, yb: number): Portal {
  return { neighborId, a: { x, y: ya }, b: { x, y: yb } };
}

/** A mesh over a copy of the current polygon list: a never-searched object, so no index to reuse. */
function fresh(polys: readonly NavMeshPolygon[]) {
  return createNavMesh(polys.slice());
}

describe('findNavMeshPath per-mesh index (#123)', () => {
  test('a search reads each route polygon vertex once, and every search re-reads them', () => {
    let reads = 0;
    const counted = (x: number, y: number): Vec2 => ({
      get x() {
        reads++;
        return x;
      },
      get y() {
        reads++;
        return y;
      },
    });
    // Array order start, end, middle: findPolygonAt returns for both endpoints
    // before it reaches the middle polygon, so only the search itself can read
    // its vertices (portals are separate objects).
    const mesh = rowMesh([0, 2, 1], counted);
    const start = { x: 1, y: 2 };
    const end = { x: 11, y: 2 };

    const first = findNavMeshPath(mesh, start, end);
    expect(first).not.toBeNull();
    expect(first!.corridor).toEqual([0, 1, 2]);
    // 4 vertices x 2 coordinates: one centroid per search, not one per relaxation plus one per pop.
    expect(reads).toBe(8);

    // Vertices are live data: the next search derives the centroid again.
    reads = 0;
    const second = findNavMeshPath(mesh, start, end);
    expect(second).toEqual(first);
    expect(reads).toBe(8);

    // Same result as the same mesh with plain vertices in natural order.
    expect(first).toEqual(findNavMeshPath(rowMesh([0, 1, 2], plain), start, end));
  });

  test('a polygon pushed after a search is routed to and from (r1)', () => {
    const p1Portals: Portal[] = [portal(0, 10, 10, 0)];
    const polys: NavMeshPolygon[] = [
      rect(0, 0, 0, 10, 10, [portal(1, 10, 0, 10)]),
      rect(1, 10, 0, 20, 10, p1Portals),
    ];
    const mesh = createNavMesh(polys);
    expect(findNavMeshPath(mesh, { x: 5, y: 5 }, { x: 15, y: 5 })!.corridor).toEqual([0, 1]);

    p1Portals.push(portal(2, 20, 0, 10));
    polys.push(rect(2, 20, 0, 30, 10, [portal(1, 20, 10, 0)]));

    const toNew = findNavMeshPath(mesh, { x: 5, y: 5 }, { x: 25, y: 5 });
    expect(toNew).not.toBeNull();
    expect(toNew!.corridor).toEqual([0, 1, 2]);
    expect(toNew).toEqual(findNavMeshPath(fresh(polys), { x: 5, y: 5 }, { x: 25, y: 5 }));

    const fromNew = findNavMeshPath(mesh, { x: 25, y: 5 }, { x: 5, y: 5 });
    expect(fromNew).not.toBeNull();
    expect(fromNew!.corridor).toEqual([2, 1, 0]);
    expect(fromNew).toEqual(findNavMeshPath(fresh(polys), { x: 25, y: 5 }, { x: 5, y: 5 }));
  });

  test('a vertex edited in place after a search moves the centroid the next search uses (r2)', () => {
    // S (0) → A (1, upper) or B (2, lower) → E (3). A and B tie exactly, so A
    // wins on portal order — until A is stretched upward, away from its portals.
    const aVerts: Vec2[] = [
      { x: 10, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 5 },
      { x: 10, y: 5 },
    ];
    const polys: NavMeshPolygon[] = [
      rect(0, 0, 0, 10, 10, [portal(1, 10, 0, 5), portal(2, 10, 5, 10)]),
      { id: 1, vertices: aVerts, portals: [portal(0, 10, 5, 0), portal(3, 20, 0, 5)] },
      rect(2, 10, 5, 20, 10, [portal(0, 10, 10, 5), portal(3, 20, 5, 10)]),
      rect(3, 20, 0, 30, 10, [portal(1, 20, 5, 0), portal(2, 20, 10, 5)]),
    ];
    const mesh = createNavMesh(polys);
    const start = { x: 5, y: 5 };
    const end = { x: 25, y: 5 };
    expect(findNavMeshPath(mesh, start, end)!.corridor).toEqual([0, 1, 3]);

    aVerts[0]!.y = -10;
    aVerts[1]!.y = -10;
    const edited = findNavMeshPath(mesh, start, end);
    expect(edited).not.toBeNull();
    expect(edited!.corridor).toEqual([0, 2, 3]);
    expect(edited).toEqual(findNavMeshPath(fresh(polys), start, end));
  });

  test('a polygon object replaced at its index, or the list reordered, is read live (r3)', () => {
    const polys: NavMeshPolygon[] = [
      rect(0, 0, 0, 10, 10, [portal(1, 10, 0, 10)]),
      rect(1, 10, 0, 20, 10, [portal(0, 10, 10, 0), portal(2, 20, 0, 10)]),
      rect(2, 20, 0, 30, 10, [portal(1, 20, 10, 0)]),
    ];
    const mesh = createNavMesh(polys);
    const start = { x: 5, y: 5 };
    const end = { x: 25, y: 5 };
    const route = findNavMeshPath(mesh, start, end);
    expect(route!.corridor).toEqual([0, 1, 2]);

    // Same id and shape, but no portal to polygon 2 any more.
    polys[1] = rect(1, 10, 0, 20, 10, [portal(0, 10, 10, 0)]);
    expect(findNavMeshPath(mesh, start, end)).toBeNull();
    expect(findNavMeshPath(fresh(polys), start, end)).toBeNull();

    // Reconnected through another new object.
    polys[1] = rect(1, 10, 0, 20, 10, [portal(0, 10, 10, 0), portal(2, 20, 0, 10)]);
    const reconnected = findNavMeshPath(mesh, start, end);
    expect(reconnected).toEqual(route);
    expect(reconnected).toEqual(findNavMeshPath(fresh(polys), start, end));

    // Same polygons at new positions.
    polys.reverse();
    const reordered = findNavMeshPath(mesh, start, end);
    expect(reordered).toEqual(route);
    expect(reordered).toEqual(findNavMeshPath(fresh(polys), start, end));
  });
});

// ─── #124 — JPS successors go through a fixed 8-slot buffer ──────

describe('findPathJPS successor buffer (#124)', () => {
  test('a start node with a jump point in every direction yields all eight, in direction order', () => {
    // Four blockers, each two cells from the start, give every one of the eight
    // rays a jump point near the start's neighbourhood (#507's corner rule: a
    // cardinal ray stops where a side opens up past a blocker, a diagonal ray
    // where one of its cardinal probes does).
    const grid = createGrid({ width: 7, height: 7 });
    setWalkable(grid, 5, 4, false);
    setWalkable(grid, 1, 2, false);
    setWalkable(grid, 2, 5, false);
    setWalkable(grid, 4, 1, false);

    // The heuristic sees the start, then every pushed successor in push order.
    const seen: [number, number][] = [];
    const heuristic = (ax: number, ay: number, bx: number, by: number): number => {
      seen.push([ax, ay]);
      return octileDistance(ax, ay, bx, by);
    };
    const result = findPathJPS(grid, 3, 3, 6, 6, { heuristic });
    expect(result).not.toBeNull();
    expect(seen.slice(0, 9)).toEqual([
      [3, 3],
      [2, 2],
      [0, 3],
      [2, 4],
      [3, 0],
      [3, 6],
      [4, 2],
      [6, 3],
      [4, 4],
    ]);
    // (5,4) blocks the diagonal past (4,4), so the route is two diagonals and two straights.
    expect(result!.cost).toBeCloseTo(2 + 2 * Math.SQRT2, 12);
    expect(result!.cost).toBeCloseTo(findPath(grid, 3, 3, 6, 6)!.cost, 12);
    expect(result!.explored).toBe(4);
  });
});

// ─── #125 — the jump scan is a loop, not one frame per cell ──────

describe('findPathJPS jump scan is iterative (#125)', () => {
  // The recursive scan overflowed V8 at a 1x8192 corridor; this is 8x that.
  // Bun's JSC does proper tail calls, so it never overflowed here — the pin for
  // engines without them (V8, Hermes) is the last test, which runs under Node.
  const N = 1 << 16;

  test(`a 1x${N} open corridor is one expansion`, () => {
    const result = findPathJPS(createGrid({ width: N, height: 1 }), 0, 0, N - 1, 0);
    expect(result).not.toBeNull();
    expect(result!.path.length).toBe(N);
    expect(result!.path[N - 1]).toEqual({ x: N - 1, y: 0 });
    expect(result!.cost).toBe(N - 1);
    expect(result!.explored).toBe(1);
  });

  test(`a ${N}x1 open corridor is one expansion`, () => {
    const result = findPathJPS(createGrid({ width: 1, height: N }), 0, 0, 0, N - 1);
    expect(result).not.toBeNull();
    expect(result!.path.length).toBe(N);
    expect(result!.path[N - 1]).toEqual({ x: 0, y: N - 1 });
    expect(result!.cost).toBe(N - 1);
    expect(result!.explored).toBe(1);
  });

  test('both corridors complete under Node, which has no tail calls', async () => {
    // The two tests above pass under Bun with a tail-recursive scan too, so this one bundles the
    // source in memory and runs it on V8. A missing `node` fails the test rather than skipping it.
    const built = await Bun.build({
      entrypoints: [join(import.meta.dir, 'fixtures', 'jump-corridor.ts')],
      target: 'node',
      format: 'esm',
    });
    expect(built.success).toBe(true);
    const script = await built.outputs[0]!.text();

    const run = spawnSync('node', ['--input-type=module', '-'], {
      input: script,
      encoding: 'utf8',
    });
    if (run.error) throw run.error;
    if (run.status !== 0) throw new Error(`node exited ${run.status}: ${run.stderr}`);

    const corridor = { length: N, cost: N - 1, explored: 1 };
    // `bun: null` proves the child was not Bun standing in for `node`.
    expect(JSON.parse(run.stdout)).toEqual({
      bun: null,
      n: N,
      horizontal: corridor,
      vertical: corridor,
    });
  });
});

// ─── Goldens — successor order and jump points are unchanged ─────

const N64 = 64;

function mix(i: number): number {
  let h = Math.imul(i ^ (i >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** 64x64, ~20% blocked, deterministic — the `scratch-reuse` fixture without the cleared endpoints. */
function hashedGrid(): Grid {
  const data = new Uint8Array(N64 * N64).fill(1);
  for (let i = 0; i < data.length; i++) if (mix(i) % 5 === 0) data[i] = 0;
  return createGrid({ width: N64, height: N64, data });
}

function hashPair(k: number): [number, number, number, number] {
  const h = mix(1000 + k);
  return [h & 63, (h >>> 6) & 63, (h >>> 12) & 63, (h >>> 18) & 63];
}

describe('findPathJPS results are pinned', () => {
  test('cost, explored count and path length match the recorded values', () => {
    // [cost, explored, path.length] per pair, recorded at #507 (the no-corner-cutting
    // rule; the values recorded before #124/#125 cut corners). `explored` is sensitive
    // to successor order and to which cell each jump stops at; every cost is A*'s.
    const recorded: ([number, number, number] | null)[] = [
      [61.11269837220808, 206, 53],
      [45.38477631085023, 136, 41],
      [64.69848480983498, 287, 57],
      [50.041630560342625, 144, 44],
      [7.414213562373095, 5, 8],
      [53.2842712474619, 121, 46],
      null,
      [14.313708498984763, 9, 12],
      [58.142135623730944, 221, 55],
      [32.97056274847715, 69, 29],
      null,
      [6.414213562373095, 4, 7],
    ];
    const grid = hashedGrid();
    for (let k = 0; k < recorded.length; k++) {
      const [sx, sy, ex, ey] = hashPair(k);
      const r = findPathJPS(grid, sx, sy, ex, ey);
      expect(r === null ? null : [r.cost, r.explored, r.path.length]).toEqual(recorded[k]!);
      const astar = findPath(grid, sx, sy, ex, ey);
      expect(astar === null).toBe(r === null);
      if (astar !== null && r !== null) expect(r.cost).toBeCloseTo(astar.cost, 9);
    }
  });
});
