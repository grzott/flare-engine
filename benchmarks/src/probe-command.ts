/**
 * The commands a capture starts its child probes with.
 *
 * Each begins with `process.execPath`, never the bare name `bun`. A report is stamped with the
 * parent's `Bun.version`, and a child found by name is whichever Bun comes first on PATH: started
 * by absolute path with another Bun on PATH, a capture published heap rows measured by a runtime
 * other than the one it named. With no `bun` on PATH at all the spawn failed after the timed suites
 * had run and before the run was recorded.
 */
import { resolve } from 'node:path';
import { srcDir } from './results.js';

/**
 * The heap probe's two warm-up limits. Its warm-up ends at whichever is reached first, so raising
 * one alone can leave a row exactly as unconverged as before.
 */
const WARMUP_FLAGS = ['--warmup-ms', '--max-warmup-blocks'] as const;

/**
 * The warm-up limits given to a capture, to hand on to each heap probe. Throws on a value the probe
 * would silently replace with its default, since a capture that ignores the limit it was given
 * repeats the unconverged row it was re-run to fix.
 */
export function heapProbeWarmupFlags(argv: readonly string[]): string[] {
  const flags: string[] = [];
  for (const flag of WARMUP_FLAGS) {
    const at = argv.indexOf(flag);
    if (at === -1) continue;
    const value = argv[at + 1];
    if (value === undefined || !/^[1-9]\d*$/.test(value)) {
      throw new Error(
        `${flag} needs a positive whole number, got ${value === undefined ? 'nothing' : `"${value}"`}`,
      );
    }
    flags.push(flag, value);
  }
  return flags;
}

export function heapProbeCommand(entities: number, warmupFlags: readonly string[] = []): string[] {
  return [
    process.execPath,
    'run',
    resolve(srcDir(), 'heap-probe.ts'),
    '--entities',
    String(entities),
    ...warmupFlags,
  ];
}

export function orderProbeCommand(mode: 'alone' | 'after-render'): string[] {
  return [process.execPath, 'run', resolve(srcDir(), 'order-probe.ts'), '--mode', mode];
}
