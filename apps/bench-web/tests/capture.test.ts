import { describe, expect, it } from 'bun:test';
import {
  ANDROID_MIN_GAP_S,
  androidGapRefusal,
  classifyHostLoad,
  compareToBaseline,
  devtoolsSocketPublished,
  foldRefusalWarnings,
  verifyAppended,
} from '../scripts/capture.js';

/**
 * Cover for the capture guard added 2026-08-25, after a session in which the runner's exit code
 * was wrong in both directions on the same day:
 *
 *   - `bench:web:gpu` wrote all 18 records, then Bun panicked at teardown and exited 3.
 *   - Five Android captures exited 1 having appended nothing, each slow enough to look like work.
 *
 * The guard therefore decides from the lane history, never from the exit code. These tests pin
 * the four shapes it must tell apart.
 */

const stamp = '2026-08-25T06:38:52.296Z';

function rec(capturedAt: string, name: string): string {
  return JSON.stringify({ capturedAt, name, p50Ms: 1.23 });
}

describe('verifyAppended', () => {
  it('accepts a capture whose records all share one capturedAt', () => {
    const after = [rec(stamp, 'a'), rec(stamp, 'b'), rec(stamp, 'c')];
    const v = verifyAppended(0, after);
    expect(v.ok).toBe(true);
    expect(v.appended).toBe(3);
  });

  it('counts only what THIS capture appended, ignoring prior history', () => {
    const prior = [rec('2026-08-24T00:00:00.000Z', 'old')];
    const after = [...prior, rec(stamp, 'a'), rec(stamp, 'b')];
    const v = verifyAppended(prior.length, after);
    expect(v.ok).toBe(true);
    expect(v.appended).toBe(2);
  });

  it('REFUSES a capture that appended nothing — the run measured nothing', () => {
    // The exact shape of the five failed Android runs: the process ran, took real time, and
    // wrote zero records. Folding after this republishes the previous window as current.
    const history = [rec('2026-08-24T00:00:00.000Z', 'old')];
    const v = verifyAppended(history.length, history);
    expect(v.ok).toBe(false);
    expect(v.appended).toBe(0);
    expect(v.reason).toContain('appended NO records');
  });

  it('refuses a truncated write — an appended line that does not parse', () => {
    const after = [rec(stamp, 'a'), '{"capturedAt":"2026-08-25T06:38:52.296Z","nam'];
    const v = verifyAppended(0, after);
    expect(v.ok).toBe(false);
    expect(v.reason).toContain('truncated');
  });

  it('refuses appended records that carry no capturedAt — provenance is incomplete', () => {
    const after = [rec(stamp, 'a'), JSON.stringify({ name: 'b', p50Ms: 1 })];
    const v = verifyAppended(0, after);
    expect(v.ok).toBe(false);
    expect(v.reason).toContain('capturedAt');
  });

  it('refuses a window spanning two capturedAt values — two runs interleaved as one', () => {
    const after = [rec(stamp, 'a'), rec('2026-08-25T07:00:00.000Z', 'b')];
    const v = verifyAppended(0, after);
    expect(v.ok).toBe(false);
    expect(v.reason).toContain('distinct capturedAt');
  });

  it('refuses a history that shrank during the capture', () => {
    const v = verifyAppended(5, [rec(stamp, 'a')]);
    expect(v.ok).toBe(false);
    expect(v.reason).toContain('SHRANK');
  });
});

describe('devtoolsSocketPublished', () => {
  it('detects the socket in real /proc/net/unix output', () => {
    const out = [
      'Num       RefCount Protocol Flags    Type St Inode Path',
      'ffff0001: 00000002 00000000 00010000 0001 01 123456 @chrome_devtools_remote',
      'ffff0002: 00000002 00000000 00010000 0001 01 123457 /dev/socket/logd',
    ].join('\n');
    expect(devtoolsSocketPublished(out)).toBe(true);
  });

  it('returns false when Chrome is backgrounded and has dropped the socket', () => {
    // Chrome keeps its process when backgrounded, so a pid check would pass here — this is the
    // state that produced five silent Android failures.
    const out = [
      'Num       RefCount Protocol Flags    Type St Inode Path',
      'ffff0002: 00000002 00000000 00010000 0001 01 123457 /dev/socket/logd',
    ].join('\n');
    expect(devtoolsSocketPublished(out)).toBe(false);
  });

  it('returns false for empty output', () => {
    expect(devtoolsSocketPublished('')).toBe(false);
  });
});

describe('classifyHostLoad', () => {
  it('calls a quiet machine quiet', () => {
    expect(classifyHostLoad(4.3).level).toBe('quiet');
  });

  it('warns from 8% — where this machine started disagreeing with its own baseline', () => {
    expect(classifyHostLoad(8).level).toBe('noisy');
    expect(classifyHostLoad(11).level).toBe('noisy');
  });

  it('refuses at the same 15% bar the node lane already enforces', () => {
    expect(classifyHostLoad(15).level).toBe('busy');
    expect(classifyHostLoad(40).level).toBe('busy');
  });

  it('states the measured figure in its reason, not just the verdict', () => {
    expect(classifyHostLoad(11.25).reason).toContain('11.3');
  });
});

describe('compareToBaseline', () => {
  const baseline = new Map([
    ['render.flush 1000', 11.3],
    ['render.flush 5000', 56.1],
    ['render.sort 500', 0.004],
  ]);

  it('is silent when a capture matches its baseline', () => {
    const fresh = new Map([
      ['render.flush 1000', 11.2],
      ['render.flush 5000', 56.5],
    ]);
    const d = compareToBaseline(fresh, baseline, 25);
    expect(d.shifted).toBe(0);
    expect(d.compared).toBe(2);
  });

  it('flags the 2026-08-25 shape — host-side rows well above the published baseline', () => {
    // The real numbers: web read 17.6 against a committed 11.3 while CPU load looked innocent.
    const fresh = new Map([
      ['render.flush 1000', 17.6],
      ['render.flush 5000', 95.0],
    ]);
    const d = compareToBaseline(fresh, baseline, 25);
    expect(d.shifted).toBe(2);
    expect(d.worstName).toBe('render.flush 5000');
    expect(Math.round(d.worstPct)).toBe(69);
  });

  it('ignores rows too fast to have resolution — 0.003 vs 0.004 ms is not a 25% regression', () => {
    // These are the rows that refused the fold on quantization alone; they carry no signal.
    const fresh = new Map([['render.sort 500', 0.003]]);
    const d = compareToBaseline(fresh, baseline, 25);
    expect(d.compared).toBe(0);
    expect(d.shifted).toBe(0);
  });

  it('ignores rows the baseline does not know about', () => {
    const fresh = new Map([['render.flush 9999 (new scenario)', 4.2]]);
    expect(compareToBaseline(fresh, baseline, 25).compared).toBe(0);
  });

  it('flags a large improvement too — direction is not the point, disagreement is', () => {
    const fresh = new Map([['render.flush 1000', 5.0]]);
    expect(compareToBaseline(fresh, baseline, 25).shifted).toBe(1);
  });
});

describe('androidGapRefusal', () => {
  // PERF-17: five back-to-back Pixel 7 captures drifted ~18% with thermalStatus 0 throughout; a
  // 100 s gap from a cool phone produced a clean window. The gap is enforced, not remembered.
  const nowMs = Date.parse('2026-11-12T12:00:00.000Z');
  const historyPath = '/synthetic/web-android-history.ndjson';
  const agedBy = (seconds: number): string => new Date(nowMs - seconds * 1000).toISOString();

  function historyOf(...stamps: string[]): (path: string) => string[] {
    return (path) => {
      expect(path).toBe(historyPath);
      return stamps.map((s) => rec(s, 'render.flush 1000'));
    };
  }

  it('pins the gap at 100 s', () => {
    expect(ANDROID_MIN_GAP_S).toBe(100);
  });

  it('refuses a capture 30 s after the newest record and names the seconds remaining', () => {
    const refusal = androidGapRefusal('android', {
      historyPath,
      now: () => nowMs,
      readLines: historyOf(agedBy(900), agedBy(30)),
    });
    expect(refusal).not.toBeNull();
    expect(refusal).toContain('wait 70 s');
    expect(refusal).toContain('100 s');
  });

  it('accepts a capture 120 s after the newest record', () => {
    expect(
      androidGapRefusal('android', {
        historyPath,
        now: () => nowMs,
        readLines: historyOf(agedBy(900), agedBy(120)),
      }),
    ).toBeNull();
  });

  it('judges the newest capturedAt, not the last line', () => {
    const refusal = androidGapRefusal('android', {
      historyPath,
      now: () => nowMs,
      readLines: historyOf(agedBy(30), agedBy(900)),
    });
    expect(refusal).toContain('wait 70 s');
  });

  it('accepts an empty history — the first capture has nothing to wait for', () => {
    expect(
      androidGapRefusal('android', { historyPath, now: () => nowMs, readLines: historyOf() }),
    ).toBeNull();
  });

  it('accepts a missing history file', () => {
    expect(
      androidGapRefusal('android', {
        historyPath: `${import.meta.dir}/no-such-dir/web-android-history.ndjson`,
        now: () => nowMs,
      }),
    ).toBeNull();
  });

  it('never checks a non-android lane', () => {
    const unread = (): string[] => {
      throw new Error('a non-android lane read the android history');
    };
    for (const mode of ['cpu-raster', 'gpu'] as const) {
      expect(
        androidGapRefusal(mode, { historyPath, now: () => nowMs, readLines: unread }),
      ).toBeNull();
    }
  });
});

describe('foldRefusalWarnings', () => {
  /** The capture machine: 8 P-cores (16 threads) + 16 E-cores = 24 cores / 32 logical. */
  const pinned = { mask: '0xffff', selected: 16, physical: 24, logical: 32 };
  const unpinned = { mask: '0xffffffff', selected: 32, physical: 24, logical: 32 };
  const highPerformance = {
    guid: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c',
    label: 'High performance',
  };
  const powerSaver = { guid: 'a1841308-3541-4fab-bc81-f71556f20b4a', label: 'Power saver' };
  const clean = { gitDirty: false, scheme: highPerformance, affinity: pinned };

  it('says nothing about a clean, pinned, High performance capture', () => {
    for (const mode of ['cpu-raster', 'gpu', 'android'] as const) {
      expect(foldRefusalWarnings(mode, clean)).toEqual([]);
    }
  });

  it('gives an unpinned capture on a hybrid CPU the command that pins its own lane', () => {
    const cpu = foldRefusalWarnings('cpu-raster', { ...clean, affinity: unpinned });
    expect(cpu).toHaveLength(1);
    expect(cpu[0]).toContain('24 cores / 32 logical, mask 0xffffffff');
    expect(cpu[0]).toEndWith('cmd /c "start /affinity ffff /b /wait bun run bench:web"');

    const gpu = foldRefusalWarnings('gpu', { ...clean, affinity: unpinned });
    expect(gpu[0]).toEndWith('cmd /c "start /affinity ffff /b /wait bun run bench:web:gpu"');
  });

  it('warns of Power saver with the command that leaves it', () => {
    const warnings = foldRefusalWarnings('gpu', { ...clean, scheme: powerSaver });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"Power saver" plan');
    expect(warnings[0]).toContain('powercfg /setactive 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c');
  });

  it('warns of a dirty tree on every lane, and names the paths that count', () => {
    for (const mode of ['cpu-raster', 'gpu', 'android'] as const) {
      const warnings = foldRefusalWarnings(mode, { ...clean, gitDirty: true });
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('uncommitted edits');
      expect(warnings[0]).toContain('apps/bench-web/scripts');
    }
  });

  it('does not judge the host on the android lane, where the fold does not either', () => {
    expect(
      foldRefusalWarnings('android', { gitDirty: false, scheme: powerSaver, affinity: unpinned }),
    ).toEqual([]);
  });

  it('says nothing about what could not be read', () => {
    expect(
      foldRefusalWarnings('cpu-raster', { gitDirty: undefined, scheme: null, affinity: null }),
    ).toEqual([]);
  });

  it('names every condition at once', () => {
    expect(
      foldRefusalWarnings('cpu-raster', { gitDirty: true, scheme: powerSaver, affinity: unpinned }),
    ).toHaveLength(3);
  });
});
