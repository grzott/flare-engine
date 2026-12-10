import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(import.meta.dir, '..', '..', 'src');

const sourceFiles = (dir: string): string[] => {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(entry.name)) found.push(full);
  }
  return found;
};

// A scan of the text of every source file, so a comment that names it counts too.
test('nothing in src mentions TouchableWithoutFeedback', () => {
  const files = sourceFiles(SRC);
  expect(files.length).toBeGreaterThan(0);
  const offenders = files
    .filter((file) => readFileSync(file, 'utf8').includes('TouchableWithoutFeedback'))
    .map((file) => relative(SRC, file));
  expect(offenders).toEqual([]);
});
