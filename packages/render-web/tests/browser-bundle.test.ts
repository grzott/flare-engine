import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dir, '..', 'src');

describe('a browser bundle of render-web', () => {
  // webpack stops a browser build on any `node:` import it can reach, a dynamic one included.
  it('reaches no node: module', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) =>
      /\.tsx?$/.test(f),
    );
    expect(files).toContain('loader.ts');
    const offenders = files.filter((f) => /["']node:/.test(readFileSync(join(SRC, f), 'utf8')));
    expect(offenders).toEqual([]);
  });
});
