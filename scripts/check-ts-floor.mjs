/**
 * check-ts-floor — prove the oldest TypeScript a consumer may use (the floor,
 * `FLOOR` below) still typechecks what every package ships. The repo compiles
 * with a newer TypeScript, and a newer compiler can emit declarations an older
 * one rejects (5.7 writes `Float32Array<ArrayBuffer>`, which 5.5 refuses with
 * TS2315), so moving the repo's own compiler must not move the floor unnoticed.
 *
 * The floor compiler is the `typescript-5.5` devDependency, an npm alias for an
 * exact 5.5 release. One Program holds:
 *   - every declaration file (`.d.ts` / `.d.mts` / `.d.cts`) in each package's
 *     `npm pack` file list — what ships, not what is on disk;
 *   - two generated consumer files, never written to disk, that import every
 *     public specifier: an `.mts` (the `import` condition) and a `.cts` (the
 *     `require` condition), resolved under `nodenext` through the installed
 *     node_modules graph.
 * `skipLibCheck` is off, and syntactic + semantic diagnostics are read for the
 * shipped declarations and the two consumers only. Third-party declarations
 * (react-native, canvaskit-wasm, …) are loaded so references resolve but are
 * not judged: whether a peer supports TypeScript 5.5 is that peer's contract.
 *
 * Requires `bun run build` first. Usage:
 *   bun scripts/check-ts-floor.mjs            # every publishable package
 *   bun scripts/check-ts-floor.mjs <dir>...   # specific package dirs; the
 *                                             # consumer files are skipped, since
 *                                             # those dirs are not installed
 * Exit 0 = clean · 1 = a diagnostic, a missing build, or a failed pack.
 */
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import ts from 'typescript-5.5';
import { declaredEntryPoints, discoverPublishTargets, REPO_ROOT } from './lib/pack.mjs';

const FLOOR = '5.5';
const pexec = promisify(execFile);
const normalize = (path) => path.replaceAll('\\', '/');
const isDeclaration = (path) => /\.d\.[cm]?ts$/.test(path);

if (ts.versionMajorMinor !== FLOOR) {
  console.error(
    `check-ts-floor: the typescript-5.5 alias resolves to TypeScript ${ts.version}, not ${FLOOR}.x.`,
  );
  process.exit(1);
}

/** The paths `npm pack` would ship for `dir`, relative to it. Nothing is written. */
const packedFiles = async (dir) => {
  const { stdout } = await pexec('npm', ['pack', '--json', '--dry-run', '--ignore-scripts', dir], {
    cwd: REPO_ROOT,
    maxBuffer: 32 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout);
  const meta = Array.isArray(parsed) ? parsed[0] : parsed;
  return meta.files.map((f) => f.path);
};

// Root plus every literal subpath export — the specifiers a consumer can write. A `.css` style
// sheet is left out: it is no module, and has no types to check.
const specifiersFor = (name, exportsField) => {
  if (!exportsField || typeof exportsField !== 'object') return [name];
  const specs = [];
  for (const key of Object.keys(exportsField)) {
    if (!key.startsWith('.') || key === './package.json' || key.includes('*')) continue;
    if (key.endsWith('.css')) continue;
    specs.push(key === '.' ? name : `${name}/${key.slice(2)}`);
  }
  return specs.length > 0 ? specs : [name];
};

const args = process.argv.slice(2);
const targets =
  args.length > 0
    ? args.map((a) => ({ dir: resolve(process.cwd(), a) }))
    : discoverPublishTargets();

const shipped = [];
const specifiers = [];
const problems = [];
let cursor = 0;

const worker = async () => {
  while (cursor < targets.length) {
    const { dir } = targets[cursor++];
    const manifestPath = join(dir, 'package.json');
    if (!existsSync(manifestPath)) {
      problems.push(`${dir} has no package.json.`);
      continue;
    }
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const name = manifest.name ?? dir;
    let files;
    try {
      files = await packedFiles(dir);
    } catch (err) {
      const reason = String(err.stderr || err.message || err)
        .split('\n')[0]
        .trim();
      problems.push(`${name}: npm pack failed: ${reason}`);
      continue;
    }
    const packed = new Set(files);
    const missing = declaredEntryPoints(manifest).filter((p) => !packed.has(p));
    if (missing.length > 0) {
      problems.push(`${name}: ${missing.join(', ')} not packed — run \`bun run build\` first.`);
      continue;
    }
    for (const file of files) if (isDeclaration(file)) shipped.push(normalize(join(dir, file)));
    specifiers.push(...specifiersFor(name, manifest.exports));
  }
};

const concurrency = Math.max(2, Math.min(targets.length, cpus().length - 1));
await Promise.all(Array.from({ length: concurrency }, worker));

if (problems.length > 0) {
  for (const p of problems.sort()) console.error(`check-ts-floor: ${p}`);
  process.exit(1);
}
shipped.sort();
specifiers.sort();

// The consumer files exist only in this Map. They sit under scripts/ so a bare
// specifier resolves through the repo's node_modules, as it would in an app.
const consumers = new Map();
if (args.length === 0) {
  const names = specifiers.map((_, i) => `p${i}`).join(', ');
  const probeDir = normalize(join(REPO_ROOT, 'scripts', 'ts-floor-probe'));
  consumers.set(
    `${probeDir}/consumer.mts`,
    [
      ...specifiers.map((spec, i) => `import * as p${i} from '${spec}';`),
      `export const probed = [${names}] as const;`,
      '',
    ].join('\n'),
  );
  consumers.set(
    `${probeDir}/consumer.cts`,
    [
      ...specifiers.map((spec, i) => `import p${i} = require('${spec}');`),
      `export const probed = [${names}] as const;`,
      '',
    ].join('\n'),
  );
}

const options = {
  noEmit: true,
  strict: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  // The Node tools' declarations name Node globals (`NodeJS.Platform` in the
  // scaffolder). Whether a package may lean on them is not a question about the
  // compiler version, so they are provided rather than reported.
  types: ['node'],
  skipLibCheck: false,
};

const host = ts.createCompilerHost(options);
const diskFileExists = host.fileExists.bind(host);
const diskReadFile = host.readFile.bind(host);
const diskGetSourceFile = host.getSourceFile.bind(host);
host.fileExists = (path) => consumers.has(normalize(path)) || diskFileExists(path);
host.readFile = (path) => consumers.get(normalize(path)) ?? diskReadFile(path);
host.getSourceFile = (path, languageVersion, ...rest) => {
  const text = consumers.get(normalize(path));
  return text === undefined
    ? diskGetSourceFile(path, languageVersion, ...rest)
    : ts.createSourceFile(path, text, languageVersion, true);
};

const program = ts.createProgram({
  rootNames: [...shipped, ...consumers.keys()],
  options,
  host,
});

const judged = new Set([...shipped, ...consumers.keys()]);
const diagnostics = [...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics()];
for (const sourceFile of program.getSourceFiles()) {
  if (!judged.has(normalize(sourceFile.fileName))) continue;
  diagnostics.push(
    ...program.getSyntacticDiagnostics(sourceFile),
    ...program.getSemanticDiagnostics(sourceFile),
  );
}

if (diagnostics.length > 0) {
  console.error(
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (f) => f,
      getCurrentDirectory: () => REPO_ROOT,
      getNewLine: () => '\n',
    }),
  );
  console.error(
    `check-ts-floor: FAILED — ${diagnostics.length} diagnostic(s) under TypeScript ${ts.version}.`,
  );
  process.exit(1);
}

console.log(
  `check-ts-floor: OK — ${shipped.length} shipped declaration file(s) from ${targets.length} ` +
    `package(s) and ${specifiers.length} specifier(s) typecheck under TypeScript ${ts.version}.`,
);
process.exit(0);
