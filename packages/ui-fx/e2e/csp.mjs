/**
 * The Content-Security-Policy each web entry of `@flare-engine/ui-fx` is documented to run under.
 *
 * One source for both uses: `run.mjs` serves the `dom` fixture under these, and
 * `tests/build/csp.test.ts` holds the README to the same text.
 */

/** `./dom` asks for nothing: it runs where every source is the page's own origin. */
export const DOM_POLICY = "default-src 'self'";

/**
 * `./fx` on the web, with the `modern-screenshot` rasterizer. Beside the page's own origin:
 * - `'wasm-unsafe-eval'` compiles CanvasKit,
 * - the hash is that of an empty `<style>` element, which `modern-screenshot` makes on its look
 *   for web fonts, and without which it throws on any element that holds text,
 * - `data:` images are how the rasterizer draws an element,
 * - `blob:` is where the CanvasKit glue is handed the binary that was already downloaded.
 */
export const FX_POLICY =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; img-src 'self' data:; connect-src 'self' blob:";
