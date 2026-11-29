import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  findPrivateChangesetEntries,
  readPendingChangesets,
  readPrivatePackageNames,
} from '../check-changeset.mjs';

// A throwaway repo root: one public package, one private package, one private app.
let root: string;

const writePackage = (dir: string, json: Record<string, unknown>): void => {
  mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, dir, 'package.json'), JSON.stringify(json));
};

const writeChangeset = (file: string, frontmatter: string): void => {
  writeFileSync(join(root, '.changeset', file), `---\n${frontmatter}\n---\n\nSome change.\n`);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'check-changeset-'));
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ workspaces: ['packages/*', 'benchmarks', 'apps/*'] }),
  );
  writePackage('packages/math', { name: '@flare-engine/math', version: '0.4.19' });
  writePackage('packages/ui-fx', { name: '@flare-engine/ui-fx', version: '0.4.19', private: true });
  writePackage('benchmarks', { name: '@flare-engine/benchmarks', private: true });
  writePackage('apps/bench-web', { name: '@flare-engine-apps/bench-web', private: true });
  mkdirSync(join(root, '.changeset'));
  writeFileSync(join(root, '.changeset', 'README.md'), "'@flare-engine/ui-fx': patch\n");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('readPrivatePackageNames', () => {
  it('lists private packages across every workspace, and no public one', () => {
    expect(readPrivatePackageNames(root)).toEqual(
      new Set(['@flare-engine/ui-fx', '@flare-engine/benchmarks', '@flare-engine-apps/bench-web']),
    );
  });
});

describe('readPendingChangesets', () => {
  it('reads quoted and unquoted names from the frontmatter only, skipping README.md', () => {
    writeChangeset('a.md', `'@flare-engine/math': patch\n"@flare-engine/ui-fx": patch`);
    writeChangeset('b.md', '@flare-engine/math: patch');
    expect(readPendingChangesets(root)).toEqual([
      { file: 'a.md', packages: ['@flare-engine/math', '@flare-engine/ui-fx'] },
      { file: 'b.md', packages: ['@flare-engine/math'] },
    ]);
  });

  it('an empty changeset names nothing', () => {
    writeFileSync(join(root, '.changeset', 'empty.md'), '---\n---\n');
    expect(readPendingChangesets(root)).toEqual([{ file: 'empty.md', packages: [] }]);
  });
});

describe('findPrivateChangesetEntries — a private package needs no changeset', () => {
  it('refuses a changeset naming a private package, naming the file and the package', () => {
    writeChangeset('quiet-pool.md', "'@flare-engine/ui-fx': patch");
    expect(findPrivateChangesetEntries(root)).toEqual([
      { file: 'quiet-pool.md', name: '@flare-engine/ui-fx' },
    ]);
  });

  it('passes a changeset naming only a public package', () => {
    writeChangeset('fast-lerp.md', "'@flare-engine/math': patch");
    expect(findPrivateChangesetEntries(root)).toEqual([]);
  });

  it('refuses the private entry of a mixed changeset', () => {
    writeChangeset('mixed.md', `'@flare-engine/math': patch\n'@flare-engine/ui-fx': patch`);
    expect(findPrivateChangesetEntries(root)).toEqual([
      { file: 'mixed.md', name: '@flare-engine/ui-fx' },
    ]);
  });

  it('passes once the package drops "private": true', () => {
    writePackage('packages/ui-fx', { name: '@flare-engine/ui-fx', version: '0.4.19' });
    writeChangeset('go-public.md', "'@flare-engine/ui-fx': patch");
    expect(findPrivateChangesetEntries(root)).toEqual([]);
  });

  it('passes with no pending changeset and with no .changeset directory', () => {
    expect(findPrivateChangesetEntries(root)).toEqual([]);
    rmSync(join(root, '.changeset'), { recursive: true });
    expect(findPrivateChangesetEntries(root)).toEqual([]);
  });
});
