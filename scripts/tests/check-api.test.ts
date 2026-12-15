import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  diffReports,
  extractReport,
  judgeApi,
  parseReport,
  reportNameFor,
  reportsOf,
  resolveApiBase,
} from '../check-api.mjs';
import { judgePending, listChangesetFiles, readPending } from '../check-bump-level.mjs';

const report = (body: string) => `## API Report File for "x"\n\n\`\`\`ts\n\n${body}\n\`\`\`\n`;

describe('report names', () => {
  it('names the index entry after the package folder and other entries with a suffix', () => {
    expect(reportNameFor('math', './dist/index.d.mts')).toBe('math');
    expect(reportNameFor('engine', './dist/headless.d.mts')).toBe('engine.headless');
  });

  it('lists one report per exports entry', () => {
    const manifest = {
      exports: {
        '.': { import: { types: './dist/index.d.mts' }, require: { types: './dist/index.d.ts' } },
        './headless': { import: { types: './dist/headless.d.mts' } },
        './package.json': './package.json',
      },
    };
    expect(reportsOf('engine', manifest)).toEqual([
      { name: 'engine.headless', entry: './dist/headless.d.mts' },
      { name: 'engine', entry: './dist/index.d.mts' },
    ]);
  });
});

describe('parseReport', () => {
  it('keys declarations, members and export specifiers, and ignores comments', () => {
    const surface = parseReport(
      report(
        [
          "import { Vec2 } from '@flare-engine/math';",
          '// @public',
          'export interface Shape<T = number> extends Base {',
          '    // (undocumented)',
          '    side: T;',
          '    (scale: number): Shape;',
          '}',
          'export class Grid {',
          '    static of(n: number): Grid;',
          '    cells: number;',
          '}',
          'export enum Mode { Fast = 0, Slow = 1 }',
          'export function area(s: Shape): number;',
          'export function area(s: Shape, scale: number): number;',
          'export const UNIT: Shape;',
          'export type Id = string;',
          'export { Vec2 }',
          'export * from "@flare-engine/core";',
        ].join('\n'),
      ),
    );
    expect([...surface.keys()].sort()).toEqual([
      'Grid.cells',
      'Grid.static of',
      'Mode.Fast',
      'Mode.Slow',
      'Shape.(scale: number): Shape;',
      'Shape.side',
      'class Grid',
      'const UNIT',
      'enum Mode',
      'export * from "@flare-engine/core"',
      'export Vec2',
      'function area',
      'interface Shape',
      'type Id',
    ]);
    expect(surface.get('interface Shape')).toEqual(
      new Set(['export interface Shape<T = number> extends Base {']),
    );
    expect(surface.get('function area')?.size).toBe(2);
    expect(surface.get('Shape.side')).toEqual(new Set(['side: T;']));
  });

  it('returns an empty surface for text with no report block', () => {
    expect(parseReport('not a report').size).toBe(0);
  });
});

describe('diffReports', () => {
  const base = report(
    'export interface Shape {\n    side: number;\n    label: string;\n}\n' +
      'export function area(s: Shape): number;',
  );

  it('reports a removed interface member', () => {
    const head = report(
      'export interface Shape {\n    side: number;\n}\nexport function area(s: Shape): number;',
    );
    expect(diffReports(base, head)).toEqual({ removed: ['Shape.label'], changed: [], added: [] });
  });

  it('reports a changed signature, and a new overload beside the old one as no change', () => {
    const changed = report(
      'export interface Shape {\n    side: number;\n    label: string;\n}\n' +
        'export function area(s: Shape, scale: number): number;',
    );
    expect(diffReports(base, changed).changed).toEqual(['function area']);
    const overloaded = report(
      'export interface Shape {\n    side: number;\n    label: string;\n}\n' +
        'export function area(s: Shape): number;\n' +
        'export function area(s: Shape, scale: number): number;',
    );
    expect(diffReports(base, overloaded)).toEqual({ removed: [], changed: [], added: [] });
  });

  it('reports additions only, whatever the comments and whitespace do', () => {
    const head = report(
      '// @public\nexport interface Shape {\n    // (undocumented)\n    side:   number;\n' +
        '    label: string;\n    area?: number;\n}\n' +
        'export function area(s: Shape): number;\nexport type Id = string;',
    );
    expect(diffReports(base, head)).toEqual({
      removed: [],
      changed: [],
      added: ['Shape.area', 'type Id'],
    });
  });

  it('treats a report with no base as additions and a report with no head as removals', () => {
    expect(diffReports(undefined, base).added).toEqual([
      'Shape.label',
      'Shape.side',
      'function area',
      'interface Shape',
    ]);
    expect(diffReports(base, undefined).removed).toHaveLength(4);
  });

  describe('a re-export of an imported name', () => {
    const reExports = (imports: string[]) =>
      report([...imports, 'export { step }', 'export { DynamicsWorld }'].join('\n'));
    const stepImport = "import { step } from '@flare-engine/dynamics';";
    const worldImport = "import { World as DynamicsWorld } from '@flare-engine/dynamics';";
    const reExportBase = reExports([stepImport, worldImport]);

    it('reports a name that now comes from another package as changed', () => {
      const head = reExports(["import { step } from '@flare-engine/math';", worldImport]);
      expect(diffReports(reExportBase, head)).toEqual({
        removed: [],
        changed: ['export step'],
        added: [],
      });
    });

    it('reports a name that now aliases another source symbol as changed', () => {
      const head = reExports([
        stepImport,
        "import { Body as DynamicsWorld } from '@flare-engine/dynamics';",
      ]);
      expect(diffReports(reExportBase, head)).toEqual({
        removed: [],
        changed: ['export DynamicsWorld'],
        added: [],
      });
    });

    it('reports no change for reordered, merged, requoted or added imports', () => {
      const none = { removed: [], changed: [], added: [] };
      expect(diffReports(reExportBase, reExports([worldImport, stepImport]))).toEqual(none);
      const merged = 'import { World as DynamicsWorld, step } from "@flare-engine/dynamics";';
      expect(diffReports(reExportBase, reExports([merged]))).toEqual(none);
      const extra = "import { Vec2 } from '@flare-engine/math';";
      expect(diffReports(reExportBase, reExports([extra, stepImport, worldImport]))).toEqual(none);
    });

    it('tells a default and a namespace import from a named one', () => {
      const named = report("import { React } from 'react';\nexport { React }");
      const byDefault = report("import React from 'react';\nexport { React }");
      const namespace = report("import * as React from 'react';\nexport { React }");
      expect(diffReports(named, byDefault).changed).toEqual(['export React']);
      expect(diffReports(byDefault, namespace).changed).toEqual(['export React']);
      const spelled = report("import { default as React } from 'react';\nexport { React }");
      expect(diffReports(byDefault, spelled).changed).toEqual([]);
    });

    it('follows the local name of a renamed export, and leaves a local declaration alone', () => {
      const renamed = (module: string) =>
        report(
          `import { Body as Body_2 } from '${module}';\nexport { Body_2 as Body }\n` +
            'declare const local: number;\nexport { local }',
        );
      expect(diffReports(renamed('a'), renamed('b')).changed).toEqual(['export Body']);
      expect(diffReports(renamed('a'), renamed('a')).changed).toEqual([]);
    });
  });
});

describe('resolveApiBase', () => {
  const gitWith =
    (answers: Record<string, string>) =>
    (...args: string[]) =>
      answers[args.join(' ')] ?? '';

  it('uses the requested ref when it names a commit', () => {
    const git = gitWith({ 'rev-parse --verify --quiet HEAD^1^{commit}': 'abc123' });
    expect(resolveApiBase('HEAD^1', git)).toBe('abc123');
  });

  it('falls back to the merge-base with origin/main, also for an all-zero push base', () => {
    const git = gitWith({ 'merge-base HEAD origin/main': 'def456' });
    expect(resolveApiBase(undefined, git)).toBe('def456');
    expect(resolveApiBase('0000000000000000000000000000000000000000', git)).toBe('def456');
    expect(resolveApiBase('no-such-ref', git)).toBe('def456');
  });

  it('returns null when nothing resolves', () => {
    expect(resolveApiBase(undefined, gitWith({}))).toBeNull();
  });
});

// The three cases #744 asks for, through the real extractor on a throwaway package.
describe('check:api on a built package', () => {
  const V1 = [
    'export interface Shape {',
    '  side: number;',
    '  label: string;',
    '}',
    'export declare function area(s: Shape): number;',
    '',
  ].join('\n');
  const MEMBER_REMOVED = V1.replace('  label: string;\n', '');
  const EXPORT_ADDED = `${V1}export declare function perimeter(s: Shape): number;\n`;

  const ADR = 'adr-0042-drop-shape-label.md';
  const PATCH = "---\n'@flare-engine/fixture': patch\n---\n\nfix\n";
  const MINOR = "---\n'@flare-engine/fixture': minor\n---\n\nDrop Shape.label (ADR-0042).\n";

  let root: string;
  let pkg: string;
  let reports: string;
  let temp: string;
  let design: string;
  let baseReport: string;

  const reportPath = () => join(reports, 'fixture.api.md');
  const build = (dts: string) => writeFileSync(join(pkg, 'dist', 'index.d.mts'), dts);
  const extract = (local: boolean) =>
    extractReport({
      projectFolder: pkg,
      entry: './dist/index.d.mts',
      reportName: 'fixture',
      reportFolder: reports,
      tempFolder: temp,
      local,
    });
  const pendingOf = (name: string, source: string) => {
    const dir = mkdtempSync(join(root, 'changeset-'));
    writeFileSync(join(dir, name), source);
    return readPending(dir, listChangesetFiles(dir));
  };
  const verdict = (stale: string[], pending: ReturnType<typeof readPending>) =>
    judgeApi({
      stale,
      diffs: [
        {
          report: 'api/fixture.api.md',
          ...diffReports(baseReport, readFileSync(reportPath(), 'utf8')),
        },
      ],
      pending,
    });

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'check-api-test-'));
    pkg = join(root, 'pkg');
    reports = join(root, 'api');
    temp = join(root, 'temp');
    design = join(root, 'design');
    for (const dir of [join(pkg, 'dist'), reports, temp, design])
      mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(pkg, 'package.json'),
      JSON.stringify({ name: '@flare-engine/fixture', version: '0.0.0' }),
    );
    writeFileSync(join(design, ADR), '# ADR-0042\n\n- **Status**: Accepted\n');

    build(V1);
    const first = extract(true);
    expect(first.messages).toEqual([]);
    expect(first.ok).toBe(true);
    baseReport = readFileSync(reportPath(), 'utf8');
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const restoreBase = () => {
    build(V1);
    writeFileSync(reportPath(), baseReport);
  };

  it('passes an unchanged surface against its committed report', () => {
    restoreBase();
    expect(extract(false)).toEqual({ ok: true, changed: false, messages: [] });
  });

  it('refuses a member removed from an exported interface with only a patch changeset', () => {
    restoreBase();
    build(MEMBER_REMOVED);

    // The committed report no longer matches the build: refused whatever the changeset says.
    const stale = extract(false);
    expect(stale.ok).toBe(false);
    expect(stale.changed).toBe(true);
    expect(readFileSync(reportPath(), 'utf8')).toBe(baseReport);
    expect(verdict(['api/fixture.api.md'], pendingOf('drop.md', MINOR)).allowed).toBe(false);

    // Refreshing the report does not get it through at `patch`.
    expect(extract(true).ok).toBe(true);
    expect(extract(false)).toEqual({ ok: true, changed: false, messages: [] });
    const refused = verdict([], pendingOf('fix.md', PATCH));
    expect(refused.allowed).toBe(false);
    expect(refused.breaks).toEqual(['api/fixture.api.md: removed Shape.label']);
    expect(refused.raised).toEqual([]);
    expect(verdict([], []).allowed).toBe(false);
  });

  it('passes the same removal with the refreshed report and a minor changeset citing an accepted ADR', () => {
    restoreBase();
    build(MEMBER_REMOVED);
    expect(extract(true).ok).toBe(true);

    const pending = pendingOf('drop.md', MINOR);
    const allowed = verdict([], pending);
    expect(allowed.allowed).toBe(true);
    expect(allowed.breaks).toEqual(['api/fixture.api.md: removed Shape.label']);
    expect(allowed.raised).toEqual(['drop.md']);
    // check:bump is the half that holds the minor to its ADR.
    expect(judgePending(pending, design).allowed).toBe(true);
    expect(judgePending(pending, join(root, 'no-design')).allowed).toBe(false);
  });

  it('passes a new export with the refreshed report at patch', () => {
    restoreBase();
    build(EXPORT_ADDED);
    expect(extract(false).ok).toBe(false);
    expect(extract(true).ok).toBe(true);

    const allowed = verdict([], pendingOf('add.md', PATCH));
    expect(allowed.allowed).toBe(true);
    expect(allowed.breaks).toEqual([]);
    expect(diffReports(baseReport, readFileSync(reportPath(), 'utf8')).added).toEqual([
      'function perimeter',
    ]);
  });
});
