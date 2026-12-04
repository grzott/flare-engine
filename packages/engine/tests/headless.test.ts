import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameLoop as CoreGameLoop } from '@flare-engine/core';
import { World as EcsWorld } from '@flare-engine/ecs';
import { EventEmitter as EventsEventEmitter } from '@flare-engine/events';
import { createGame, createTier2Wiring, EventEmitter, GameLoop, World } from '../src/headless.js';

/** Replace rAF so start() schedules nothing real. */
function stubTick(loop: GameLoop): void {
  loop.tick = () => 0;
  loop.cancelTick = () => {};
}

// ---------------------------------------------------------------------------
// 1. Export existence
// ---------------------------------------------------------------------------

describe('headless exports', () => {
  // These were five separate `typeof X === 'function'` tests. None could fail
  // independently: a missing export aborts this file at the import above, so the
  // import statement was already the existence check and the assertions only
  // inflated the apparent coverage of the barrel's most consumer-visible surface
  // (HYG10). Replaced by one test that USES each export, which catches what the
  // import cannot — a re-export bound to the wrong thing, or an export whose
  // kind changed from a constructor to something merely callable.
  it('re-exports usable implementations, not just callable bindings', () => {
    const world = new World();
    const id = world.spawn();
    expect(world.entityCount).toBe(1);
    world.destroy(id);
    expect(world.entityCount).toBe(0);

    const loop = new GameLoop();
    stubTick(loop);
    loop.start();
    expect(loop.isRunning).toBe(true);
    loop.stop();
    expect(loop.isRunning).toBe(false);

    const emitter = new EventEmitter<{ ping: (v: number) => void }>();
    let seen = 0;
    emitter.on('ping', (v) => {
      seen = v;
    });
    emitter.emit('ping', 7);
    expect(seen).toBe(7);

    // createTier2Wiring returns its unsubscribe; with no rules it is a no-op
    // that must still be callable rather than undefined.
    const unwire = createTier2Wiring({
      events: emitter as never,
      providers: {} as never,
      rules: [],
    });
    expect(typeof unwire).toBe('function');
    unwire();
  });

  it("re-exports the leaf packages' own classes, not look-alikes", () => {
    expect(World).toBe(EcsWorld);
    expect(GameLoop).toBe(CoreGameLoop);
    expect(EventEmitter).toBe(EventsEventEmitter);
  });

  it('createGame returns a working instance', () => {
    const game = createGame();
    expect(game.world).toBeInstanceOf(EcsWorld);
    expect(game.loop).toBeInstanceOf(CoreGameLoop);
    stubTick(game.loop);
    game.start();
    expect(game.loop.isRunning).toBe(true);
    game.stop();
    expect(game.loop.isRunning).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 2. Module-graph guard — flat source scan
//
// Enumerates every *.ts / *.tsx under src/ of each of the 14 headless packages
// and engine's own wiring files. Strips block+line comments before matching so
// that mentions of react-native etc. in JSDoc / inline comments don't produce
// false positives. Extracts specifiers from ALL static and dynamic import
// positions. A self-proving sub-test confirms the scanner is non-tautological.
// ---------------------------------------------------------------------------

const REPO_ROOT = join(import.meta.dir, '../../..');

const HEADLESS_PKGS = [
  'animation',
  'assets',
  'audio',
  'core',
  'debug',
  'ecs',
  'events',
  'input',
  'math',
  'particles',
  'physics',
  'render',
  'scene',
  'tilemap',
];

const ENGINE_SRC = join(REPO_ROOT, 'packages', 'engine', 'src');

// Prefix families, not exact names: `react-native-reanimated`, `react-native-audio-api`
// and every `expo-*` module are as native-only as `react-native` itself.
const BANNED =
  /^(react|react-native(-.*)?|expo(-.*)?|@shopify\/react-native-skia|@flare-engine\/(react|postfx))(\/|$)/;

/** Recursively collect .ts/.tsx source files (excluding .d.ts and .test.*). */
function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  // No catch: a directory that cannot be read must fail the scan, not shrink it.
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (entry.isFile()) {
      const n = entry.name;
      if (
        (n.endsWith('.ts') || n.endsWith('.tsx')) &&
        !n.endsWith('.d.ts') &&
        !n.includes('.test.')
      ) {
        files.push(full);
      }
    }
  }
  return files;
}

/**
 * Strip block comments (including JSDoc) then line comments from source text.
 * Must strip block comments first — a line comment inside a block comment
 * must not be processed by the line-comment stripper.
 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

/**
 * Extract import specifiers from all static and dynamic import positions:
 *   from '...'          — ESM named/default import
 *   import '...'        — ESM side-effect import
 *   import('...')       — dynamic import
 *   require('...')      — CJS require
 */
function extractSpecifiers(src: string): string[] {
  const clean = stripComments(src);
  const found = new Set<string>();
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]/g,
  ];
  for (const re of patterns) {
    let m = re.exec(clean);
    while (m !== null) {
      found.add(m[1] as string);
      m = re.exec(clean);
    }
  }
  return [...found];
}

describe('extractSpecifiers self-proof', () => {
  const synthetic = `
    /* block-comment-only pkg: import 'comment-only-pkg'; */
    import 'react-native';
    import x from '@shopify/react-native-skia';
    const y = await import('@flare-engine/react');
    const z = require('@flare-engine/postfx');
  `;

  it('detects all 4 real banned specifiers', () => {
    const specs = extractSpecifiers(synthetic);
    expect(specs).toContain('react-native');
    expect(specs).toContain('@shopify/react-native-skia');
    expect(specs).toContain('@flare-engine/react');
    expect(specs).toContain('@flare-engine/postfx');
  });

  it('does NOT detect the block-comment-only specifier', () => {
    const specs = extractSpecifiers(synthetic);
    expect(specs).not.toContain('comment-only-pkg');
  });
});

describe('BANNED self-proof', () => {
  it.each([
    'react',
    'react/jsx-runtime',
    'react-native',
    'react-native/Libraries/Core/InitializeCore',
    'react-native-reanimated',
    'react-native-audio-api',
    'react-native-worklets/plugin',
    'expo',
    'expo-haptics',
    'expo-av/build/Audio',
    '@shopify/react-native-skia',
    '@shopify/react-native-skia/lib/module/web',
    '@flare-engine/react',
    '@flare-engine/postfx',
  ])('bans %s', (specifier) => {
    expect(BANNED.test(specifier)).toBe(true);
  });

  it.each([
    'reactive',
    'react-dom',
    'exponential-backoff',
    '@flare-engine/render',
    '@flare-engine/reactor',
    './react.js',
    'node:fs',
  ])('allows %s', (specifier) => {
    expect(BANNED.test(specifier)).toBe(false);
  });
});

describe('headless module-graph flat scan', () => {
  const headlessSpecifiers = extractSpecifiers(
    readFileSync(join(ENGINE_SRC, 'headless.ts'), 'utf8'),
  );

  // HEADLESS_PKGS and the three engine files below are what gets scanned; this
  // is what ties that list to what headless.ts really re-exports.
  it('headless.ts imports exactly the scanned packages and its two own modules', () => {
    expect(headlessSpecifiers.sort()).toEqual(
      [
        ...HEADLESS_PKGS.map((pkg) => `@flare-engine/${pkg}`),
        './engine.js',
        './tier2-wiring.js',
      ].sort(),
    );
  });

  // Build the full file list once at describe-scope. A package whose src/ is
  // missing throws here and fails the file, rather than dropping out of the scan.
  const allFiles: string[] = [
    join(ENGINE_SRC, 'engine.ts'),
    join(ENGINE_SRC, 'tier2-wiring.ts'),
    join(ENGINE_SRC, 'headless.ts'),
  ];
  const filesByPkg = new Map<string, string[]>();
  for (const pkg of HEADLESS_PKGS) {
    const files = collectSourceFiles(join(REPO_ROOT, 'packages', pkg, 'src'));
    filesByPkg.set(pkg, files);
    allFiles.push(...files);
  }

  it.each(HEADLESS_PKGS)('scanned at least one source file of %s', (pkg) => {
    expect(filesByPkg.get(pkg)?.length).toBeGreaterThan(0);
  });

  // Collect all specifiers from the entire corpus once.
  const allImports: { file: string; specifier: string }[] = [];
  for (const file of allFiles) {
    for (const specifier of extractSpecifiers(readFileSync(file, 'utf8'))) {
      allImports.push({ file, specifier });
    }
  }

  it('no headless source file imports React, React Native, Expo, Skia, react or postfx', () => {
    expect(allImports.filter(({ specifier }) => BANNED.test(specifier))).toEqual([]);
  });

  // A headless package reaching a @flare-engine package outside the scanned set
  // would pull in source this scan never reads.
  it('headless source files import no @flare-engine package outside the scanned set', () => {
    const outside = allImports.filter(({ specifier }) => {
      const match = /^@flare-engine\/([^/]+)/.exec(specifier);
      return match !== null && !HEADLESS_PKGS.includes(match[1] as string);
    });
    expect(outside).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 3. The shipped entry — dist/headless.{mjs,js} loaded by plain Node
//
// The scan above reads source. What a consumer loads is the built file, so this
// copies the built engine and the 14 headless packages into a node_modules tree
// outside the repo, where nothing else — no react-native, no Skia, not even
// @flare-engine/react — can be resolved, and imports the entry there.
// ---------------------------------------------------------------------------

describe('built headless entry in a React-Native-free install', () => {
  let fixture = '';

  function node(args: string[]): string {
    return execFileSync('node', args, { cwd: fixture, encoding: 'utf8' }).trim();
  }

  beforeAll(() => {
    // Under `turbo test` the `build` dependency has already produced every dist,
    // and rebuilding here would rewrite files other packages' tests are reading.
    if (process.env.TURBO_HASH === undefined) {
      execFileSync('bun', ['x', 'turbo', 'build', '--filter=@flare-engine/engine'], {
        cwd: REPO_ROOT,
        stdio: 'ignore',
      });
    }
    fixture = mkdtempSync(join(tmpdir(), 'flare-headless-'));
    for (const pkg of [...HEADLESS_PKGS, 'engine']) {
      const from = join(REPO_ROOT, 'packages', pkg);
      const to = join(fixture, 'node_modules', '@flare-engine', pkg);
      mkdirSync(to, { recursive: true });
      cpSync(join(from, 'package.json'), join(to, 'package.json'));
      cpSync(join(from, 'dist'), join(to, 'dist'), { recursive: true });
    }
  }, 180_000);

  afterAll(() => {
    if (fixture !== '') rmSync(fixture, { recursive: true, force: true });
  });

  const USE_ENTRY = `
    const game = entry.createGame();
    console.log(JSON.stringify({
      reExportsEcsWorld: entry.World === ecs.World,
      gameWorldIsEcsWorld: game.world instanceof ecs.World,
    }));
  `;
  const WORKING = '{"reExportsEcsWorld":true,"gameWorldIsEcsWorld":true}';

  it('dist/headless.mjs imports and runs under node', () => {
    const out = node([
      '--input-type=module',
      '-e',
      `const entry = await import('@flare-engine/engine/headless');
       const ecs = await import('@flare-engine/ecs');
       ${USE_ENTRY}`,
    ]);
    expect(out).toBe(WORKING);
  });

  it('dist/headless.js requires and runs under node', () => {
    const out = node([
      '-e',
      `const entry = require('@flare-engine/engine/headless');
       const ecs = require('@flare-engine/ecs');
       ${USE_ENTRY}`,
    ]);
    expect(out).toBe(WORKING);
  });

  // Controls: without these the two tests above would also pass in a fixture
  // that could quietly resolve React Native or the non-headless packages.
  it('react-native is not resolvable from the fixture', () => {
    const out = node([
      '--input-type=module',
      '-e',
      `try { await import('react-native'); console.log('resolved'); }
       catch (e) { console.log(e.code); }`,
    ]);
    expect(out).toBe('ERR_MODULE_NOT_FOUND');
  });

  it('the main entry, which does need the non-headless packages, fails to load there', () => {
    const out = node([
      '--input-type=module',
      '-e',
      `try { await import('@flare-engine/engine'); console.log('resolved'); }
       catch (e) { console.log(e.code + ' ' + e.message); }`,
    ]);
    expect(out).toMatch(
      /^ERR_MODULE_NOT_FOUND Cannot find package '@flare-engine\/(dynamics|postfx|react)'/,
    );
  });
});
