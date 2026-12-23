import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts', 'src/alloc.ts'],
  // A Bun built-in that `alloc` imports; there is nothing on disk to resolve.
  deps: { neverBundle: ['bun:jsc'] },
  format: ['esm', 'cjs'],
  dts: { generator: 'tsc' },
  clean: true,
  sourcemap: true,
  fixedExtension: false,
});
