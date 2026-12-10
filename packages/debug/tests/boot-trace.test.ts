import { describe, expect, spyOn, test } from 'bun:test';
import type { BootEntry } from '../src/boot-trace.js';
import { createBootTrace } from '../src/boot-trace.js';

// A frozen copy of the line format a consumer's boot-trace parser reads. It was copied from
// the Pan Tvardowski app's scripts/parse-boot-trace.ts while that app lived in this repo; the
// app now has its own repo, so nothing keeps this copy in step with it. The debug package
// exports no parser of its own, so these two regexes are what pins the dump() line format here.
const BOOT_TRACE_RE = /^\[(?<label>[^\]]+)\]\s+total=(?<total>[\d.]+)ms(?:\s+(?<rest>.+))?$/;
const STEP_RE = /([a-z][a-z0-9-]*)->([a-z][a-z0-9-]*)=([\d.]+)ms/gi;

function parseBootTraceLine(
  line: string,
): { label: string; totalMs: number; deltas: Record<string, number> } | null {
  const match = BOOT_TRACE_RE.exec(line.trim());
  if (!match?.groups) return null;
  const label = match.groups.label ?? '';
  const totalMs = Number.parseFloat(match.groups.total ?? '');
  if (!Number.isFinite(totalMs)) return null;
  const deltas: Record<string, number> = {};
  const rest = match.groups.rest ?? '';
  for (const m of rest.matchAll(STEP_RE)) {
    const from = m[1];
    const to = m[2];
    const ms = Number.parseFloat(m[3] ?? '');
    if (!from || !to || !Number.isFinite(ms)) continue;
    deltas[`${from}->${to}`] = ms;
  }
  return { label, totalMs, deltas };
}

describe('createBootTrace', () => {
  test('dump returns null before any marks', () => {
    const trace = createBootTrace();
    expect(trace.dump()).toBeNull();
  });

  test('single mark produces total=0.0ms with no step segments', () => {
    const trace = createBootTrace();
    trace.mark('app');
    const out = trace.dump();
    expect(out).not.toBeNull();
    expect(out).toMatch(/^\[boot-trace\] total=0\.0ms$/);
  });

  test('default label is boot-trace', () => {
    const trace = createBootTrace();
    trace.mark('a');
    trace.mark('b');
    const out = trace.dump();
    expect(out).toMatch(/^\[boot-trace\]/);
  });

  test('custom label is used in output', () => {
    const trace = createBootTrace('cold-start');
    trace.mark('a');
    trace.mark('b');
    const out = trace.dump();
    expect(out).toMatch(/^\[cold-start\]/);
  });

  test('dump line parses with BOOT_TRACE_RE + STEP_RE to the exact label, total and deltas', () => {
    let clock = 100;
    const nowSpy = spyOn(performance, 'now').mockImplementation(() => clock);
    try {
      const trace = createBootTrace();
      trace.mark('app');
      clock = 112.5;
      trace.mark('js');
      clock = 130;
      trace.mark('tti');
      const out = trace.dump();
      expect(out).toBe('[boot-trace] total=30.0ms app->js=12.5ms js->tti=17.5ms');

      expect(parseBootTraceLine(out as string)).toEqual({
        label: 'boot-trace',
        totalMs: 30,
        deltas: { 'app->js': 12.5, 'js->tti': 17.5 },
      });
    } finally {
      nowSpy.mockRestore();
    }
  });

  test('reset clears state so dump returns null and new marks restart cleanly', () => {
    const trace = createBootTrace();
    trace.mark('a');
    trace.mark('b');
    trace.reset();
    expect(trace.dump()).toBeNull();

    trace.mark('x');
    trace.mark('y');
    const out = trace.dump();
    expect(out).not.toBeNull();
    expect(out).toMatch(/x->y=/);
  });

  test('getEntries returns a snapshot copy with correct names and ascending t', () => {
    const trace = createBootTrace();
    trace.mark('start');
    trace.mark('mid');
    trace.mark('end');
    const entries = trace.getEntries();
    expect(entries.length).toBe(3);
    expect(entries[0]?.name).toBe('start');
    expect(entries[1]?.name).toBe('mid');
    expect(entries[2]?.name).toBe('end');
    expect(entries[0]?.t).toBe(0);
    expect(entries[1]?.t ?? 0).toBeGreaterThanOrEqual(0);
    expect(entries[2]?.t ?? 0).toBeGreaterThanOrEqual(entries[1]?.t ?? 0);

    // Mutation of the returned array must not affect internal state
    (entries as BootEntry[]).length = 0;
    expect(trace.getEntries().length).toBe(3);
  });

  test('marks read performance.now at call time and report offsets from the first mark', () => {
    let clock = 100;
    const nowSpy = spyOn(performance, 'now').mockImplementation(() => clock);
    try {
      const trace = createBootTrace();
      trace.mark('a');
      clock = 112.5;
      trace.mark('b');
      clock = 130;
      trace.mark('c');
      expect(trace.getEntries().map((e) => e.t)).toEqual([0, 12.5, 30]);
      const out = trace.dump();
      expect(out).toContain('a->b=12.5ms');
      expect(out).toContain('total=30.0ms');
    } finally {
      nowSpy.mockRestore();
    }
  });
});
