import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGE = join(import.meta.dir, '..', '..');

// The end-to-end run serves its pages under these. Read, not imported: the file is plain
// JavaScript for `node`, which the type check of the tests does not take.
const policies = readFileSync(join(PACKAGE, 'e2e', 'csp.mjs'), 'utf8');

const policy = (name: string): string => {
  const found = new RegExp(`export const ${name} =\\s*"([^"]+)";`).exec(policies);
  if (found === null) throw new Error(`e2e/csp.mjs exports no ${name}`);
  return found[1]!;
};

const readme = readFileSync(join(PACKAGE, 'README.md'), 'utf8');

test.each(['DOM_POLICY', 'FX_POLICY'])(
  'the README documents %s as the end-to-end run serves it',
  (name) => {
    expect(readme).toContain(`\nContent-Security-Policy: ${policy(name)}\n`);
  },
);

test('the policy of ./dom allows nothing but the page own origin', () => {
  expect(policy('DOM_POLICY')).toBe("default-src 'self'");
});

test('the policy of ./fx allows no inline script and no inline style with content', () => {
  const fx = policy('FX_POLICY');
  expect(fx).not.toContain("'unsafe-inline'");
  expect(fx).not.toContain("'unsafe-eval'");
  // The hash of an empty style element, which is all the style source allows beside the origin.
  const empty = new Bun.CryptoHasher('sha256').update('').digest('base64');
  expect(fx).toContain(`style-src 'self' 'sha256-${empty}';`);
});
