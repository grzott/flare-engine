import { describe, expect, it } from 'bun:test';
import {
  busiestThread,
  type CoreReading,
  coresPerRow,
  isReady,
  parseClusters,
  parseCoreReadings,
} from '../scripts/android-cores.mjs';

// The Pixel 7, as `android-driver.mjs` reads it.
const CLUSTERS = parseClusters('0 1 2 3 max 1803000\n4 5 max 2348000\n6 7 max 2850000\n');
const PAGE = '/proc/100/task/111';
const OTHER_TAB = '/proc/200/task/222';

function reading(
  atMs: number,
  over: Partial<CoreReading> & { fastCap?: number } = {},
): CoreReading {
  const { fastCap = 2850000, ...rest } = over;
  return {
    atMs,
    capsKhz: [1803000, 2348000, fastCap],
    thread: PAGE,
    allowed: '0-7',
    ticks: atMs / 10,
    ...rest,
  };
}

describe('parseClusters', () => {
  it('reads the cores and the top clock of each cluster', () => {
    expect(CLUSTERS).toEqual([
      { cpus: [0, 1, 2, 3], maxKhz: 1803000 },
      { cpus: [4, 5], maxKhz: 2348000 },
      { cpus: [6, 7], maxKhz: 2850000 },
    ]);
  });

  it('refuses what is not a cluster, so a phone that hides its clocks stops the capture', () => {
    expect(() => parseClusters('')).toThrow('not a core cluster');
    expect(() => parseClusters('6 7 max ')).toThrow('not a core cluster');
    expect(() => parseClusters('cat: Permission denied')).toThrow('not a core cluster');
  });
});

describe('parseCoreReadings', () => {
  it('reads the time, the caps, the thread, its allowed cores and the CPU time it used', () => {
    const line = `1797782192.438022 1803000,2348000,2802000 ${PAGE} 0-5 40 2\r\n`;
    expect(parseCoreReadings(line)).toEqual([
      {
        atMs: 1797782192438.022,
        capsKhz: [1803000, 2348000, 2802000],
        thread: PAGE,
        allowed: '0-5',
        ticks: 42,
      },
    ]);
  });

  it('drops a line cut short, a thread that ended and anything that is not a reading', () => {
    expect(parseCoreReadings(`1.5 2850000 ${PAGE} 0-7 1`)).toEqual([]);
    expect(parseCoreReadings(`1.5 2850000 ${PAGE}  1 1\n`)).toEqual([]);
    expect(parseCoreReadings('a line of six words here\n')).toEqual([]);
    expect(parseCoreReadings('')).toEqual([]);
  });
});

describe('busiestThread', () => {
  it('names the thread that worked during the readings, not one that had worked before', () => {
    const readings = [
      reading(0, { thread: OTHER_TAB, ticks: 90_000 }),
      reading(0, { ticks: 10 }),
      reading(100, { thread: OTHER_TAB, ticks: 90_001 }),
      reading(100, { ticks: 20 }),
    ];
    expect(busiestThread(readings)).toBe(PAGE);
  });

  it('names none when none worked', () => {
    expect(busiestThread([])).toBeNull();
    expect(busiestThread([reading(0, { ticks: 5 }), reading(100, { ticks: 5 })])).toBeNull();
  });
});

describe('isReady', () => {
  it('needs every fastest core, however the list is written', () => {
    expect(isReady(reading(0), CLUSTERS)).toBe(true);
    expect(isReady(reading(0, { allowed: '0-3,6-7' }), CLUSTERS)).toBe(true);
    expect(isReady(reading(0, { allowed: '4,6,7' }), CLUSTERS)).toBe(true);
    expect(isReady(reading(0, { allowed: '0-5' }), CLUSTERS)).toBe(false);
    expect(isReady(reading(0, { allowed: '0-6' }), CLUSTERS)).toBe(false);
  });

  it('needs the fastest cores within 2% of their top clock', () => {
    expect(isReady(reading(0, { fastCap: 2802000 }), CLUSTERS)).toBe(true);
    expect(isReady(reading(0, { fastCap: 2704000 }), CLUSTERS)).toBe(false);
  });

  it('finds the fastest cluster by its clock, not by its place', () => {
    const reversed = [...CLUSTERS].reverse();
    const at = { ...reading(0), capsKhz: [2049000, 2348000, 1803000] };
    expect(isReady(at, reversed)).toBe(false);
    expect(isReady({ ...at, capsKhz: [2850000, 2348000, 1803000] }, reversed)).toBe(true);
  });
});

describe('coresPerRow', () => {
  const spans = [
    { startedAt: 0, endedAt: 200 },
    { startedAt: 250, endedAt: 400 },
  ];

  it('gives a row one list of cores when they held, and each list when they changed', () => {
    const readings = [0, 100, 200, 300].map((at) => reading(at));
    readings.push(reading(400, { allowed: '0-5' }));
    const rows = coresPerRow({ readings, clusters: CLUSTERS, spans });
    expect(rows.map((r) => r.allowed)).toEqual([['0-7'], ['0-7', '0-5']]);
    expect(rows.map((r) => r.keptFastest)).toEqual([true, false]);
  });

  it('says so when a row held the same cores throughout, but without the fastest', () => {
    const readings = [0, 100, 300].map((at) => reading(at, { allowed: at < 250 ? '0-5' : '4-7' }));
    const rows = coresPerRow({ readings, clusters: CLUSTERS, spans });
    expect(rows.map((r) => r.allowed)).toEqual([['0-5'], ['4-7']]);
    expect(rows.map((r) => r.keptFastest)).toEqual([false, true]);
  });

  it('keeps the cap of most of the row, so a dip counts only when it lasted', () => {
    const readings = [
      reading(0, { fastCap: 1745000 }),
      reading(100, { fastCap: 2850000 }),
      reading(200, { fastCap: 2704000 }),
      reading(250, { fastCap: 2850000 }),
      reading(300, { fastCap: 2049000 }),
      reading(400, { fastCap: 2049000 }),
    ];
    const rows = coresPerRow({ readings, clusters: CLUSTERS, spans });
    expect(rows.map((r) => r.fastCapMhz)).toEqual([2704, 2049]);
    expect(rows.map((r) => r.fastMaxMhz)).toEqual([2850, 2850]);
  });

  it('leaves out what was read between two rows', () => {
    const readings = [
      reading(100),
      reading(225, { fastCap: 2049000, allowed: '0-5' }),
      reading(300),
    ];
    expect(coresPerRow({ readings, clusters: CLUSTERS, spans })).toEqual([
      { allowed: ['0-7'], keptFastest: true, fastCapMhz: 2850, fastMaxMhz: 2850 },
      { allowed: ['0-7'], keptFastest: true, fastCapMhz: 2850, fastMaxMhz: 2850 },
    ]);
  });

  it('throws for a row nothing was read in', () => {
    expect(() =>
      coresPerRow({ readings: [reading(0), reading(225)], clusters: CLUSTERS, spans }),
    ).toThrow('row 2 ended without one reading');
  });
});
