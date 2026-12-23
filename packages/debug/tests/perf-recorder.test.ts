import { describe, expect, spyOn, test } from 'bun:test';
import { countAllocations } from '@flare-engine/testing/alloc';
import type { PerfRecorderOpts } from '../src/index.js';
import { emitPerfReport, PERF_BENCH_TAG } from '../src/perf-output.js';
import { createPerfRecorder } from '../src/perf-recorder.js';

describe('createPerfRecorder — exported option type', () => {
  test('accepts an options object typed as the exported PerfRecorderOpts', () => {
    const opts: PerfRecorderOpts = { label: 'typed-opts', ringSize: 3 };
    const rec = createPerfRecorder(opts);
    let clock = 0;
    const spy = spyOn(performance, 'now').mockImplementation(() => clock);
    try {
      for (const ms of [1, 2, 3, 4]) {
        rec.beginSection('render');
        clock += ms;
        rec.endSection('render');
      }
    } finally {
      spy.mockRestore();
    }
    const report = rec.flush();
    expect(report.label).toBe('typed-opts');
    // ringSize 3 keeps only the last three of the four samples.
    const s = report.sections.find((x) => x.name === 'render');
    expect(s?.count).toBe(3);
    expect(s?.min).toBeCloseTo(2, 5);
    expect(s?.max).toBeCloseTo(4, 5);
  });
});

describe('createPerfRecorder — percentile correctness', () => {
  /**
   * Drive a section through begin/end pairs with `performance.now` stubbed, so
   * each pair records an exact elapsed value.
   *
   * The original version of this test recorded no assertions at all — its body
   * was comments concluding "we can't freeze performance.now()" — so percentile
   * maths went unverified while the suite reported green (HYG10). `nowMs()`
   * reads `performance.now` at call time, so it is stubbable after all.
   */
  const recordSamples = (ringSize: number, samplesMs: readonly number[]) => {
    let clock = 0;
    const spy = spyOn(performance, 'now').mockImplementation(() => clock);
    try {
      const rec = createPerfRecorder({ label: 'test', ringSize });
      for (const ms of samplesMs) {
        rec.beginSection('render');
        clock += ms;
        rec.endSection('render');
      }
      return rec.flush().sections.find((x) => x.name === 'render');
    } finally {
      spy.mockRestore();
    }
  };

  test('p99 interpolates BETWEEN samples on a 99x1ms + 1x50ms spike', () => {
    // sorted = [1 x99, 50], n = 100. The percentile index is (p/100)*(n-1):
    //   p50 -> 49.5  -> between sorted[49]=1 and sorted[50]=1  -> 1
    //   p95 -> 94.05 -> between sorted[94]=1 and sorted[95]=1  -> 1
    //   p99 -> 98.01 -> between sorted[98]=1 and sorted[99]=50 -> 1 + 49*0.01 = 1.49
    // The p99 value is the discriminating one: returning the max (50), the
    // nearest sample (1), or an off-by-one index all give something != 1.49.
    const samples = [...Array.from({ length: 99 }, () => 1), 50];
    const s = recordSamples(100, samples);

    expect(s?.count).toBe(100);
    expect(s?.min).toBeCloseTo(1, 5);
    expect(s?.max).toBeCloseTo(50, 5);
    expect(s?.p50).toBeCloseTo(1, 5);
    expect(s?.p95).toBeCloseTo(1, 5);
    expect(s?.p99).toBeCloseTo(1.49, 4);
    // mean = (99*1 + 50) / 100
    expect(s?.mean).toBeCloseTo(1.49, 4);
  });

  test('every percentile lands on its exact interpolated value for a 1..100 ramp', () => {
    // sorted = [1..100], n = 100:
    //   p50 -> 49.5  -> 50 + (51-50)*0.5   = 50.5
    //   p95 -> 94.05 -> 95 + (96-95)*0.05  = 95.05
    //   p99 -> 98.01 -> 99 + (100-99)*0.01 = 99.01
    // A ramp separates the three percentiles, so a bug that returns the mean,
    // the max, or the same value for all three cannot pass.
    const s = recordSamples(
      100,
      Array.from({ length: 100 }, (_, i) => i + 1),
    );

    expect(s?.count).toBe(100);
    expect(s?.p50).toBeCloseTo(50.5, 4);
    expect(s?.p95).toBeCloseTo(95.05, 4);
    expect(s?.p99).toBeCloseTo(99.01, 4);
    expect(s?.mean).toBeCloseTo(50.5, 4);
    expect(s?.min).toBeCloseTo(1, 5);
    expect(s?.max).toBeCloseTo(100, 5);
  });

  test('the ring keeps only the most recent ringSize samples', () => {
    // 6 samples into a ring of 4 keeps [3,4,5,6], not [1,2,3,4].
    const s = recordSamples(4, [1, 2, 3, 4, 5, 6]);
    expect(s?.count).toBe(4);
    expect(s?.min).toBeCloseTo(3, 5);
    expect(s?.max).toBeCloseTo(6, 5);
    expect(s?.mean).toBeCloseTo(4.5, 4);
  });

  test('every percentile of four uniform 10ms samples is exactly 10ms', () => {
    const s = recordSamples(4, [10, 10, 10, 10]);
    expect(s?.count).toBe(4);
    expect(s?.min).toBe(10);
    expect(s?.p50).toBe(10);
    expect(s?.p95).toBe(10);
    expect(s?.p99).toBe(10);
    expect(s?.max).toBe(10);
    expect(s?.mean).toBe(10);
  });

  test('percentiles are finite, non-negative and ordered on real-clock samples', () => {
    const rec = createPerfRecorder({ label: 'test', ringSize: 4 });
    for (let i = 0; i < 4; i++) {
      rec.beginSection('s');
      rec.endSection('s');
    }
    const report = rec.flush();
    const s = report.sections.find((x) => x.name === 's');
    expect(s).toBeDefined();
    expect(s?.count).toBe(4);
    // All samples are near-zero elapsed; p50/p95/p99 must be finite and >= 0
    expect((s?.p50 ?? -1) >= 0).toBe(true);
    expect((s?.p95 ?? -1) >= 0).toBe(true);
    expect((s?.p99 ?? -1) >= 0).toBe(true);
    // min <= p50 <= p95 <= p99 <= max
    expect((s?.min ?? 0) <= (s?.p50 ?? 0)).toBe(true);
    expect((s?.p50 ?? 0) <= (s?.p95 ?? 0)).toBe(true);
    expect((s?.p95 ?? 0) <= (s?.p99 ?? 0)).toBe(true);
    expect((s?.p99 ?? 0) <= (s?.max ?? 0)).toBe(true);
  });
});

describe('createPerfRecorder — section bucketing', () => {
  test('separate sections are tracked independently', () => {
    const rec = createPerfRecorder({ label: 'test', ringSize: 10 });
    for (let i = 0; i < 5; i++) {
      rec.beginSection('a');
      rec.endSection('a');
    }
    for (let i = 0; i < 3; i++) {
      rec.beginSection('b');
      rec.endSection('b');
    }
    const report = rec.flush();
    const a = report.sections.find((x) => x.name === 'a');
    const b = report.sections.find((x) => x.name === 'b');
    expect(a?.count).toBe(5);
    expect(b?.count).toBe(3);
  });

  test('endSection without a matching beginSection is a no-op (no throw)', () => {
    const rec = createPerfRecorder({ label: 'test', ringSize: 10 });
    expect(() => rec.endSection('missing')).not.toThrow();
    const report = rec.flush();
    expect(report.sections.length).toBe(0);
  });

  test('endSection after a reset() inside the section records nothing', () => {
    const rec = createPerfRecorder({ label: 'test', ringSize: 10 });
    // A clock far from 0, as in a process that has been running for a while.
    let clock = 600_000;
    const spy = spyOn(performance, 'now').mockImplementation(() => clock);
    try {
      rec.beginSection('update');
      clock += 2;
      rec.reset();
      clock += 2;
      rec.endSection('update');
      expect(rec.flush().sections.find((x) => x.name === 'update')?.count).toBe(0);

      for (const ms of [1, 2, 3]) {
        rec.beginSection('update');
        clock += ms;
        rec.endSection('update');
      }
    } finally {
      spy.mockRestore();
    }
    const s = rec.flush().sections.find((x) => x.name === 'update');
    expect(s?.count).toBe(3);
    expect(s?.min).toBeCloseTo(1, 5);
    expect(s?.max).toBeCloseTo(3, 5);
    expect(s?.mean).toBeCloseTo(2, 5);
  });

  test('a second endSection with no beginSection in between records nothing', () => {
    const rec = createPerfRecorder({ label: 'test', ringSize: 10 });
    let clock = 1000;
    const spy = spyOn(performance, 'now').mockImplementation(() => clock);
    try {
      rec.beginSection('render');
      clock += 4;
      rec.endSection('render');
      clock += 50;
      rec.endSection('render');
    } finally {
      spy.mockRestore();
    }
    const s = rec.flush().sections.find((x) => x.name === 'render');
    expect(s?.count).toBe(1);
    expect(s?.max).toBeCloseTo(4, 5);
  });

  test('a second beginSection restarts the section from the later time', () => {
    const rec = createPerfRecorder({ label: 'test', ringSize: 10 });
    let clock = 1000;
    const spy = spyOn(performance, 'now').mockImplementation(() => clock);
    try {
      rec.beginSection('render');
      clock += 30;
      rec.beginSection('render');
      clock += 5;
      rec.endSection('render');
    } finally {
      spy.mockRestore();
    }
    const s = rec.flush().sections.find((x) => x.name === 'render');
    expect(s?.count).toBe(1);
    expect(s?.max).toBeCloseTo(5, 5);
  });
});

describe('createPerfRecorder — counter tracking', () => {
  test('counter min/max/sum/mean are correct after several recordFrame calls', () => {
    const rec = createPerfRecorder({ label: 'test', ringSize: 10 });
    rec.recordFrame({ drawCalls: 10 });
    rec.recordFrame({ drawCalls: 20 });
    rec.recordFrame({ drawCalls: 30 });
    const report = rec.flush();
    const c = report.counters.find((x) => x.name === 'drawCalls');
    expect(c).toBeDefined();
    expect(c?.count).toBe(3);
    expect(c?.min).toBe(10);
    expect(c?.max).toBe(30);
    expect(c?.sum).toBe(60);
    expect(c?.mean).toBeCloseTo(20, 5);
  });

  test('recordFrame with no counters arg still increments frameCount', () => {
    const rec = createPerfRecorder({ label: 'test', ringSize: 10 });
    rec.recordFrame();
    rec.recordFrame();
    const report = rec.flush();
    expect(report.frameCount).toBe(2);
    expect(report.counters.length).toBe(0);
  });

  test('recordFrame allocates nothing once its counters exist', () => {
    const rec = createPerfRecorder({ label: 'test', ringSize: 10 });
    // The caller reuses one counters object; a fresh literal per frame would be its own garbage.
    const frame = { drawCalls: 0, particles: 0 };
    const record = (): void => {
      frame.drawCalls += 1;
      frame.particles += 3;
      rec.recordFrame(frame);
    };
    const recordBare = (): void => rec.recordFrame();
    for (let i = 0; i < 200; i++) {
      record();
      recordBare();
    }

    expect(countAllocations(record)).toBe(0);
    expect(countAllocations(recordBare)).toBe(0);
    const report = rec.flush();
    expect(report.frameCount).toBeGreaterThanOrEqual(800);
    expect(report.counters.map((c) => c.name)).toEqual(['drawCalls', 'particles']);
  });
});

describe('createPerfRecorder — counter reuse after reset', () => {
  test('reset clears a counter: count, min and max restart from the next frames', () => {
    const rec = createPerfRecorder({ label: 'test', ringSize: 10 });
    rec.recordFrame({ particles: 100 });
    const r1 = rec.flush();
    const c1 = r1.counters.find((x) => x.name === 'particles');
    expect(c1?.count).toBe(1);
    // 100 is below the later minimum, so a min that survived reset would show.
    rec.reset();
    rec.recordFrame({ particles: 200 });
    rec.recordFrame({ particles: 300 });
    const r2 = rec.flush();
    const c2 = r2.counters.find((x) => x.name === 'particles');
    expect(c2?.count).toBe(2);
    expect(c2?.min).toBe(200);
    expect(c2?.max).toBe(300);
  });
});

describe('createPerfRecorder — JSON parseability', () => {
  test('flush output round-trips through JSON.stringify + JSON.parse', () => {
    const rec = createPerfRecorder({ label: 'bench-test', ringSize: 5 });
    for (let i = 0; i < 3; i++) {
      rec.beginSection('tick');
      rec.endSection('tick');
      rec.recordFrame({ entities: i * 10 });
    }
    const report = rec.flush();
    const json = JSON.stringify(report);
    const parsed = JSON.parse(json) as typeof report;
    expect(parsed.label).toBe('bench-test');
    expect(parsed.frameCount).toBe(3);
    expect(Array.isArray(parsed.sections)).toBe(true);
    expect(Array.isArray(parsed.counters)).toBe(true);
    const s = parsed.sections.find((x: { name: string }) => x.name === 'tick');
    expect(s?.count).toBe(3);
    const c = parsed.counters.find((x: { name: string }) => x.name === 'entities');
    expect(c?.count).toBe(3);
  });
});

describe('emitPerfReport — sentinel-tag stability', () => {
  test('output line starts with the sentinel tag [perf-bench]', () => {
    const rec = createPerfRecorder({ label: 'sentinel-test', ringSize: 5 });
    rec.recordFrame();
    const report = rec.flush();

    const logSpy = spyOn(console, 'log').mockImplementation(() => {});
    try {
      emitPerfReport(report);
      expect(logSpy).toHaveBeenCalledTimes(1);
      const line: string = logSpy.mock.calls[0]?.[0] as string;
      expect(line.startsWith(PERF_BENCH_TAG)).toBe(true);
      expect(line.startsWith('[perf-bench]')).toBe(true);
    } finally {
      logSpy.mockRestore();
    }
  });

  test('emitted line after the tag is valid JSON containing the report', () => {
    const rec = createPerfRecorder({ label: 'json-tag-test', ringSize: 5 });
    rec.recordFrame({ x: 1 });
    const report = rec.flush();

    const logSpy = spyOn(console, 'log').mockImplementation(() => {});
    try {
      emitPerfReport(report);
      const line: string = logSpy.mock.calls[0]?.[0] as string;
      const jsonPart = line.slice(PERF_BENCH_TAG.length).trim();
      const parsed = JSON.parse(jsonPart) as typeof report;
      expect(parsed.label).toBe('json-tag-test');
      expect(parsed.frameCount).toBe(1);
    } finally {
      logSpy.mockRestore();
    }
  });

  test('PERF_BENCH_TAG constant equals the literal string [perf-bench]', () => {
    expect(PERF_BENCH_TAG).toBe('[perf-bench]');
  });
});

describe('createPerfRecorder — durationMs', () => {
  const withClock = (run: (setClock: (t: number) => void) => void) => {
    let clock = 0;
    const spy = spyOn(performance, 'now').mockImplementation(() => clock);
    try {
      run((t) => {
        clock = t;
      });
    } finally {
      spy.mockRestore();
    }
  };

  test('is 0 when flushed before any recordFrame, even after sections ran', () => {
    withClock((setClock) => {
      const rec = createPerfRecorder({ label: 'test', ringSize: 4 });
      setClock(50);
      rec.beginSection('a');
      setClock(80);
      rec.endSection('a');
      setClock(500);
      expect(rec.flush().durationMs).toBe(0);
    });
  });

  test('spans from the first recordFrame to the flush', () => {
    withClock((setClock) => {
      const rec = createPerfRecorder({ label: 'test', ringSize: 4 });
      // A section before the first frame must not start the run.
      setClock(40);
      rec.beginSection('a');
      setClock(60);
      rec.endSection('a');
      setClock(100);
      rec.recordFrame();
      // A later frame must not restart it.
      setClock(200);
      rec.recordFrame();
      setClock(350);
      expect(rec.flush().durationMs).toBe(250);
      // flush does not end the run: a later flush keeps measuring from t=100.
      setClock(600);
      expect(rec.flush().durationMs).toBe(500);
    });
  });

  test('reset restarts the run at the next recordFrame', () => {
    withClock((setClock) => {
      const rec = createPerfRecorder({ label: 'test', ringSize: 4 });
      setClock(100);
      rec.recordFrame();
      setClock(350);
      rec.reset();
      setClock(380);
      expect(rec.flush().durationMs).toBe(0);
      setClock(400);
      rec.recordFrame();
      setClock(420);
      expect(rec.flush().durationMs).toBe(20);
    });
  });
});

describe('createPerfRecorder — reset', () => {
  test('reset clears frameCount + sections + counters', () => {
    const rec = createPerfRecorder({ label: 'test', ringSize: 10 });
    rec.beginSection('a');
    rec.endSection('a');
    rec.recordFrame({ x: 5 });
    rec.reset();
    const report = rec.flush();
    expect(report.frameCount).toBe(0);
    // Sections exist but filled = 0
    const s = report.sections.find((x) => x.name === 'a');
    expect(s?.count).toBe(0);
    // Counters exist but count = 0
    const c = report.counters.find((x) => x.name === 'x');
    expect(c?.count).toBe(0);
  });
});
