/**
 * What the scans of this package's own source share: the files under a directory, and the modules
 * a file loads.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Every file under `dir`, at any depth, whose name matches `name`. Throws when `dir` is not there. */
export const filesUnder = (dir: string, name: RegExp): string[] => {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...filesUnder(full, name));
    else if (name.test(entry.name)) found.push(full);
  }
  return found;
};

/** Every `.ts` and `.tsx` file under `dir`, at any depth. */
export const sourceFiles = (dir: string): string[] => filesUnder(dir, /\.tsx?$/);

// A string literal is matched first and kept, so a `//` or a `/*` inside one — a URL, a glob —
// does not start a comment and take the code after it away.
const STRING_OR_COMMENT =
  /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;

// `from '…'`, `import '…'`, `import('…')` and `require('…')`: every way a module is loaded.
const IMPORT_SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;

/**
 * The specifier of every module `code` loads, in the order written. Comments are taken out
 * first, so an import that is commented out is not one.
 */
export const importSpecifiers = (code: string): string[] => {
  const uncommented = code.replace(STRING_OR_COMMENT, (_match, literal?: string) => literal ?? '');
  return [...uncommented.matchAll(IMPORT_SPECIFIER)].map((match) => match[1]!);
};
