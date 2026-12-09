import { describe, expect, test } from 'bun:test';
import {
  createNavMesh,
  findNavMeshPath,
  findPolygonAt,
  type NavMeshPolygon,
} from '../src/navmesh.js';
import { rowMesh } from './support/fixtures.js';

// ─── Test helpers ────────────────────────────────────────────────

function makeSquareMesh(): NavMeshPolygon[] {
  // Two adjacent squares sharing an edge at x=5
  //
  //  Polygon 0: (0,0)-(5,0)-(5,10)-(0,10)
  //  Polygon 1: (5,0)-(10,0)-(10,10)-(5,10)
  //
  return [
    {
      id: 0,
      vertices: [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 5, y: 10 },
        { x: 0, y: 10 },
      ],
      portals: [{ neighborId: 1, a: { x: 5, y: 0 }, b: { x: 5, y: 10 } }],
    },
    {
      id: 1,
      vertices: [
        { x: 5, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 5, y: 10 },
      ],
      portals: [{ neighborId: 0, a: { x: 5, y: 10 }, b: { x: 5, y: 0 } }],
    },
  ];
}

function makeLShapedMesh(): NavMeshPolygon[] {
  // Three squares in an L; the quadrant x > 4, y < 4 is outside the mesh, so
  // (4,4) is the inner corner every path between polygon 0 and polygon 2 turns on.
  //
  //  0: (0,0)-(4,0)-(4,4)-(0,4)
  //  1: (0,4)-(4,4)-(4,8)-(0,8)   2: (4,4)-(8,4)-(8,8)-(4,8)
  //
  // Portal `a` is the endpoint on the same side as in the fixtures above:
  // travelling +x it is the one with the smaller y.
  return [
    {
      id: 0,
      vertices: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 4 },
        { x: 0, y: 4 },
      ],
      portals: [{ neighborId: 1, a: { x: 4, y: 4 }, b: { x: 0, y: 4 } }],
    },
    {
      id: 1,
      vertices: [
        { x: 0, y: 4 },
        { x: 4, y: 4 },
        { x: 4, y: 8 },
        { x: 0, y: 8 },
      ],
      portals: [
        { neighborId: 0, a: { x: 0, y: 4 }, b: { x: 4, y: 4 } },
        { neighborId: 2, a: { x: 4, y: 4 }, b: { x: 4, y: 8 } },
      ],
    },
    {
      id: 2,
      vertices: [
        { x: 4, y: 4 },
        { x: 8, y: 4 },
        { x: 8, y: 8 },
        { x: 4, y: 8 },
      ],
      portals: [{ neighborId: 1, a: { x: 4, y: 8 }, b: { x: 4, y: 4 } }],
    },
  ];
}

// ─── Tests ───────────────────────────────────────────────────────

describe('createNavMesh', () => {
  test('wraps polygons', () => {
    const polys = makeSquareMesh();
    const mesh = createNavMesh(polys);
    expect(mesh.polygons).toBe(polys);
  });
});

describe('findPolygonAt', () => {
  test('finds correct polygon for interior point', () => {
    const mesh = createNavMesh(makeSquareMesh());
    expect(findPolygonAt(mesh, 2, 5)).toBe(0);
    expect(findPolygonAt(mesh, 7, 5)).toBe(1);
  });

  test('returns -1 for point outside all polygons', () => {
    const mesh = createNavMesh(makeSquareMesh());
    expect(findPolygonAt(mesh, -1, 5)).toBe(-1);
    expect(findPolygonAt(mesh, 15, 5)).toBe(-1);
  });

  test('a point on the outer boundary is inside', () => {
    const mesh = createNavMesh(makeSquareMesh());
    expect(findPolygonAt(mesh, 0, 5)).toBe(0);
    expect(findPolygonAt(mesh, 0, 0)).toBe(0);
    expect(findPolygonAt(mesh, 10, 5)).toBe(1);
    expect(findPolygonAt(mesh, 10, 10)).toBe(1);
  });

  test('a point on a shared edge or vertex belongs to the polygon listed first', () => {
    const polys = makeSquareMesh();
    const mesh = createNavMesh(polys);
    expect(findPolygonAt(mesh, 5, 5)).toBe(0);
    expect(findPolygonAt(mesh, 5, 0)).toBe(0);
    expect(findPolygonAt(mesh, 5, 10)).toBe(0);

    // Array order decides, not the id.
    const reversed = createNavMesh(polys.slice().reverse());
    expect(findPolygonAt(reversed, 5, 5)).toBe(1);
    expect(findPolygonAt(reversed, 5, 0)).toBe(1);
  });

  test('a point on the line through an edge but beyond its ends is outside', () => {
    const mesh = createNavMesh(makeSquareMesh());
    expect(findPolygonAt(mesh, 5, 12)).toBe(-1);
    expect(findPolygonAt(mesh, 5, -2)).toBe(-1);
  });

  test('a polygon with fewer than three vertices contains no point', () => {
    const segment: NavMeshPolygon = {
      id: 7,
      vertices: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
      ],
      portals: [],
    };
    const mesh = createNavMesh([segment]);
    expect(findPolygonAt(mesh, 2, 0)).toBe(-1);
    expect(findPolygonAt(mesh, 0, 0)).toBe(-1);
    expect(findPolygonAt(createNavMesh([{ id: 8, vertices: [], portals: [] }]), 0, 0)).toBe(-1);
  });
});

describe('findNavMeshPath', () => {
  test('path within same polygon', () => {
    const mesh = createNavMesh(makeSquareMesh());
    const result = findNavMeshPath(mesh, { x: 1, y: 1 }, { x: 3, y: 8 });
    expect(result).not.toBeNull();
    expect(result!.path.length).toBe(2);
    expect(result!.path[0]).toEqual({ x: 1, y: 1 });
    expect(result!.path[1]).toEqual({ x: 3, y: 8 });
    expect(result!.corridor).toEqual([0]);
  });

  test('path across two polygons', () => {
    const mesh = createNavMesh(makeSquareMesh());
    const result = findNavMeshPath(mesh, { x: 2, y: 5 }, { x: 8, y: 5 });
    expect(result).not.toBeNull();
    expect(result!.corridor).toEqual([0, 1]);
    expect(result!.path[0]).toEqual({ x: 2, y: 5 });
    expect(result!.path[result!.path.length - 1]).toEqual({ x: 8, y: 5 });
  });

  test('path across three polygons', () => {
    const mesh = rowMesh();
    const result = findNavMeshPath(mesh, { x: 1, y: 2 }, { x: 11, y: 2 });
    expect(result).not.toBeNull();
    expect(result!.corridor).toEqual([0, 1, 2]);
    expect(result!.path[0]).toEqual({ x: 1, y: 2 });
    expect(result!.path[result!.path.length - 1]).toEqual({ x: 11, y: 2 });
  });

  test('returns null when start is outside mesh', () => {
    const mesh = createNavMesh(makeSquareMesh());
    expect(findNavMeshPath(mesh, { x: -5, y: 5 }, { x: 8, y: 5 })).toBeNull();
  });

  test('returns null when end is outside mesh', () => {
    const mesh = createNavMesh(makeSquareMesh());
    expect(findNavMeshPath(mesh, { x: 2, y: 5 }, { x: 20, y: 5 })).toBeNull();
  });

  test('returns null when polygons are disconnected', () => {
    // Two polygons with no neighbor links
    const polys: NavMeshPolygon[] = [
      {
        id: 0,
        vertices: [
          { x: 0, y: 0 },
          { x: 4, y: 0 },
          { x: 4, y: 4 },
          { x: 0, y: 4 },
        ],
        portals: [],
      },
      {
        id: 1,
        vertices: [
          { x: 10, y: 0 },
          { x: 14, y: 0 },
          { x: 14, y: 4 },
          { x: 10, y: 4 },
        ],
        portals: [],
      },
    ];
    const mesh = createNavMesh(polys);
    expect(findNavMeshPath(mesh, { x: 2, y: 2 }, { x: 12, y: 2 })).toBeNull();
  });

  test('funnel produces smooth path (no backtracking)', () => {
    const mesh = rowMesh();
    const result = findNavMeshPath(mesh, { x: 1, y: 2 }, { x: 11, y: 2 });
    expect(result).not.toBeNull();
    // Path should be monotonically increasing in x
    for (let i = 1; i < result!.path.length; i++) {
      expect(result!.path[i]!.x).toBeGreaterThanOrEqual(result!.path[i - 1]!.x);
    }
  });

  test('a straight corridor smooths to exactly start and end', () => {
    const mesh = rowMesh();
    // The segment crosses x = 4 at y = 1.6 and x = 8 at y = 2.4, inside both portals.
    const result = findNavMeshPath(mesh, { x: 1, y: 1 }, { x: 11, y: 3 });
    expect(result).not.toBeNull();
    expect(result!.corridor).toEqual([0, 1, 2]);
    expect(result!.path).toEqual([
      { x: 1, y: 1 },
      { x: 11, y: 3 },
    ]);
  });

  test('a corridor that bends turns on the inner corner', () => {
    const mesh = createNavMesh(makeLShapedMesh());
    // The straight segment reaches x = 4 at y = 2.6, in the quadrant the mesh
    // does not cover, so the shortest path inside the mesh touches (4,4).
    const result = findNavMeshPath(mesh, { x: 2, y: 1 }, { x: 7, y: 5 });
    expect(result).not.toBeNull();
    expect(result!.corridor).toEqual([0, 1, 2]);
    expect(result!.path).toEqual([
      { x: 2, y: 1 },
      { x: 4, y: 4 },
      { x: 7, y: 5 },
    ]);
  });

  test('the same bend travelled the other way turns on the same corner', () => {
    // Reversed, the inner corner is on the other side of the funnel.
    const mesh = createNavMesh(makeLShapedMesh());
    const result = findNavMeshPath(mesh, { x: 7, y: 5 }, { x: 2, y: 1 });
    expect(result).not.toBeNull();
    expect(result!.corridor).toEqual([2, 1, 0]);
    expect(result!.path).toEqual([
      { x: 7, y: 5 },
      { x: 4, y: 4 },
      { x: 2, y: 1 },
    ]);
  });
});
