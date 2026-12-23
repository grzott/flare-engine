import { describe, expect, it } from 'bun:test';
import { fmtBand, fmtTime } from '../app/lib/units';

describe('fmtBand', () => {
  it('prints both ends of a band that straddles 1 ms in the unit of the larger', () => {
    // Each end formatted on its own reads "985.00" and "1.020 ms": 985 ms down to 1.02 ms.
    expect(fmtTime(985_000)).toEqual({ value: '985.00', unit: 'µs' });
    expect(fmtBand(985_000, 1_020_000)).toEqual({ min: '0.985', max: '1.020', unit: 'ms' });
  });

  it('does the same across 1 µs', () => {
    expect(fmtBand(940, 1_060)).toEqual({ min: '0.94', max: '1.06', unit: 'µs' });
  });

  it('matches fmtTime when both ends already share a unit', () => {
    for (const [min, max] of [
      [412.4, 431.9],
      [55_600, 57_250],
      [886_300, 951_000],
      [9_160_000, 12_780_000],
    ] as const) {
      const lo = fmtTime(min);
      const hi = fmtTime(max);
      const band = fmtBand(min, max);
      expect([band.min, band.max, band.unit]).toEqual([lo.value, hi.value, hi.unit]);
    }
  });
});
