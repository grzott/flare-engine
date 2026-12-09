import { createRequire } from 'node:module';

const nodeRequire = createRequire(import.meta.url);

/**
 * Forgets the modules of `src` named, as `'web/capture'`, so that the next `import()` of each runs
 * it anew, with its module-level state as it is when a process starts. A test file calls this and
 * imports the module again before each test whose result depends on such state: the warn-once
 * sets, which the sources keep for the life of the process and have no reset for.
 *
 * A module that imported a forgotten one keeps the instance it has. To reset state that the code
 * under test reaches through another module, forget that module too and import it again.
 *
 * bun keeps ES modules in `require.cache`, which is what lets this work on them.
 */
export function forgetSource(...names: string[]): void {
  for (const name of names) {
    Reflect.deleteProperty(nodeRequire.cache, nodeRequire.resolve(`../../src/${name}`));
  }
}
