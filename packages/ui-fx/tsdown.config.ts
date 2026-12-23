import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: [
    'src/index.ts',
    'src/core.ts',
    'src/dom.ts',
    'src/flash-list.ts',
    'src/legend-list.ts',
    'src/fx.native.ts',
    'src/fx.web.ts',
  ],
  // The `./dom.css` export: a style sheet no entry imports, so nothing would bundle it.
  copy: ['src/dom.css'],
  format: ['esm', 'cjs'],
  dts: { generator: 'tsc' },
  clean: true,
  sourcemap: true,
  fixedExtension: false,
});
