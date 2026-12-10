import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { TEMPLATE_IDS } from './support/template-ids';

describe('pack tarball', () => {
  test('every template gitignore is packed as gitignore (not .gitignore)', () => {
    const cwd = join(__dirname, '..');
    // The Bun running this test, not whichever `bun` is first on PATH.
    const output = execFileSync(process.execPath, ['pm', 'pack', '--dry-run'], {
      cwd,
      encoding: 'utf8',
    });
    expect(TEMPLATE_IDS.length).toBeGreaterThan(0);
    for (const template of TEMPLATE_IDS) {
      expect(output).toContain(`templates/${template}/gitignore`);
      expect(output).not.toContain(`templates/${template}/.gitignore`);
    }
  });
});
