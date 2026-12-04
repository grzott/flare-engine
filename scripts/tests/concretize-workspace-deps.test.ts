import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { concretizeManifestText, concretizeWorkspaceDeps } from '../concretize-workspace-deps';

const VERSIONS = new Map([
  ['@flare-engine/math', '0.5.0'],
  ['@flare-engine/ui', '0.5.0'],
  ['@flare-engine/ui-fx', '1.2.3'],
]);

describe('concretizeManifestText', () => {
  it('rewrites workspace:* to a caret range on the package version', () => {
    const source = '{ "dependencies": { "@flare-engine/math": "workspace:*" } }';
    expect(concretizeManifestText(source, VERSIONS)).toEqual({
      text: '{ "dependencies": { "@flare-engine/math": "^0.5.0" } }',
      changedDeps: 1,
    });
  });

  it('rewrites workspace:^, workspace:~ and a pinned workspace range to the same caret', () => {
    for (const range of ['workspace:^', 'workspace:~', 'workspace:^0.4.0']) {
      const source = `{"dependencies":{"@flare-engine/math":"${range}"}}`;
      expect(concretizeManifestText(source, VERSIONS).text).toBe(
        '{"dependencies":{"@flare-engine/math":"^0.5.0"}}',
      );
    }
  });

  it('rewrites every dependency field and keeps the surrounding text byte for byte', () => {
    const source = [
      '{',
      '    "name": "@flare-engine/core",',
      '    "dependencies": { "@flare-engine/math": "workspace:*" },',
      '    "peerDependencies": { "@flare-engine/ui":   "workspace:^" },',
      '    "optionalDependencies": { "@flare-engine/ui-fx" : "workspace:~" },',
      '    "devDependencies": { "@flare-engine/math": "workspace:*" }',
      '}',
      '',
    ].join('\n');
    expect(concretizeManifestText(source, VERSIONS)).toEqual({
      text: [
        '{',
        '    "name": "@flare-engine/core",',
        '    "dependencies": { "@flare-engine/math": "^0.5.0" },',
        '    "peerDependencies": { "@flare-engine/ui":   "^0.5.0" },',
        '    "optionalDependencies": { "@flare-engine/ui-fx" : "^1.2.3" },',
        '    "devDependencies": { "@flare-engine/math": "^0.5.0" }',
        '}',
        '',
      ].join('\n'),
      changedDeps: 4,
    });
  });

  it('gives a package whose name prefixes another its own version', () => {
    const source =
      '{"dependencies":{"@flare-engine/ui-fx":"workspace:*","@flare-engine/ui":"workspace:*"}}';
    expect(concretizeManifestText(source, VERSIONS).text).toBe(
      '{"dependencies":{"@flare-engine/ui-fx":"^1.2.3","@flare-engine/ui":"^0.5.0"}}',
    );
  });

  it('leaves non-workspace ranges alone', () => {
    const source =
      '{"dependencies":{"@flare-engine/math":"^0.4.19","react":"workspace-ish","lodash":"~4.17.0"}}';
    expect(concretizeManifestText(source, VERSIONS)).toEqual({ text: source, changedDeps: 0 });
  });

  it('leaves a workspace: range on a package it has no version for', () => {
    const source =
      '{"dependencies":{"@flare-engine-apps/bench-web":"workspace:*","@flare-engine/unknown":"workspace:*"}}';
    expect(concretizeManifestText(source, VERSIONS)).toEqual({ text: source, changedDeps: 0 });
  });
});

describe('concretizeWorkspaceDeps', () => {
  let packagesDir: string;

  const manifestPath = (dir: string): string => join(packagesDir, dir, 'package.json');

  const writeManifest = (dir: string, text: string): void => {
    mkdirSync(join(packagesDir, dir), { recursive: true });
    writeFileSync(manifestPath(dir), text);
  };

  beforeEach(() => {
    packagesDir = mkdtempSync(join(tmpdir(), 'concretize-workspace-deps-'));
  });

  afterEach(() => {
    rmSync(packagesDir, { recursive: true, force: true });
  });

  it('rewrites internal ranges to each package own version and reports the counts', () => {
    writeManifest('math', '{\n  "name": "@flare-engine/math",\n  "version": "0.5.0"\n}\n');
    writeManifest(
      'core',
      [
        '{',
        '  "name": "@flare-engine/core",',
        '  "version": "0.5.0",',
        '  "dependencies": {',
        '    "@flare-engine/math": "workspace:*",',
        '    "lodash": "^4.17.21"',
        '  }',
        '}',
        '',
      ].join('\n'),
    );
    writeManifest(
      'ui-fx',
      [
        '{',
        '  "name": "@flare-engine/ui-fx",',
        '  "version": "0.5.0",',
        '  "private": true,',
        '  "dependencies": { "@flare-engine/core": "workspace:^" },',
        '  "peerDependencies": { "@flare-engine/math": "workspace:~" }',
        '}',
        '',
      ].join('\n'),
    );
    mkdirSync(join(packagesDir, 'no-manifest'));

    expect(concretizeWorkspaceDeps(packagesDir)).toEqual({ changedDeps: 3, changedFiles: 2 });

    expect(readFileSync(manifestPath('math'), 'utf8')).toBe(
      '{\n  "name": "@flare-engine/math",\n  "version": "0.5.0"\n}\n',
    );
    expect(readFileSync(manifestPath('core'), 'utf8')).toBe(
      [
        '{',
        '  "name": "@flare-engine/core",',
        '  "version": "0.5.0",',
        '  "dependencies": {',
        '    "@flare-engine/math": "^0.5.0",',
        '    "lodash": "^4.17.21"',
        '  }',
        '}',
        '',
      ].join('\n'),
    );
    expect(readFileSync(manifestPath('ui-fx'), 'utf8')).toBe(
      [
        '{',
        '  "name": "@flare-engine/ui-fx",',
        '  "version": "0.5.0",',
        '  "private": true,',
        '  "dependencies": { "@flare-engine/core": "^0.5.0" },',
        '  "peerDependencies": { "@flare-engine/math": "^0.5.0" }',
        '}',
        '',
      ].join('\n'),
    );
  });

  it('is a no-op on an already concrete tree', () => {
    const core =
      '{"name":"@flare-engine/core","version":"0.5.0","dependencies":{"@flare-engine/math":"^0.5.0"}}';
    writeManifest('math', '{"name":"@flare-engine/math","version":"0.5.0"}');
    writeManifest('core', core);

    expect(concretizeWorkspaceDeps(packagesDir)).toEqual({ changedDeps: 0, changedFiles: 0 });
    expect(readFileSync(manifestPath('core'), 'utf8')).toBe(core);
  });

  it('leaves a range on a package outside the scope or without a version', () => {
    const core = [
      '{"name":"@flare-engine/core","version":"0.5.0","dependencies":{',
      '"@flare-engine/unversioned":"workspace:*","other-tool":"workspace:*"}}',
    ].join('');
    writeManifest('unversioned', '{"name":"@flare-engine/unversioned"}');
    writeManifest('other-tool', '{"name":"other-tool","version":"9.9.9"}');
    writeManifest('core', core);

    expect(concretizeWorkspaceDeps(packagesDir)).toEqual({ changedDeps: 0, changedFiles: 0 });
    expect(readFileSync(manifestPath('core'), 'utf8')).toBe(core);
  });
});
