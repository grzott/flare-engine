/**
 * Browser check for `<GameView>` after a lost WebGL context, on react-native-web and RN-Skia's own
 * web backend. The page fills the field red. First the viewport goes through 20 sizes. Each brings
 * one new scene capture, whose WebGL context must be the only capture context left, and the browser
 * must drop no context: it keeps 16 for a page and takes the oldest, the on-screen canvas's (#1104).
 * Then two losses are forced, one context at a time:
 *   - the scene capture's alone, which must bring a new capture and leave the on-screen canvas (#605),
 *   - the on-screen canvas's alone, which must bring a new on-screen canvas (#583, #604).
 * After each the field has to be red again: without the recovery it stays blank for good, while the
 * game loop goes on.
 *
 * Run it with `node`, never `bun`: Playwright cannot launch a browser under the Bun runtime. The
 * package script does: `bun --cwd packages/react e2e`. CI does not run it.
 *
 * `vite`, `playwright` and `react-native-web` are devDependencies of `packages/ui-fx`, whose `e2e`
 * this follows, and resolve from the workspace root. It installs no browser.
 *
 * Exit code: 0 when every check passed, 1 otherwise.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

/** @typedef {import('./main').E2EPage} E2EPage */

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../..');
const SKIA = resolve(REPO, 'node_modules/@shopify/react-native-skia');
const LIMIT_MS = 15_000;

// react-native-reanimated and react-native-worklets keep their web halves in `.web.js` files.
const EXTENSIONS = ['.web.mjs', '.web.js', '.web.ts', '.web.tsx', '.mjs', '.js', '.ts', '.jsx'];
EXTENSIONS.push('.tsx', '.json');

const serverConfig = {
  configFile: /** @type {const} */ (false),
  root: HERE,
  cacheDir: resolve(REPO, 'node_modules/.vite-react-e2e'),
  logLevel: /** @type {const} */ ('warn'),
  clearScreen: false,
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { allow: [REPO] } },
  resolve: {
    alias: [
      { find: /^@flare-engine\/([a-z0-9-]+)$/, replacement: `${REPO}/packages/$1/src/index.ts` },
      { find: /^react-native$/, replacement: 'react-native-web' },
      // The CanvasKit build RN-Skia depends on, not the newer one render-web is tested with.
      { find: /^canvaskit-wasm/, replacement: `${SKIA}/node_modules/canvaskit-wasm` },
    ],
    extensions: EXTENSIONS,
    dedupe: ['react', 'react-dom'],
  },
  esbuild: { jsx: /** @type {const} */ ('automatic') },
  optimizeDeps: {
    // Named up front: a dependency the optimizer finds mid-run reloads the page.
    include: [
      'react',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'react-dom/client',
      'react-native-web',
      'react-native-reanimated',
      'react-native-worklets',
      'react-native-safe-area-context',
      '@shopify/react-native-skia',
      '@shopify/react-native-skia/lib/module/web',
    ],
    esbuildOptions: {
      resolveExtensions: EXTENSIONS,
      define: { __DEV__: 'true', global: 'globalThis', 'process.env.JEST_WORKER_ID': 'undefined' },
    },
  },
};

/**
 * The colour in the middle of what the browser shows, read from a screenshot.
 * @param {import('playwright').Page} page
 */
async function shownColour(page) {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(
      await (await fetch(`data:image/png;base64,${data}`)).blob(),
    );
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) throw new Error('no 2D context');
    ctx.drawImage(image, 0, 0);
    return [...ctx.getImageData(image.width >> 1, image.height >> 1, 1, 1).data].join(',');
  }, png);
}

const RED = '255,0,0,255';
const SIZES = 20;
/** What Chromium logs when it takes a context away because the page holds too many. */
const TOO_MANY = 'Too many active WebGL contexts';

/**
 * Waits until the field shows red, and says what it showed last when it does not.
 * @param {import('playwright').Page} page
 */
async function waitForRed(page) {
  const end = Date.now() + LIMIT_MS;
  let shown = await shownColour(page);
  while (shown !== RED && Date.now() < end) shown = await shownColour(page);
  return shown;
}

/** @param {import('playwright').Page} page */
const captureCount = (page) =>
  page.evaluate(
    () => /** @type {E2EPage} */ (Reflect.get(window, '__FLARE_E2E__')).captures.length,
  );

/**
 * @param {import('playwright').Page} page
 * @param {string[]} dropped The browser's messages about a context it took away, filled as they come.
 * @returns {Promise<string[]>} What failed.
 */
async function check(page, dropped) {
  /** @type {string[]} */
  const failures = [];
  /** @param {string} name @param {boolean} ok @param {string} detail */
  const expectThat = (name, ok, detail) => {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `: ${detail}`}`);
    if (!ok) failures.push(name);
  };

  await page.waitForFunction(() => Reflect.has(window, '__FLARE_E2E__'), undefined, {
    timeout: 60_000,
  });
  let shown = await waitForRed(page);
  expectThat('the field draws', shown === RED, `it shows ${shown}`);
  if (shown !== RED) return failures;
  const atStart = await captureCount(page);

  const onscreen = await page.locator('canvas').elementHandle();
  if (onscreen === null) throw new Error('GameView put no canvas on the page');

  for (let i = 1; i <= SIZES; i++) {
    await page.setViewportSize({ width: 320 + 8 * i, height: 240 + 6 * i });
    // Each size has to get its own capture, or the run would not make 20 of them.
    await page
      .waitForFunction(
        (n) => /** @type {E2EPage} */ (Reflect.get(window, '__FLARE_E2E__')).captures.length >= n,
        atStart + i,
        { timeout: LIMIT_MS },
      )
      .catch(() => {});
  }
  const resized = (await captureCount(page)) - atStart;
  expectThat(
    `${SIZES} sizes bring ${SIZES} captures`,
    resized === SIZES,
    `${resized} new captures`,
  );
  const live = await page.evaluate(() =>
    /** @type {E2EPage} */ (Reflect.get(window, '__FLARE_E2E__')).liveCaptures(),
  );
  expectThat('one capture context is left after the sizes', live === 1, `${live} are alive`);
  expectThat('the browser took no context away', dropped.length === 0, `${dropped.length} taken`);
  const lost = await onscreen.evaluate(
    (canvas) => !canvas.isConnected || canvas.getContext('webgl2')?.isContextLost() === true,
  );
  expectThat('the on-screen canvas kept its context through the sizes', !lost, 'it was lost');
  shown = await waitForRed(page);
  expectThat('the field draws after the sizes', shown === RED, `it shows ${shown}`);
  const afterSizes = await captureCount(page);

  await page.evaluate(() => {
    const e2e = /** @type {E2EPage} */ (Reflect.get(window, '__FLARE_E2E__'));
    const capture = e2e.captures.at(-1);
    if (capture === undefined) throw new Error('no capture');
    e2e.lose(capture);
  });
  // A new capture is what ends the wait: the screen may show the last good frame for a moment.
  await page
    .waitForFunction(
      (n) => /** @type {E2EPage} */ (Reflect.get(window, '__FLARE_E2E__')).captures.length > n,
      afterSizes,
      { timeout: LIMIT_MS },
    )
    .catch(() => {});
  const rebuilt = (await captureCount(page)) - afterSizes;
  expectThat('a lost capture is rebuilt once', rebuilt === 1, `${rebuilt} new captures`);
  shown = await waitForRed(page);
  expectThat('the field draws after the capture was lost', shown === RED, `it shows ${shown}`);
  const kept = await onscreen.evaluate((canvas) => canvas.isConnected);
  expectThat('the on-screen canvas was left alone', kept, 'it was replaced');

  await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    if (canvas === null) throw new Error('no on-screen canvas');
    /** @type {E2EPage} */ (Reflect.get(window, '__FLARE_E2E__')).lose(canvas);
  });
  const replaced = await page
    .waitForFunction((canvas) => !canvas.isConnected, onscreen, { timeout: LIMIT_MS })
    .then(() => true)
    .catch(() => false);
  expectThat('a lost on-screen canvas is replaced', replaced, 'the old one is still there');
  shown = await waitForRed(page);
  expectThat('the field draws after the screen was lost', shown === RED, `it shows ${shown}`);
  return failures;
}

async function main() {
  const server = await createServer(serverConfig);
  await server.listen();
  const url = server.resolvedUrls?.local[0];
  if (url === undefined) throw new Error('the server has no URL');
  // Headless Chromium has no GPU, and falls back to SwiftShader for WebGL only when asked to.
  const browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  });
  try {
    console.log(`chromium ${browser.version()}`);
    const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
    /** @type {string[]} */
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    /** @type {string[]} */
    const dropped = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
      if (message.text().includes(TOO_MANY)) dropped.push(message.text());
    });
    await page.goto(url);
    const failures = await check(page, dropped);
    for (const error of errors) console.log(`FAIL  page error: ${error}`);
    return failures.length + errors.length === 0 ? 0 : 1;
  } finally {
    await browser.close();
    await server.close();
  }
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
