import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { heapProbeCommand, heapProbeWarmupFlags, orderProbeCommand } from '../src/probe-command.js';
import { srcDir } from '../src/results.js';

describe('probe child commands', () => {
  it('run under the runtime that is capturing, not whichever bun is first on PATH', () => {
    // The report is stamped with the parent's `Bun.version`, so a child found by name on PATH can
    // be a different Bun than the one the heap rows are published under.
    expect(heapProbeCommand(1000)[0]).toBe(process.execPath);
    expect(orderProbeCommand('alone')[0]).toBe(process.execPath);
  });

  it('name the probe file and its scenario', () => {
    expect(heapProbeCommand(2000).slice(1)).toEqual([
      'run',
      resolve(srcDir(), 'heap-probe.ts'),
      '--entities',
      '2000',
    ]);
    expect(orderProbeCommand('after-render').slice(1)).toEqual([
      'run',
      resolve(srcDir(), 'order-probe.ts'),
      '--mode',
      'after-render',
    ]);
  });
});

describe('heapProbeWarmupFlags', () => {
  it('hands the capture both warm-up limits on to the heap probe', () => {
    // The warm-up stops at whichever limit comes first, so the budget alone can change nothing.
    const flags = heapProbeWarmupFlags([
      '--write-baseline',
      '--warmup-ms',
      '180000',
      '--max-warmup-blocks',
      '72',
    ]);
    expect(flags).toEqual(['--warmup-ms', '180000', '--max-warmup-blocks', '72']);
    expect(heapProbeCommand(500, flags).slice(-6)).toEqual(['--entities', '500', ...flags]);
  });

  it('hands on only the limit that was given', () => {
    expect(heapProbeWarmupFlags(['--max-warmup-blocks', '48'])).toEqual([
      '--max-warmup-blocks',
      '48',
    ]);
    expect(heapProbeWarmupFlags(['--no-record'])).toEqual([]);
  });

  it.each([
    ['no value', ['--warmup-ms']],
    ['another flag as its value', ['--warmup-ms', '--no-record']],
    ['zero', ['--max-warmup-blocks', '0']],
    ['a fraction', ['--warmup-ms', '1.5']],
    ['a unit', ['--warmup-ms', '90s']],
  ])('refuses a limit given %s, which the probe would read as its default', (_label, argv) => {
    expect(() => heapProbeWarmupFlags(argv)).toThrow(/needs a positive whole number/);
  });
});
