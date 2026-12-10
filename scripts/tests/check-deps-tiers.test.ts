import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  checkPackages,
  collectImports,
  LAYER_MAP,
  loadPackages,
  stripComments,
  type TierPackage,
} from '../check-deps-tiers.mjs';

const pkg = (dir: string, declared: string[], imported: string[] = declared): TierPackage => ({
  dir,
  name: `@flare-engine/${dir}`,
  declared: new Set(declared),
  imported: new Set(imported),
});

const CLEAN = { phantoms: [], missing: [], upward: [], unmapped: [] };

describe('collectImports', () => {
  const names = (source: string): string[] => [...collectImports(source)].sort();

  it('sees a static import', () => {
    expect(names("import { vec2 } from '@flare-engine/math';")).toEqual(['math']);
  });

  it('sees a type-only import', () => {
    expect(names("import type { World } from '@flare-engine/ecs';")).toEqual(['ecs']);
  });

  it('sees a side-effect import', () => {
    expect(names("import '@flare-engine/errors';")).toEqual(['errors']);
  });

  it('sees a dynamic import, with or without whitespace inside the call', () => {
    expect(names("const m = await import('@flare-engine/audio');")).toEqual(['audio']);
    expect(names("const m = await import(\n  '@flare-engine/assets'\n);")).toEqual(['assets']);
  });

  it('sees named and star re-exports', () => {
    expect(names("export { clamp } from '@flare-engine/math';")).toEqual(['math']);
    expect(names("export * from '@flare-engine/render';")).toEqual(['render']);
  });

  it('sees a double-quoted specifier and a hyphenated name', () => {
    expect(names('import { x } from "@flare-engine/deep-links";')).toEqual(['deep-links']);
  });

  it('collects every distinct package once across a multi-line import', () => {
    const source = [
      "import { a } from '@flare-engine/core';",
      'import {',
      '  b,',
      '  c,',
      "} from '@flare-engine/ecs';",
      "import type { d } from '@flare-engine/core';",
    ].join('\n');
    expect(names(source)).toEqual(['core', 'ecs']);
  });

  it('ignores an import that only appears in a comment', () => {
    const source = [
      "// import { a } from '@flare-engine/react';",
      "/* import { b } from '@flare-engine/ui'; */",
      '/**',
      " * import { c } from '@flare-engine/scene';",
      ' */',
      "import { d } from '@flare-engine/math';",
    ].join('\n');
    expect(names(source)).toEqual(['math']);
  });

  it('ignores another scope and a relative import', () => {
    expect(names("import { a } from '@flare-engine-apps/bench-web';")).toEqual([]);
    expect(names("import { a } from './flare-engine/math';")).toEqual([]);
  });

  it('sees a subpath import as an import of its package', () => {
    expect(names("import { a } from '@flare-engine/ui-fx/dom';")).toEqual(['ui-fx']);
    expect(names('import type { b } from "@flare-engine/engine/headless";')).toEqual(['engine']);
    expect(names("const m = await import('@flare-engine/ui/focus');")).toEqual(['ui']);
    expect(names("export * from '@flare-engine/math/deep/vec2';")).toEqual(['math']);
  });

  it('ignores a specifier with no package name before the slash', () => {
    expect(names("import { a } from '@flare-engine//dom';")).toEqual([]);
  });

  it('adds to a set it is handed', () => {
    const found = new Set(['core']);
    collectImports("import { a } from '@flare-engine/math';", found);
    expect([...found].sort()).toEqual(['core', 'math']);
  });
});

describe('stripComments', () => {
  it('removes line and block comments', () => {
    expect(stripComments('a; // gone\nb; /* gone */ c;')).toBe('a; \nb;  c;');
  });

  it('keeps comment markers that sit inside a string', () => {
    expect(stripComments("const u = 'http://x/*y*/';")).toBe("const u = 'http://x/*y*/';");
  });
});

describe('LAYER_MAP', () => {
  it('orders the tiers the architecture doc names', () => {
    expect(LAYER_MAP.math).toBe(0);
    expect(LAYER_MAP.core).toBe(1);
    expect(LAYER_MAP.render).toBe(2);
    expect(LAYER_MAP.scene).toBe(3);
    expect(LAYER_MAP.ui).toBe(3.5);
    expect(LAYER_MAP.react).toBe(4);
    expect(LAYER_MAP.engine).toBe(4);
  });
});

describe('checkPackages', () => {
  it('passes a dependency on a lower tier', () => {
    expect(checkPackages([pkg('math', []), pkg('core', ['math'])])).toEqual(CLEAN);
  });

  it('passes a dependency on an equal tier', () => {
    expect(checkPackages([pkg('core', []), pkg('ecs', ['core'])])).toEqual(CLEAN);
  });

  it('rejects a dependency on a higher tier', () => {
    expect(checkPackages([pkg('math', ['core']), pkg('core', [])])).toEqual({
      ...CLEAN,
      upward: [{ pkg: 'math', dep: 'core', selfTier: 0, depTier: 1 }],
    });
  });

  it('rejects a half-tier step upward', () => {
    expect(checkPackages([pkg('scene', ['ui'])]).upward).toEqual([
      { pkg: 'scene', dep: 'ui', selfTier: 3, depTier: 3.5 },
    ]);
  });

  it('exempts the engine umbrella from the upward check, and only the umbrella', () => {
    const tiers = { engine: 1, core: 1, react: 4 };
    expect(checkPackages([pkg('engine', ['react'])], tiers)).toEqual(CLEAN);
    expect(checkPackages([pkg('core', ['react'])], tiers).upward).toEqual([
      { pkg: 'core', dep: 'react', selfTier: 1, depTier: 4 },
    ]);
  });

  it('still holds the umbrella to the phantom and missing checks', () => {
    expect(checkPackages([pkg('engine', ['react'], ['ui'])])).toEqual({
      ...CLEAN,
      phantoms: [{ pkg: 'engine', dep: 'react' }],
      missing: [{ pkg: 'engine', dep: 'ui' }],
    });
  });

  it('rejects a declared dependency that src never imports', () => {
    expect(checkPackages([pkg('core', ['math'], [])])).toEqual({
      ...CLEAN,
      phantoms: [{ pkg: 'core', dep: 'math' }],
    });
  });

  it('rejects an import the manifest does not declare', () => {
    expect(checkPackages([pkg('core', [], ['math'])])).toEqual({
      ...CLEAN,
      missing: [{ pkg: 'core', dep: 'math' }],
    });
  });

  it('rejects a scoped package with no tier, and lets an unscoped one through', () => {
    const unscoped: TierPackage = { ...pkg('tooling', []), name: 'tooling' };
    expect(checkPackages([pkg('brand-new', []), unscoped])).toEqual({
      ...CLEAN,
      unmapped: [{ pkg: 'brand-new', name: '@flare-engine/brand-new' }],
    });
  });

  it('silences exactly the allowlisted package, dependency and kind', () => {
    const packages = [pkg('math', ['core']), pkg('events', ['core'])];
    const result = checkPackages(packages, LAYER_MAP, [{ pkg: 'math', dep: 'core', kind: 'tier' }]);
    expect(result.upward).toEqual([{ pkg: 'events', dep: 'core', selfTier: 0, depTier: 1 }]);

    const wrongKind = checkPackages(packages, LAYER_MAP, [
      { pkg: 'math', dep: 'core', kind: 'phantom' },
    ]);
    expect(wrongKind.upward.map((u) => u.pkg)).toEqual(['math', 'events']);
  });
});

describe('loadPackages', () => {
  let root: string;

  const write = (path: string, content: string): void => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), content);
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'check-deps-tiers-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('reads declared deps and peers, and scans only TypeScript under src', () => {
    write(
      'core/package.json',
      JSON.stringify({
        name: '@flare-engine/core',
        dependencies: { '@flare-engine/math': '^1.0.0', lodash: '^4.0.0' },
        peerDependencies: { '@flare-engine/events': '^1.0.0' },
        devDependencies: { '@flare-engine/testing': '^1.0.0' },
      }),
    );
    write('core/src/index.ts', "import { a } from '@flare-engine/math';\n");
    write('core/src/deep/view.tsx', "import type { E } from '@flare-engine/events';\n");
    write('core/src/legacy.js', "import { r } from '@flare-engine/react';\n");
    write('core/tests/core.test.ts', "import { t } from '@flare-engine/testing';\n");
    write('not-a-package/readme.txt', 'no manifest here');

    const loaded = loadPackages(root);
    expect(loaded.map((p) => p.dir)).toEqual(['core']);
    expect(loaded[0]?.name).toBe('@flare-engine/core');
    expect([...(loaded[0]?.declared ?? [])].sort()).toEqual(['events', 'math']);
    expect([...(loaded[0]?.imported ?? [])].sort()).toEqual(['events', 'math']);
  });

  it('feeds a planted upward import through to a tier violation', () => {
    write(
      'math/package.json',
      JSON.stringify({
        name: '@flare-engine/math',
        dependencies: { '@flare-engine/render': '^1.0.0' },
      }),
    );
    write('math/src/index.ts', "export { draw } from '@flare-engine/render';\n");
    write('render/package.json', JSON.stringify({ name: '@flare-engine/render' }));

    expect(checkPackages(loadPackages(root))).toEqual({
      ...CLEAN,
      upward: [{ pkg: 'math', dep: 'render', selfTier: 0, depTier: 2 }],
    });
  });

  it('feeds an upward subpath import through to a tier violation, and not a phantom', () => {
    write(
      'math/package.json',
      JSON.stringify({
        name: '@flare-engine/math',
        dependencies: { '@flare-engine/ui-fx': '^1.0.0' },
      }),
    );
    write('math/src/index.ts', "export { fade } from '@flare-engine/ui-fx/dom';\n");
    write('ui-fx/package.json', JSON.stringify({ name: '@flare-engine/ui-fx' }));

    expect(checkPackages(loadPackages(root))).toEqual({
      ...CLEAN,
      upward: [{ pkg: 'math', dep: 'ui-fx', selfTier: 0, depTier: 4 }],
    });
  });

  it('reports a subpath import of an undeclared package as missing', () => {
    write('math/package.json', JSON.stringify({ name: '@flare-engine/math' }));
    write('math/src/index.ts', "import { trap } from '@flare-engine/ui/focus';\n");
    write('ui/package.json', JSON.stringify({ name: '@flare-engine/ui' }));

    expect(checkPackages(loadPackages(root))).toEqual({
      ...CLEAN,
      missing: [{ pkg: 'math', dep: 'ui' }],
    });
  });

  it('treats a package with no src directory as importing nothing', () => {
    write(
      'core/package.json',
      JSON.stringify({ name: '@flare-engine/core', dependencies: { '@flare-engine/math': '1' } }),
    );
    expect(checkPackages(loadPackages(root)).phantoms).toEqual([{ pkg: 'core', dep: 'math' }]);
  });
});
