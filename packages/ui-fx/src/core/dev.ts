declare const process: { env: { NODE_ENV?: string } };

/**
 * Whether development warnings may show: everywhere but where `process.env.NODE_ENV` is
 * `'production'`. A runtime with no `process` global counts as development.
 */
export function isDevelopment(): boolean {
  // The member expression is spelled out in full because that text is what a bundler replaces.
  // Where none did and there is no `process` global, reading it throws.
  try {
    return process.env.NODE_ENV !== 'production';
  } catch {
    return true;
  }
}
