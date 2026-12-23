import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts', 'src/bin.ts'],
  format: ['esm', 'cjs'],
  dts: { entry: 'src/index.ts', generator: 'tsc' },
  clean: true,
  sourcemap: true,
  fixedExtension: false,
});
