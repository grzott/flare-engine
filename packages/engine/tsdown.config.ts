import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts', 'src/headless.ts'],
  format: ['esm', 'cjs'],
  dts: { generator: 'tsc' },
  clean: true,
  sourcemap: true,
  fixedExtension: false,
});
