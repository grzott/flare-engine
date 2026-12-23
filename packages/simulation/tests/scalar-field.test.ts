import { describe, expect, test } from 'bun:test';
import { createScalarField } from '../src/index.js';

// Strided field total via cell-center sample grid.
const fieldTotal = (f: ReturnType<typeof createScalarField>): number => {
  let s = 0;
  for (let y = 0; y < f.h; y += f.cell) {
    for (let x = 0; x < f.w; x += f.cell) s += f.sample(x, y);
  }
  return s;
};

describe('ScalarField', () => {
  test('deposit then sample reads back positive at the splat', () => {
    const f = createScalarField(120, 80, 4);
    expect(f.sample(40, 40)).toBe(0);
    f.deposit(40, 40, 5);
    expect(f.sample(40, 40)).toBeGreaterThan(0);
  });

  test('sample interpolates bilinearly between cell centres', () => {
    const f = createScalarField(120, 80, 4);
    f.deposit(40, 40, 5); // lands in cell (10, 10), whose centre is (42, 42)

    expect(f.sample(42, 42)).toBe(5); // on the centre: that cell alone
    expect(f.sample(44, 42)).toBe(2.5); // midway to the empty cell on the right
    expect(f.sample(42, 44)).toBe(2.5); // midway to the empty cell below
    expect(f.sample(43, 42)).toBe(3.75); // a quarter of the way: 5 · 0.75
    expect(f.sample(40, 40)).toBe(1.25); // corner shared by four cells: 5 / 4
    expect(f.sample(44, 44)).toBe(1.25);
    expect(f.sample(46, 42)).toBe(0); // centre of the next cell
  });

  test('meanValue and maxValue visit every stride-th cell', () => {
    const f = createScalarField(16, 8, 4); // 4 × 2 cells, row-major
    const values = [8, 100, 4, 46, 2, 70, 6, 30];
    for (let i = 0; i < values.length; i++) {
      f.deposit((i % 4) * 4 + 2, Math.floor(i / 4) * 4 + 2, values[i] ?? 0);
    }

    expect(f.meanValue(1)).toBe(33.25); // 266 / 8
    expect(f.maxValue(1)).toBe(100);
    expect(f.meanValue(2)).toBe(5); // cells 0, 2, 4, 6: (8 + 4 + 2 + 6) / 4
    expect(f.maxValue(2)).toBe(8);
    expect(f.meanValue(3)).toBe(20); // cells 0, 3, 6: (8 + 46 + 6) / 3
    expect(f.maxValue(3)).toBe(46);
  });

  test('localMean of a uniform field is that value, wherever and however wide', () => {
    const f = createScalarField(40, 40, 4);
    for (let y = 2; y < 40; y += 4) {
      for (let x = 2; x < 40; x += 4) f.deposit(x, y, 3);
    }
    expect(f.localMean(22, 22, 4)).toBe(3);
    expect(f.localMean(22, 22, 8)).toBe(3);
    expect(f.localMean(2, 2, 8)).toBe(3); // the neighbourhood wraps round both edges
  });

  test('localMean ignores cells beyond the radius', () => {
    const f = createScalarField(40, 40, 4);
    f.deposit(34, 22, 9); // three cells right of the query cell
    expect(f.localMean(22, 22, 4)).toBe(0);
    expect(f.localMean(22, 22, 8)).toBe(0);
  });

  test('localMean averages the disc of cells, not the square around it', () => {
    // Query cell (5, 5), centre (22, 22); a one-cell radius covers that cell and its 4 neighbours.
    const corner = createScalarField(40, 40, 4);
    corner.deposit(26, 26, 1); // cell (6, 6), diagonal to the query cell
    expect(corner.localMean(22, 22, 4)).toBe(0);

    const centre = createScalarField(40, 40, 4);
    centre.deposit(22, 22, 1);
    expect(centre.localMean(22, 22, 4)).toBe(1 / 5);

    const side = createScalarField(40, 40, 4);
    side.deposit(26, 22, 1); // cell (6, 5), right of the query cell
    expect(side.localMean(22, 22, 4)).toBe(1 / 5);

    // A two-cell radius covers 13 cells: (±2, ±1) and (±1, ±2) fall outside, (±1, ±1) inside.
    expect(corner.localMean(22, 22, 8)).toBe(1 / 13);
    const outside = createScalarField(40, 40, 4);
    outside.deposit(30, 26, 1); // cell (7, 6), offset (2, 1)
    expect(outside.localMean(22, 22, 8)).toBe(0);
  });

  test('toRGBA maps low → mid → hi → knot by value and scales rgb by brightness', () => {
    const f = createScalarField(32, 4, 4); // one row of 8 cells
    const values = [0, 2, 4, 5, 7, 8, 16, -4];
    for (let i = 0; i < values.length; i++) f.deposit(i * 4 + 2, 2, values[i] ?? 0);

    const out = new Uint8Array(32).fill(9);
    f.toRGBA(out, 8, [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 0.5, 0]);

    // v = smoothstep(value / norm) picks the band and is also the brightness; bytes truncate.
    expect(Array.from(out)).toEqual([
      // 0 → v 0: black, but opaque.
      0, 0, 0, 255,
      // 2 → v 0.15625, 31.25% of the way low→mid: (0.6875, 0.3125, 0) · 39.84.
      27, 12, 0, 255,
      // 4 → v 0.5, the start of the mid→hi band: pure mid at half brightness (127.5).
      0, 127, 0, 255,
      // 5 → v 0.68359375, 52.455% of the way mid→hi: (0, 0.47545, 0.52455) · 174.32.
      0, 82, 91, 255,
      // 7 → v 0.95703125, 71.354% of the way hi→knot: (0.71354, 0.35677, 0.28646) · 244.04.
      174, 87, 69, 255,
      // 8 → v 1: pure knot at full brightness.
      255, 127, 0, 255,
      // 16 → above norm, clamped to v 1.
      255, 127, 0, 255,
      // −4 → negative, clamped to 0.
      0, 0, 0, 255,
    ]);
  });

  test('resize recomputes the grid from the new size and clears the data', () => {
    const f = createScalarField(120, 80, 4);
    expect([f.w, f.h, f.cols, f.rows]).toEqual([120, 80, 30, 20]);
    f.deposit(42, 42, 5);

    f.resize(50, 30);

    expect([f.w, f.h, f.cols, f.rows, f.cell]).toEqual([50, 30, 13, 8, 4]); // ceil(12.5), ceil(7.5)
    expect(f.maxValue(1)).toBe(0);
    expect(f.sample(42, 42)).toBe(0);

    // 13 × 8 = 104 cells, so 104 in one cell is a mean of exactly 1.
    f.deposit(50, 30, 104); // cell (12, 7), the last one, centred on (50, 30)
    expect(f.meanValue(1)).toBe(1);
    expect(f.sample(50, 30)).toBe(104);
  });

  test('step with no diffusion multiplies each cell by decayRate exactly', () => {
    const f = createScalarField(120, 80, 4);
    f.deposit(60, 40, 10);
    // (62, 42) is the centre of the deposit cell, so the bilinear read is that cell alone.
    expect(f.sample(62, 42)).toBe(10);
    const mean0 = f.meanValue(1);

    f.step(0, 0.5, Number.POSITIVE_INFINITY);
    expect(f.sample(62, 42)).toBe(5);
    expect(f.sample(66, 42)).toBe(0);
    expect(f.maxValue(1)).toBe(5);
    expect(f.meanValue(1)).toBe(mean0 * 0.5);

    for (let i = 0; i < 3; i++) f.step(0, 0.5, Number.POSITIVE_INFINITY);
    expect(f.sample(62, 42)).toBe(10 * 0.5 ** 4);
    expect(f.meanValue(1)).toBe(mean0 * 0.5 ** 4);
  });

  test('diffuse plus decay scales total mass by decayRate each step', () => {
    const f = createScalarField(160, 120, 4);
    f.deposit(80, 60, 100);
    const total0 = fieldTotal(f);
    for (let i = 0; i < 10; i++) f.step(0.4, 0.9, Number.POSITIVE_INFINITY);
    const expected = total0 * 0.9 ** 10;
    expect(Math.abs(fieldTotal(f) - expected)).toBeLessThan(expected * 1e-4);
  });

  test('pure diffuse (decayRate=1) conserves total mass within 2%', () => {
    const f = createScalarField(160, 120, 4);
    f.deposit(80, 60, 100);
    const total0 = fieldTotal(f);
    for (let i = 0; i < 20; i++) f.step(1, 1, Number.POSITIVE_INFINITY);
    const total1 = fieldTotal(f);
    expect(Math.abs(total1 - total0)).toBeLessThan(total0 * 0.02);
  });

  test('erode multiplies a region toward zero', () => {
    const f = createScalarField(120, 80, 4);
    f.deposit(40, 40, 10);
    expect(f.sample(40, 40)).toBeGreaterThan(0);
    f.erode(40, 40, 10, 0);
    expect(f.sample(40, 40)).toBe(0);
  });

  describe('erode and localMean visit each cell once', () => {
    type Field = ReturnType<typeof createScalarField>;
    const filled = (edge: 'toroidal' | 'clamp', value: number): Field => {
      const f = createScalarField(40, 40, 4, edge);
      for (let y = 2; y < 40; y += 4) for (let x = 2; x < 40; x += 4) f.deposit(x, y, value);
      return f;
    };
    const cellValue = (f: Field, col: number, row: number): number =>
      f.sample(col * 4 + 2, row * 4 + 2);
    const rowValues = (f: Field, row: number): number[] => {
      const out: number[] = [];
      for (let col = 0; col < f.cols; col++) out.push(cellValue(f, col, row));
      return out;
    };

    test('erode at a clamped edge multiplies the edge cells once', () => {
      const f = filled('clamp', 16);
      f.erode(2, 22, 12, 0.5); // cell (0, 5), a radius of three cells
      expect(rowValues(f, 5)).toEqual([8, 8, 8, 8, 16, 16, 16, 16, 16, 16]);
      expect(rowValues(f, 2)).toEqual([8, 16, 16, 16, 16, 16, 16, 16, 16, 16]);
      expect(rowValues(f, 1)).toEqual([16, 16, 16, 16, 16, 16, 16, 16, 16, 16]);
    });

    test('erode in a clamped corner multiplies the corner cell once', () => {
      const f = filled('clamp', 16);
      f.erode(2, 2, 4, 0.5);
      expect(rowValues(f, 0)).toEqual([8, 8, 16, 16, 16, 16, 16, 16, 16, 16]);
      expect(rowValues(f, 1)).toEqual([8, 16, 16, 16, 16, 16, 16, 16, 16, 16]);
    });

    test('erode centred outside a clamped field reaches only the cells its disc covers', () => {
      const out = filled('clamp', 16);
      out.erode(-20, 22, 4, 0.5); // five cells left of the field, a radius of one
      expect(rowValues(out, 5)).toEqual([16, 16, 16, 16, 16, 16, 16, 16, 16, 16]);

      const reaching = filled('clamp', 16);
      reaching.erode(-6, 22, 12, 0.5); // cell (-2, 5), a radius of three
      expect(rowValues(reaching, 5)).toEqual([8, 8, 16, 16, 16, 16, 16, 16, 16, 16]);
      expect(rowValues(reaching, 3)).toEqual([8, 16, 16, 16, 16, 16, 16, 16, 16, 16]);
    });

    test('erode with a disc wider than a toroidal field multiplies no cell twice', () => {
      const f = filled('toroidal', 16);
      f.erode(22, 22, 24, 0.5); // a radius of six cells on a field ten wide
      expect(rowValues(f, 5)).toEqual([8, 8, 8, 8, 8, 8, 8, 8, 8, 8]);
      for (let row = 0; row < 10; row++) {
        for (const v of rowValues(f, row)) expect(v === 8 || v === 16).toBe(true);
      }
      // (0, 0) is five cells from (5, 5) on both axes: outside the disc.
      expect(cellValue(f, 0, 0)).toBe(16);
    });

    test('localMean at a clamped edge counts the edge cell once', () => {
      const f = createScalarField(40, 40, 4, 'clamp');
      f.deposit(2, 22, 13);
      // Cell (0, 5) and its three neighbours inside the field.
      expect(f.localMean(2, 22, 4)).toBe(13 / 4);
      expect(f.localMean(-20, 22, 4)).toBe(0);
      expect(filled('clamp', 3).localMean(2, 2, 8)).toBe(3);
    });

    test('localMean with a disc wider than a toroidal field is the mean of the field', () => {
      const f = createScalarField(40, 40, 4);
      f.deposit(6, 30, 100);
      expect(f.localMean(22, 22, 1000)).toBe(1);
    });
  });

  test('step clamps cells to maxVal', () => {
    const f = createScalarField(120, 80, 4);
    for (let i = 0; i < 50; i++) f.deposit(40, 40, 10); // 500 in cell (10, 10), centre (42, 42)
    f.step(0, 1, 1);
    expect(f.sample(42, 42)).toBe(1);
    expect(f.maxValue(1)).toBe(1);
    expect(f.sample(40, 40)).toBe(0.25); // corner shared with three empty cells
  });

  test('gradient points from low toward high field value', () => {
    const f = createScalarField(200, 200, 4);
    const cx = 120;
    const cy = 80;
    for (let k = 0; k < 20; k++) f.deposit(cx, cy, 10); // 200 in the cell whose corner is (cx, cy)

    const out = { x: 0, y: 0 };
    // One cell to the left: gradient(cx-cell) samples (cx) and (cx-2*cell). (cx, cy) is a corner
    // of the deposit cell, so it reads 200 / 4 = 50; the far sample reads 0. The x component is
    // positive (points right toward the deposit) and both y samples miss the deposit.
    f.gradient(cx - f.cell, cy, out);
    expect(out).toEqual({ x: 50, y: 0 });

    // One cell above: gradient(cy-cell) samples (cy) and (cy-2*cell), the same two readings on
    // the other axis → y component is positive (points down toward the deposit).
    f.gradient(cx, cy - f.cell, out);
    expect(out).toEqual({ x: 0, y: 50 });
  });

  test('edge modes differ: clamp vs toroidal at wrapped boundary', () => {
    const size = 80;
    const cell = 4;
    const tField = createScalarField(size, size, cell, 'toroidal');
    const cField = createScalarField(size, size, cell, 'clamp');

    // Deposit at x=0 (leftmost col). Toroidal wraps: sampling just inside the right edge
    // (with fractional gx≈19.5) reads xb=wrap(20)=col 0 and "sees" the deposit.
    // Clamp: xb=clamp(20,19)=col 19 which is zero → reads nothing.
    tField.deposit(0, size / 2, 100);
    cField.deposit(0, size / 2, 100);

    // probX = size - 0.1 → gx ≈ 19.475, x0=19, fx≈0.475, xa=19, xb=wrap(20)=0 (toro) or 19 (clamp).
    const probX = size - 0.1;
    const probY = size / 2;
    const tVal = tField.sample(probX, probY);
    const cVal = cField.sample(probX, probY);

    // Toroidal wraps and reads a positive value; clamp does not wrap so reads zero.
    expect(tVal).toBeGreaterThan(0);
    expect(cVal).toBe(0);
  });
});
