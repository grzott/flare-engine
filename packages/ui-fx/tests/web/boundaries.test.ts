import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

const SRC = join(import.meta.dir, '..', '..', 'src');

/** What the browser build must not load. A package matches by its name or a path under it. */
const NATIVE_ONLY = [
  'react-native',
  'react-native-reanimated',
  'react-native-worklets',
  '@shopify/react-native-skia',
];

// `from '…'`, `import '…'`, `import('…')` and `require('…')`: every way a module is loaded.
const IMPORT_SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;

const specifiersIn = (source: string): string[] =>
  [...source.matchAll(IMPORT_SPECIFIER)].map((match) => match[1]!);

const isNativeOnly = (specifier: string): boolean =>
  NATIVE_ONLY.some((name) => specifier === name || specifier.startsWith(`${name}/`));

const sourceFiles = (dir: string): string[] => {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(entry.name)) found.push(full);
  }
  return found;
};

const resolveRelative = (from: string, specifier: string): string => {
  const base = join(dirname(from), specifier);
  const hit = [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx'), base]
    .filter((path) => existsSync(path))
    .find((path) => statSync(path).isFile());
  if (hit === undefined) throw new Error(`${from} imports "${specifier}", which does not resolve`);
  return hit;
};

const nameOf = (file: string): string => relative(SRC, file).split(sep).join('/');

/**
 * Every file reachable from `roots` through relative imports, by its path under `src`, with the
 * native-only packages it loads. Only the files that load one are listed.
 */
const nativeImportsReachedFrom = (roots: readonly string[]): Record<string, string[]> => {
  const seen = new Set<string>();
  const offenders: Record<string, string[]> = {};
  const queue = [...roots];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of specifiersIn(readFileSync(file, 'utf8'))) {
      if (specifier.startsWith('.')) queue.push(resolveRelative(file, specifier));
      else if (isNativeOnly(specifier)) {
        offenders[nameOf(file)] = [...(offenders[nameOf(file)] ?? []), specifier];
      }
    }
  }
  return offenders;
};

test.each([
  ["import { View } from 'react-native';", 'react-native'],
  ['import type { SharedValue } from "react-native-reanimated";', 'react-native-reanimated'],
  ["import 'react-native-reanimated';", 'react-native-reanimated'],
  ["const rn = require('react-native');", 'react-native'],
  ["const skia = await import('@shopify/react-native-skia');", '@shopify/react-native-skia'],
  ["export { runOnUI } from 'react-native-worklets';", 'react-native-worklets'],
  ["import { Platform } from 'react-native/Libraries/Utilities/Platform';", 'react-native'],
])('the scan reads the module loaded by %s', (source, name) => {
  const specifiers = specifiersIn(source);

  expect(specifiers).toHaveLength(1);
  expect(specifiers[0]!.startsWith(name)).toBe(true);
  expect(isNativeOnly(specifiers[0]!)).toBe(true);
});

test('react-native-web and react-dom are not taken for native-only packages', () => {
  expect(isNativeOnly('react-native-web')).toBe(false);
  expect(isNativeOnly('react-dom')).toBe(false);
});

test('nothing in src/web or src/fx/web, nor any module they import, loads react-native, Reanimated, worklets or Skia', () => {
  const roots = [...sourceFiles(join(SRC, 'web')), ...sourceFiles(join(SRC, 'fx', 'web'))];
  // Both directories are found, or a moved one would make the scan pass on nothing.
  expect(roots.map(nameOf)).toContain('web/live-driver.ts');
  expect(roots.map(nameOf)).toContain('fx/web/host.tsx');

  expect(nativeImportsReachedFrom(roots)).toEqual({});
});
