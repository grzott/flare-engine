import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  diffReports,
  extractReport,
  judgeApi,
  parseReport,
  parseWidens,
  readWidens,
  reportNameFor,
  reportsOf,
  resolveApiBase,
  stripUndocumented,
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

describe('stripUndocumented', () => {
  it('removes a line that is only the notice and keeps a release tag beside it', () => {
    const report = [
      '// @public (undocumented)',
      'export interface Shape {',
      '    // (undocumented)',
      '    side: number;',
      '    // @deprecated (undocumented)',
      '    label: string;',
      '}',
      '',
    ].join('\n');
    expect(stripUndocumented(report)).toBe(
      [
        '// @public',
        'export interface Shape {',
        '    side: number;',
        '    // @deprecated',
        '    label: string;',
        '}',
        '',
      ].join('\n'),
    );
  });

  it('leaves the words alone outside a comment footer', () => {
    const report = [
      'export const NOTE = "(undocumented)";',
      'export type Tag = "// (undocumented)" | "x";',
      '// @public',
      '',
    ].join('\n');
    expect(stripUndocumented(report)).toBe(report);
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

describe('Widens: lines', () => {
  const PATCH = "---\n'@flare-engine/math': patch\n---\n\nlerp takes an optional easing.\n";
  const lerp = (signature: string) => report(`export function lerp(${signature}): number;`);
  const base = lerp('a: number, b: number, t: number');
  const widenedHead = lerp('a: number, b: number, t: number, ease?: Ease');
  const judge = (baseReport: string, headReport: string, changeset: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'check-api-widens-'));
    try {
      writeFileSync(join(dir, 'widen.md'), changeset);
      const entries = listChangesetFiles(dir);
      return judgeApi({
        stale: [],
        diffs: [{ report: 'api/math.api.md', ...diffReports(baseReport, headReport) }],
        pending: readPending(dir, entries),
        widens: readWidens(dir, entries),
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('reads the report name up to the first colon and keeps colons in the key', () => {
    expect(
      parseWidens(
        `${PATCH}\nWidens: math: function lerp\nWidens:  ui:   Shape.(scale: number): Shape;  \n`,
      ),
    ).toEqual([
      { report: 'math', key: 'function lerp' },
      { report: 'ui', key: 'Shape.(scale: number): Shape;' },
    ]);
    expect(parseWidens(PATCH)).toEqual([]);
    expect(parseWidens('Widens: function lerp\n')).toEqual([{ report: 'function lerp', key: '' }]);
  });

  it('passes a changed key that a patch changeset names', () => {
    const verdict = judge(base, widenedHead, `${PATCH}\nWidens: math: function lerp\n`);
    expect(verdict.allowed).toBe(true);
    expect(verdict.raised).toEqual([]);
    expect(verdict.breaks).toEqual(['api/math.api.md: changed function lerp']);
    expect(verdict.widened).toEqual(['api/math.api.md: changed function lerp']);
    expect(verdict.refused).toEqual([]);
    expect(verdict.unmatched).toEqual([]);
  });

  it('refuses a changed key no line names, and gives the line that would allow it', () => {
    const verdict = judge(base, widenedHead, PATCH);
    expect(verdict.allowed).toBe(false);
    expect(verdict.refused).toEqual([
      { text: 'api/math.api.md: changed function lerp', hint: 'Widens: math: function lerp' },
    ]);

    // Naming one changed key leaves the other refused.
    const two = (signature: string) =>
      report(
        `export function lerp(${signature}): number;\nexport function clamp(${signature}): number;`,
      );
    const partly = judge(
      two('a: number'),
      two('a: number, b?: number'),
      `${PATCH}\nWidens: math: function lerp\n`,
    );
    expect(partly.allowed).toBe(false);
    expect(partly.widened).toEqual(['api/math.api.md: changed function lerp']);
    expect(partly.refused.map((r) => r.hint)).toEqual(['Widens: math: function clamp']);
  });

  it('refuses a removed key even when a line names it', () => {
    const verdict = judge(base, report(''), `${PATCH}\nWidens: math: function lerp\n`);
    expect(verdict.allowed).toBe(false);
    expect(verdict.refused).toEqual([
      { text: 'api/math.api.md: removed function lerp', hint: null },
    ]);
    expect(verdict.widened).toEqual([]);
    expect(verdict.unmatched).toEqual(['widen.md: Widens: math: function lerp']);
  });

  it('refuses a line that matches no changed key', () => {
    const typo = judge(base, widenedHead, `${PATCH}\nWidens: math: function lrep\n`);
    expect(typo.allowed).toBe(false);
    expect(typo.unmatched).toEqual(['widen.md: Widens: math: function lrep']);

    const otherReport = judge(base, widenedHead, `${PATCH}\nWidens: ecs: function lerp\n`);
    expect(otherReport.unmatched).toEqual(['widen.md: Widens: ecs: function lerp']);

    // A leftover line is refused with nothing else wrong, and under a minor changeset too.
    const leftover = judge(base, base, `${PATCH}\nWidens: math: function lerp\n`);
    expect(leftover.breaks).toEqual([]);
    expect(leftover.allowed).toBe(false);
    const minor =
      "---\n'@flare-engine/math': minor\n---\n\nADR-0042.\n\nWidens: math: function lerp\n";
    const raised = judge(base, base, minor);
    expect(raised.raised).toEqual(['widen.md']);
    expect(raised.allowed).toBe(false);
  });

  it('leaves out the lines a changeset already has at the base', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-api-widens-'));
    try {
      const merged = `${PATCH}\nWidens: math: function lerp\n`;
      writeFileSync(join(dir, 'old.md'), `${merged}Widens: math: function clamp\n`);
      writeFileSync(join(dir, 'new.md'), `${PATCH}\nWidens: ecs: World.spawn\n`);
      const baseSourceOf = (name: string) => (name === 'old.md' ? merged : undefined);
      expect(readWidens(dir, ['new.md', 'old.md'], baseSourceOf)).toEqual([
        { name: 'new.md', report: 'ecs', key: 'World.spawn' },
        { name: 'old.md', report: 'math', key: 'function clamp' },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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

  // #929: the extractor marks a member without JSDoc; documenting it must not move the report.
  describe('JSDoc added to a declaration', () => {
    const BARE = [
      'export interface Shape {',
      '  side: number;',
      '}',
      '/** @public */',
      'export declare function area(s: Shape): number;',
      '',
    ].join('\n');
    const DOCUMENTED = [
      '/** A regular polygon. */',
      'export interface Shape {',
      '  /** Length of one side. */',
      '  side: number;',
      '}',
      '/**',
      ' * The area of a shape.',
      ' * @public',
      ' */',
      'export declare function area(s: Shape): number;',
      '',
    ].join('\n');

    it('leaves the report as it is, and keeps the release tag', () => {
      build(BARE);
      expect(extract(true).ok).toBe(true);
      const bare = readFileSync(reportPath(), 'utf8');
      // The extractor did write its notice: the raw report in the temp folder has it.
      expect(readFileSync(join(temp, 'fixture.api.md'), 'utf8')).toContain('(undocumented)');
      expect(bare).not.toContain('(undocumented)');
      expect(bare).toContain('// @public\nexport function area');

      build(DOCUMENTED);
      expect(extract(false)).toEqual({ ok: true, changed: false, messages: [] });
      expect(extract(true).ok).toBe(true);
      expect(readFileSync(reportPath(), 'utf8')).toBe(bare);
    });

    it('still finds a changed signature stale', () => {
      build(BARE);
      expect(extract(true).ok).toBe(true);
      build(DOCUMENTED.replace('side: number;', 'side: string;'));
      const stale = extract(false);
      expect(stale.ok).toBe(false);
      expect(stale.changed).toBe(true);
    });

    it('finds a committed report that still carries the notice stale', () => {
      build(BARE);
      expect(extract(true).ok).toBe(true);
      writeFileSync(reportPath(), readFileSync(join(temp, 'fixture.api.md'), 'utf8'));
      expect(extract(false).changed).toBe(true);
    });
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
