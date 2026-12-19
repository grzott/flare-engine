import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const config: NextConfig = {
  // The install, and the files both apps share, are in the directory above.
  turbopack: { root: dirname(dirname(fileURLToPath(import.meta.url))) },
  devIndicators: false,
};

export default config;
