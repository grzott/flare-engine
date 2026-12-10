import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { sourceFiles } from '../support/source-scan';

const SRC = join(import.meta.dir, '..', '..', 'src');

// A scan of the text of every source file, so a comment that names it counts too.
test('nothing in src mentions TouchableWithoutFeedback', () => {
  const files = sourceFiles(SRC);
  expect(files.length).toBeGreaterThan(0);
  const offenders = files
    .filter((file) => readFileSync(file, 'utf8').includes('TouchableWithoutFeedback'))
    .map((file) => relative(SRC, file));
  expect(offenders).toEqual([]);
});
