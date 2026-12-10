import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

// The gate scripts are plain `.mjs`, and the root tsconfig compiles no JavaScript: a test that
// imports `../x.mjs` is typechecked against the hand-written `x.d.mts` beside it. Nothing else
// ties that declaration to the module, so this pins the one thing a runtime check can see: the
// declaration names the values the module exports. Signatures stay hand-checked.

const SCRIPTS = join(import.meta.dir, '..');

// On Windows the glob returns backslash paths; every comparison below is written with `/`.
const declarations = [...new Bun.Glob('**/*.d.mts').scanSync({ cwd: SCRIPTS })]
  .map((rel) => rel.replaceAll('\\', '/'))
  .filter((rel) => !rel.startsWith('readme-snippets/') && !rel.includes('node_modules/'))
  .sort();

// These two say in their header that they are kept narrow, declaring only what the tests use.
// For them a declared name must still exist in the module; the module may export more.
const NARROW = new Set(['lib/pack.d.mts', 'lib/perf-gate.d.mts']);

const isExported = (node: ts.Node) =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

/** Names a declaration file exports as values: functions, variables, classes and enums. */
function declaredValueExports(fileName: string, text: string): string[] {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const names: string[] = [];
  for (const statement of source.statements) {
    if (ts.isExportAssignment(statement)) {
      names.push('default');
    } else if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      if (statement.isTypeOnly || clause === undefined || !ts.isNamedExports(clause)) continue;
      for (const el of clause.elements) if (!el.isTypeOnly) names.push(el.name.text);
    } else if (isExported(statement) && ts.isVariableStatement(statement)) {
      for (const d of statement.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) names.push(d.name.text);
      }
    } else if (
      isExported(statement) &&
      (ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isEnumDeclaration(statement)) &&
      statement.name !== undefined
    ) {
      names.push(statement.name.text);
    }
  }
  return [...new Set(names)].sort();
}

describe('declaredValueExports', () => {
  it('lists value exports and leaves out types', () => {
    const text = [
      'export interface Shape { side: number }',
      'export type Id = string;',
      'export declare function area(s: Shape): number;',
      'export declare function area(s: Shape, scale: number): number;',
      'export declare const UNIT: Shape;',
      'export declare class Grid {}',
      'declare function hidden(): void;',
      'declare const late: number;',
      'export { late, type Id as Alias };',
      '',
    ].join('\n');
    expect(declaredValueExports('x.d.mts', text)).toEqual(['Grid', 'UNIT', 'area', 'late']);
  });
});

describe('hand-written script declarations', () => {
  it('finds the declaration files', () => {
    expect(declarations).toContain('classify-pr-risk.d.mts');
    expect(declarations).toContain('lib/perf-gate.d.mts');
  });

  it.each(declarations)('%s names the values its module exports', async (rel) => {
    const modulePath = join(SCRIPTS, rel.replace(/\.d\.mts$/, '.mjs'));
    expect(existsSync(modulePath)).toBe(true);
    // Every module here guards its CLI behind `import.meta.main`, so importing one runs nothing.
    const runtime: Record<string, unknown> = await import(modulePath);
    const declared = declaredValueExports(rel, readFileSync(join(SCRIPTS, rel), 'utf8'));
    const exported = Object.keys(runtime).sort();
    expect(declared.filter((name) => !exported.includes(name))).toEqual([]);
    if (!NARROW.has(rel)) expect(declared).toEqual(exported);
  });
});
