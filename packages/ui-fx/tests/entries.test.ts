import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { installFlashListMock } from './support/mock-flash-list';
import { installLegendListMock } from './support/mock-legend-list';
import { installReanimatedMock } from './support/mock-reanimated';
import { installRnMock } from './support/mock-rn';
import { installSkiaMock } from './support/mock-skia';
import { importSpecifiers, sourceFiles } from './support/source-scan';

// `.` imports `react-native` and Reanimated, and `./fx` on native imports Skia too. bun can
// load none of them.
installRnMock();
installReanimatedMock();
installSkiaMock();

const SRC = join(import.meta.dir, '..', 'src');

const resolveRelative = (from: string, specifier: string): string => {
  const base = join(dirname(from), specifier);
  const candidates = [
    // Other workspace packages name a TypeScript source by the `.js` it compiles to.
    base.replace(/\.js$/, '.ts'),
    base.replace(/\.js$/, '.tsx'),
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
    base,
  ];
  const hit = candidates.find((path) => existsSync(path) && statSync(path).isFile());
  if (hit === undefined) throw new Error(`${from} imports "${specifier}", which does not resolve`);
  return hit;
};

const PACKAGES = join(SRC, '..', '..');
const WORKSPACE_SCOPE = '@flare-engine/';

/**
 * The source entry of a workspace package, which is what an app bundles when an entry of this
 * package imports it. `null` for any other specifier. Every workspace package lives in the
 * directory its name ends with, and none of those reached from here has a subpath export.
 */
const workspaceEntry = (specifier: string): string | null => {
  if (!specifier.startsWith(WORKSPACE_SCOPE)) return null;
  const entry = join(PACKAGES, specifier.slice(WORKSPACE_SCOPE.length), 'src', 'index.ts');
  if (!existsSync(entry)) throw new Error(`"${specifier}" has no source entry at ${entry}`);
  return entry;
};

/**
 * Every bare specifier reachable from `roots`, through relative imports and through the sources
 * of the workspace packages they name.
 */
const bareImportsOf = (roots: readonly string[]): string[] => {
  const seen = new Set<string>();
  const bare = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of importSpecifiers(readFileSync(file, 'utf8'))) {
      if (specifier.startsWith('.')) {
        queue.push(resolveRelative(file, specifier));
        continue;
      }
      bare.add(specifier);
      const entry = workspaceEntry(specifier);
      if (entry !== null) queue.push(entry);
    }
  }
  return [...bare].sort();
};

const isPackage = (specifier: string, name: string): boolean =>
  specifier === name || specifier.startsWith(`${name}/`);

const SKIA = '@shopify/react-native-skia';
const FLASH_LIST = '@shopify/flash-list';
const LEGEND_LIST = '@legendapp/list';

describe('entries report which one they are', () => {
  test('. is the RN and react-native-web entry', async () => {
    expect((await import('../src/index')).UI_FX_ENTRY).toBe('rn');
  });

  test('. exports the provider, the factory, the wrappers, the lists and the hook', async () => {
    expect(Object.keys(await import('../src/index')).sort()).toEqual([
      'FlareButton',
      'FlareFlatList',
      'FlareImage',
      'FlareItem',
      'FlareModal',
      'FlarePresence',
      'FlarePressable',
      'FlareProvider',
      'FlareText',
      'FlareToaster',
      'FlareTooltip',
      'FlareView',
      'UI_FX_ENTRY',
      'createFlareComponent',
      'createToastStore',
      'toast',
      'useFlareFx',
      'usePresence',
    ]);
  });

  test('./core is the headless entry', async () => {
    expect((await import('../src/core')).UI_FX_ENTRY).toBe('core');
  });

  test('./dom is the React DOM entry', async () => {
    expect((await import('../src/dom')).UI_FX_ENTRY).toBe('dom');
  });

  test('./dom exports the provider, the factory, the wrappers, the list and the hook', async () => {
    expect(Object.keys(await import('../src/dom')).sort()).toEqual([
      'FlareButton',
      'FlareDiv',
      'FlareImg',
      'FlareLi',
      'FlareList',
      'FlareModal',
      'FlarePresence',
      'FlareProvider',
      'FlareSpan',
      'FlareToaster',
      'FlareTooltip',
      'UI_FX_ENTRY',
      'createFlareComponent',
      'createToastStore',
      'toast',
      'useFlareFx',
      'usePresence',
    ]);
  });

  test('./flash-list is the FlashList entry, and exports the list alone', async () => {
    await installFlashListMock();
    const entry = await import('../src/flash-list');
    expect(entry.UI_FX_ENTRY).toBe('flash-list');
    expect(Object.keys(entry).sort()).toEqual(['FlareFlashList', 'UI_FX_ENTRY']);
  });

  test('./legend-list is the Legend List entry, and exports the list alone', async () => {
    installLegendListMock();
    const entry = await import('../src/legend-list');
    expect(entry.UI_FX_ENTRY).toBe('legend-list');
    expect(Object.keys(entry).sort()).toEqual(['FlareLegendList', 'UI_FX_ENTRY']);
  });

  test('./fx resolves to a native and a web file', async () => {
    expect((await import('../src/fx.native')).UI_FX_ENTRY).toBe('fx-native');
    expect((await import('../src/fx.web')).UI_FX_ENTRY).toBe('fx-web');
  });

  test('the ./fx export map gives react-native the native file, and browser and default the web one', () => {
    const manifest: { exports: Record<string, unknown> } = JSON.parse(
      readFileSync(join(SRC, '..', 'package.json'), 'utf8'),
    );
    const web = {
      import: { types: './dist/fx.web.d.mts', default: './dist/fx.web.mjs' },
      require: { types: './dist/fx.web.d.ts', default: './dist/fx.web.js' },
    };
    const fx = manifest.exports['./fx'];
    expect(fx).toEqual({
      'react-native': {
        import: { types: './dist/fx.native.d.mts', default: './dist/fx.native.mjs' },
        require: { types: './dist/fx.native.d.ts', default: './dist/fx.native.js' },
      },
      browser: web,
      default: web,
    });
    // A resolver takes the first condition that matches, so `default` has to come last.
    expect(Object.keys(fx as object)).toEqual(['react-native', 'browser', 'default']);
  });

  test('./dom.css is the built copy of the style sheet, and survives a bundler that drops side-effect-free imports', () => {
    const manifest: { exports: Record<string, unknown>; sideEffects: unknown; files: string[] } =
      JSON.parse(readFileSync(join(SRC, '..', 'package.json'), 'utf8'));
    expect(manifest.exports['./dom.css']).toBe('./dist/dom.css');
    // An app imports it for its effect alone, which `false` would let a bundler drop.
    expect(manifest.sideEffects).toEqual(['./dist/dom.css']);
    expect(manifest.files).toContain('dist');
    expect(readFileSync(join(SRC, '..', 'tsdown.config.ts'), 'utf8')).toContain("'src/dom.css'");
    expect(existsSync(join(SRC, 'dom.css'))).toBe(true);
  });

  test('./fx on native exports the host, the capture seam, the pool and the display mode', async () => {
    expect(Object.keys(await import('../src/fx.native')).sort()).toEqual([
      'CAPTURE_PADDING',
      'FlareFxHost',
      'FxCaptureRoot',
      'SPRITE_POOL_CAPACITY',
      'UI_FX_ENTRY',
      'acquireFastDisplayMode',
      'captureView',
      'createSpritePool',
      'handOff',
    ]);
  });

  test('./fx on the web exports the host, the capture seam and the rasterizer', async () => {
    expect(Object.keys(await import('../src/fx.web')).sort()).toEqual([
      'CAPTURE_PADDING',
      'FlareFxHost',
      'UI_FX_ENTRY',
      'captureView',
      'modernScreenshotRasterizer',
      'setWebRasterizer',
    ]);
  });

  test('every entry but ./core is a client module, for frameworks with Server Components', () => {
    const directive = /^'use client';\n/;
    const entries = sourceFiles(SRC).filter((file) => dirname(file) === SRC);
    expect(entries).toHaveLength(7);
    const client = entries.filter((file) => directive.test(readFileSync(file, 'utf8')));
    expect(entries.filter((file) => !client.includes(file)).map((file) => basename(file))).toEqual([
      'core.ts',
    ]);
  });
});

describe('module-graph boundaries', () => {
  test('./core reaches @flare-engine/math and nothing else', () => {
    const roots = [join(SRC, 'core.ts'), ...sourceFiles(join(SRC, 'core'))];
    const outside = bareImportsOf(roots).filter(
      (specifier) => !isPackage(specifier, '@flare-engine/math'),
    );
    expect(outside).toEqual([]);
  });

  test('./dom never reaches react-native, Reanimated or Skia', () => {
    const forbidden = bareImportsOf([join(SRC, 'dom.ts')]).filter(
      (specifier) =>
        isPackage(specifier, 'react-native') ||
        isPackage(specifier, 'react-native-reanimated') ||
        isPackage(specifier, SKIA),
    );
    expect(forbidden).toEqual([]);
  });

  // A bundler resolves an optional package it can reach, used or not: Next.js fails the build when
  // it is not installed, and on the `require('fs')` in CanvasKit when it is.
  test('. and ./dom never reach CanvasKit or modern-screenshot: only ./fx does', () => {
    const optional = (entry: string): string[] =>
      bareImportsOf([join(SRC, entry)]).filter(
        (specifier) =>
          isPackage(specifier, 'canvaskit-wasm') || isPackage(specifier, 'modern-screenshot'),
      );
    expect(optional('dom.ts')).toEqual([]);
    expect(optional('index.ts')).toEqual([]);
    expect(optional('fx.web.ts')).toContain('modern-screenshot');
  });

  test('. never reaches Skia', () => {
    const forbidden = bareImportsOf([join(SRC, 'index.ts')]).filter((specifier) =>
      isPackage(specifier, SKIA),
    );
    expect(forbidden).toEqual([]);
  });

  test('only ./flash-list reaches FlashList, and only ./legend-list reaches Legend List', () => {
    const reaches = (entry: string, name: string): boolean =>
      bareImportsOf([join(SRC, entry)]).some((specifier) => isPackage(specifier, name));
    const entries = [
      'index.ts',
      'core.ts',
      'dom.ts',
      'fx.native.ts',
      'fx.web.ts',
      'flash-list.ts',
      'legend-list.ts',
    ];
    expect(entries.filter((entry) => reaches(entry, FLASH_LIST))).toEqual(['flash-list.ts']);
    expect(entries.filter((entry) => reaches(entry, LEGEND_LIST))).toEqual(['legend-list.ts']);
  });

  test('FlashList and Legend List are optional peers', () => {
    const manifest: {
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
      peerDependenciesMeta?: Record<string, { optional?: boolean }>;
    } = JSON.parse(readFileSync(join(SRC, '..', 'package.json'), 'utf8'));
    for (const name of [FLASH_LIST, LEGEND_LIST]) {
      expect(manifest.dependencies?.[name]).toBeUndefined();
      expect(manifest.peerDependencies?.[name]).toBeDefined();
      expect(manifest.peerDependenciesMeta?.[name]?.optional).toBe(true);
    }
  });
});

describe('the walker itself', () => {
  test('walks on into the workspace packages an entry imports', () => {
    // No file of ui-fx imports `@flare-engine/render`: `./fx` reaches it through
    // `@flare-engine/render-web`, and `@flare-engine/ecs` through that.
    const reached = bareImportsOf([join(SRC, 'fx.web.ts')]);
    expect(reached).toContain('@flare-engine/render-web');
    expect(reached).toContain('@flare-engine/render');
    expect(reached).toContain('@flare-engine/ecs');
  });

  test('refuses a workspace package it cannot find', () => {
    expect(() => workspaceEntry('@flare-engine/no-such-package')).toThrow('has no source entry');
    expect(workspaceEntry('react')).toBeNull();
  });
});
