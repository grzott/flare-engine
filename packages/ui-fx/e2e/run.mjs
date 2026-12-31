/**
 * Web parity end-to-end run for `@flare-engine/ui-fx` (UIFX-30): every preset on every component,
 * in the React DOM fixture (`dom/`, the `./dom` entry) and the react-native-web fixture (`rnw/`,
 * the `.` entry with `react-native` aliased to `react-native-web`), with and without a web
 * rasterizer, in Chromium, Firefox and WebKit.
 *
 * Run it with `node`, never `bun`: Playwright cannot launch a browser under the Bun runtime (see
 * the header of `apps/bench-web/scripts/browser-driver.mjs`). The package script does:
 * `bun --cwd packages/ui-fx e2e`.
 *
 * Two more fixtures are rendered on a server and then hydrated: a Next.js app router app (`next`)
 * and an Astro site with React islands (`astro`), each as a production build and in development,
 * where React names what did not match. `ssr/apps.mjs` describes how they are set up, and
 * `ssr/page.mjs` what is checked.
 *
 * Usage: node e2e/run.mjs [chromium] [firefox] [webkit] [dom] [rnw] [next] [astro]
 *   With no engine named, all three run, and with no fixture named, all four do. It installs no
 *   browser: an engine whose binary is missing is reported as not launched, and nothing is claimed
 *   for it. `next` and `astro` need `bun` on the PATH and a package registry.
 *
 * The `dom` and `rnw` fixtures are each served by a Vite dev server this script starts on an
 * ephemeral port and stops again. They import the package's `src` through aliases, and its
 * `@flare-engine/*` dependencies likewise, so nothing has to be built first.
 *
 * A `dom` or `rnw` page plays its presets by itself and leaves a report on `window.__FLARE_E2E__` (see
 * `shared/harness.ts`). This script fails a page when
 *   - a run did not end: an `onFx` component has to report `{ phase: 'end', finished: true }` for
 *     its enter and for its `play()`; a component without `onFx` has to show its content after
 *     the enter and remove it after the exit,
 *   - the page logged a console error or threw,
 *   - the WebGL contexts are not one per FX host that drew: a host holds none before its first
 *     snapshot effect, so without a rasterizer there are none at all.
 * Whether a snapshot preset drew on the overlay or played its live fallback is reported, not
 * asserted: a capture the browser cannot take falls back by design.
 *
 * The `dom` fixture has one more page, `?case=modal`, which plays nothing by itself: this script
 * opens its `FlareModal` from the keyboard and drives it with a real mouse (see `runModalPage`). It
 * fails the page when
 *   - the dialog is not found by its role and its accessible name,
 *   - a click in the content, or a drag from the content to the backdrop, closes the modal,
 *   - a click on the backdrop does not close it, closes it without the exit having played, or
 *     leaves focus anywhere but on the button that opened it,
 *   - the page logged a console error or threw.
 *
 * Every page of the `dom` fixture is served under the Content-Security-Policy the README documents,
 * from `csp.mjs`: the one for `./fx` where the page sets a rasterizer, so CanvasKit loads and
 * draws, and the one for `./dom` everywhere else, where no snapshot effect has anything to draw. A
 * page fails when its response does not carry that policy, or when the browser reports a
 * violation of it. The `rnw` fixture is served without one: the README documents none for it.
 *
 * A third page of the `dom` fixture, `?case=served`, hydrates the markup a server would send for a
 * closed `FlareTooltip` (see `runServedPage`). It fails when that markup carries a `style`
 * attribute, when hydration had to repair it, or when the anchor is not `inline-block` afterwards.
 *
 * A fourth, `?case=rest`, is a `FlareDiv` with an enter and a press around a `position: fixed`
 * child (see `runRestPage`). It fails when the `FlareDiv` still has an animation or a computed
 * `transform` once its enter has ended, or once a press with a real mouse was let go, or when the
 * child is then anywhere but at the bottom of the viewport.
 *
 * A fifth, `?case=stack`, is a `FlareButton` with a `dust` exit inside a header that is
 * `position: relative; z-index: 5` (see `runStackPage`). It is loaded twice, with the policy
 * bypassed: a WebKit screenshot breaks it, and the page of the presets plays `dust` under it. It
 * fails when, with the host's own `z-index`, a screenshot taken while the exit is drawn shows too
 * little of the button's colour where the button stood, or when, with a `zIndex` of 1, it shows any.
 *
 * A sixth, `?case=grid`, is a `FlareList` of six cards given a class and an `aria-label` and no
 * style (see `runGridPage`). The class is a grid of three columns in `dom/public/grid.css`. It fails
 * when the list is not found by its role and its accessible name, when its container has a `style`
 * attribute or is not a grid, or when its rows are not in two rows of three columns.
 *
 * A seventh, `?case=toast`, is a `FlareToaster` and four buttons that each show a toast (see
 * `runToastPage`). It fails when the polite and the assertive live region are not both in the
 * document before any toast, when a toast's text is in the wrong region or in both, when a toast
 * with focus inside is dismissed, or when that toast stays once focus has left it.
 *
 * An eighth, `?case=lock`, is a page several viewports tall with a `FlareModal` that has
 * `lockScroll` (see `runLockPage`). It is scrolled, and the modal opened from the keyboard. It fails
 * when opening the modal moves the page or anything in it, when a real wheel or the keyboard
 * scrolls the page behind the open modal, when the page is not where and how it was once the modal
 * has closed, its root element's `style` attribute included, or when the wheel and the keyboard
 * do not scroll it again then. How wide the page's scrollbar is in that engine is reported, not
 * asserted: where it is 0 px, there was no space for the lock to keep. Headless builds hide their
 * scrollbars, so Chromium runs the page a second time, launched with its scrollbars shown, and
 * there a scrollbar that takes up no space fails the page.
 *
 * Exit code: 0 when every page of every requested engine passed, these seven among them, 1 when
 * a page failed, 2 when nothing failed but an engine did not launch.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'vite';
import { DOM_POLICY, FX_POLICY } from './csp.mjs';
import { decodePng } from './png.mjs';
import { prepareServerApps, serveApp } from './ssr/apps.mjs';
import { runServerPage } from './ssr/page.mjs';

/** @typedef {{ component: string, preset: string, run: string, evidence: string, ok: boolean, detail: string, overlay: boolean }} RunRecord */
/** @typedef {{ fixture: string, rasterizer: boolean, runs: RunRecord[], hostCanvases: number, webgl: { host: boolean, contexts: number }[], hostsThatDrew: number, problems: string[] }} Report */
/** @typedef {{ engine: string, fixture: string, rasterizer: string, passed: number, total: number, drawn: number, snapshots: number, fellBack: RunRecord[], webgl: number, hosts: number, warnings: string[], failures: string[] }} PageResult */

/** @typedef {{ name: string, ok: boolean, detail: string }} ModalCheck */
/** @typedef {{ engine: string, checks: ModalCheck[], dragClick: string }} ModalPageResult */
/** @typedef {{ engine: string, page: 'served' | 'rest' | 'stack' | 'grid' | 'toast' | 'lock', checks: ModalCheck[], note?: string }} ServedPageResult */

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const REPO = resolve(PACKAGE, '../..');

const ENGINES = { chromium, firefox, webkit };
const FIXTURES = ['dom', 'rnw'];
/** @type {import('./ssr/apps.mjs').ServerApp[]} */
const SERVER_APPS = ['next', 'astro'];
/** @type {import('./ssr/apps.mjs').ServerMode[]} */
const SERVER_MODES = ['production', 'development'];
const RASTERIZER = ['on', 'off'];
const SNAPSHOT_PRESETS = new Set([
  'shatter',
  'disintegrate',
  'dust',
  'iris',
  'emerge-shader',
  'custom-shader',
]);

const PAGE_TIMEOUT_MS = 10 * 60 * 1000;

// Headless Chromium has no GPU, and since Chrome 137 falls back to SwiftShader for WebGL only
// when asked to.
const LAUNCH_ARGS = {
  chromium: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  firefox: [],
  webkit: [],
};

const SOURCE_EXTENSIONS = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'];
// react-native-reanimated and react-native-worklets keep their web halves in `.web.js` files.
const WEB_EXTENSIONS = ['.web.mjs', '.web.js', '.web.ts', '.web.tsx', ...SOURCE_EXTENSIONS];

/** The policy a page of the `dom` fixture is served under. */
const policyOf = (/** @type {string} */ url) =>
  new URL(url, 'http://localhost').searchParams.get('rasterizer') === 'on' ? FX_POLICY : DOM_POLICY;

/** Serves every response of the `dom` fixture under the policy of its URL. */
const cspPlugin = {
  name: 'ui-fx-e2e-csp',
  /** @param {import('vite').ViteDevServer} server */
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      response.setHeader('Content-Security-Policy', policyOf(request.url ?? ''));
      next();
    });
  },
};

/**
 * Runs in the page before any script of its own, and keeps every violation of the page's policy
 * the browser reports.
 */
function recordViolations() {
  /** @type {string[]} */
  const seen = [];
  Reflect.set(window, '__FLARE_CSP__', seen);
  document.addEventListener('securitypolicyviolation', (event) => {
    seen.push(`${event.effectiveDirective} blocked ${event.blockedURI || 'an inline source'}`);
  });
}

/**
 * What is wrong with the policy of a page of the `dom` fixture: its response does not carry
 * `policy`, or the browser reported violations of it. Empty when nothing is.
 *
 * @param {import('playwright').Page} page
 * @param {import('playwright').Response | null} response  What `page.goto` resolved.
 * @param {string} policy
 * @returns {Promise<string[]>}
 */
async function policyProblems(page, response, policy) {
  const problems = [];
  const served = response?.headers()['content-security-policy'];
  if (served !== policy) {
    problems.push(`the page was served under "${served ?? 'no policy'}", not "${policy}"`);
  }
  /** @type {string[]} */
  const violations = await page.evaluate(() => Reflect.get(window, '__FLARE_CSP__') ?? []);
  for (const violation of new Set(violations)) problems.push(`CSP violation: ${violation}`);
  return problems;
}

/** @param {string} fixture */
function serverConfig(fixture) {
  const native = fixture === 'rnw';
  const alias = [
    { find: /^@flare-engine\/ui-fx$/, replacement: resolve(PACKAGE, 'src/index.ts') },
    { find: /^@flare-engine\/ui-fx\/core$/, replacement: resolve(PACKAGE, 'src/core.ts') },
    { find: /^@flare-engine\/ui-fx\/dom$/, replacement: resolve(PACKAGE, 'src/dom.ts') },
    { find: /^@flare-engine\/ui-fx\/fx$/, replacement: resolve(PACKAGE, 'src/fx.web.ts') },
    { find: /^@flare-engine\/([a-z0-9-]+)$/, replacement: `${REPO}/packages/$1/src/index.ts` },
  ];
  // Only here: the DOM fixture must load without `react-native` being resolvable to anything
  // a browser can run.
  if (native) alias.push({ find: /^react-native$/, replacement: 'react-native-web' });
  const extensions = native ? WEB_EXTENSIONS : SOURCE_EXTENSIONS;
  return {
    configFile: false,
    root: resolve(HERE, fixture),
    cacheDir: resolve(REPO, 'node_modules/.vite-ui-fx-e2e', fixture),
    logLevel: 'warn',
    clearScreen: false,
    appType: 'mpa',
    plugins: native ? [] : [cspPlugin],
    server: {
      host: '127.0.0.1',
      port: 0,
      hmr: false,
      watch: null,
      fs: { allow: [REPO] },
    },
    resolve: { alias, extensions, dedupe: ['react', 'react-dom'] },
    esbuild: { jsx: 'automatic' },
    optimizeDeps: {
      // Named up front: a dependency the optimizer finds mid-run reloads the page.
      include: [
        'react',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-dom',
        'react-dom/client',
        ...(native ? [] : ['react-dom/server']),
        'modern-screenshot',
        'canvaskit-wasm/bin/full/canvaskit.js',
        ...(native ? ['react-native-web', 'react-native-reanimated'] : []),
      ],
      esbuildOptions: {
        resolveExtensions: extensions,
        // The pages have no `process` global, and react-native-reanimated and
        // react-native-worklets read this one when they load.
        define: native
          ? { __DEV__: 'true', global: 'globalThis', 'process.env.JEST_WORKER_ID': 'undefined' }
          : {},
      },
    },
  };
}

/**
 * @param {import('playwright').Browser} browser
 * @param {string} engine
 * @param {string} fixture
 * @param {string} url
 * @param {string} rasterizer
 * @returns {Promise<PageResult>}
 */
async function runPage(browser, engine, fixture, url, rasterizer) {
  /** @type {PageResult} */
  const result = {
    engine,
    fixture,
    rasterizer,
    passed: 0,
    total: 0,
    drawn: 0,
    snapshots: 0,
    fellBack: [],
    webgl: 0,
    hosts: 0,
    warnings: [],
    failures: [],
  };
  const context = await browser.newContext({
    viewport: { width: 1000, height: 900 },
    reducedMotion: 'no-preference',
  });
  try {
    const page = await context.newPage();
    page.on('console', (message) => {
      if (message.type() === 'error') result.failures.push(`console error: ${message.text()}`);
      if (message.type() === 'warning') result.warnings.push(message.text());
    });
    page.on('pageerror', (error) => result.failures.push(`page error: ${error.message}`));
    await page.addInitScript(recordViolations);

    const address = `${url}?rasterizer=${rasterizer}`;
    const response = await page.goto(address);
    await page.waitForFunction(() => Reflect.has(window, '__FLARE_E2E__'), undefined, {
      timeout: PAGE_TIMEOUT_MS,
    });
    if (fixture === 'dom') {
      result.failures.push(...(await policyProblems(page, response, policyOf(address))));
    }
    /** @type {Report} */
    const report = await page.evaluate(() => Reflect.get(window, '__FLARE_E2E__'));

    result.total = report.runs.length;
    for (const run of report.runs) {
      const name = `${run.component} x ${run.preset} (${run.run}, ${run.evidence})`;
      if (run.ok) result.passed++;
      else result.failures.push(`${name}: ${run.detail}`);
      if (!SNAPSHOT_PRESETS.has(run.preset)) continue;
      result.snapshots++;
      if (run.overlay) result.drawn++;
      else result.fellBack.push(run);
    }
    if (result.total === 0) result.failures.push('the page reported no runs');
    result.failures.push(...report.problems);

    result.webgl = report.webgl.length;
    result.hosts = report.hostsThatDrew;
    for (const made of report.webgl) {
      if (!made.host) result.failures.push('a canvas that is no FX host has a WebGL context');
      if (made.contexts !== 1) {
        result.failures.push(`an FX host canvas has ${made.contexts} WebGL contexts`);
      }
    }
    if (result.webgl !== result.hosts) {
      result.failures.push(
        `${result.webgl} WebGL context(s) for ${result.hosts} FX host(s) that drew (${report.hostCanvases} host canvas(es) mounted)`,
      );
    }
  } catch (error) {
    result.failures.push(`the page did not finish: ${String(error)}`);
  } finally {
    await context.close();
  }
  return result;
}

// The `aria-label` the modal of `dom/main.tsx` is given.
const MODAL_NAME = 'Delete the file?';
const MODAL_TIMEOUT_MS = 10_000;
// Past the modal's exit, 0.25 s: a modal still open after this was not asked to close.
const MODAL_SETTLE_MS = 800;

/**
 * The modal page of the `dom` fixture, driven with a real mouse: the dialog has to be found by its
 * accessible name, stay open through a click in its content and through a drag from the content to
 * the backdrop, and close on a click on the backdrop, after its exit, with focus back on the
 * opener.
 *
 * @param {import('playwright').Browser} browser
 * @param {string} engine
 * @param {string} url
 * @returns {Promise<ModalPageResult>}
 */
async function runModalPage(browser, engine, url) {
  /** @type {ModalPageResult} */
  const result = { engine, checks: [], dragClick: 'none' };
  const check = (name, ok, detail = '') =>
    result.checks.push({ name, ok, detail: ok ? '' : detail });
  /** @type {string[]} */
  const errors = [];
  const context = await browser.newContext({
    viewport: { width: 1000, height: 900 },
    reducedMotion: 'no-preference',
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(MODAL_TIMEOUT_MS);
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console error: ${message.text()}`);
    });
    page.on('pageerror', (error) => errors.push(`page error: ${error.message}`));
    await page.addInitScript(recordViolations);

    const response = await page.goto(`${url}?case=modal`);
    // Every click of the page, by what it landed on.
    await page.evaluate(() => {
      const clicks = [];
      Reflect.set(window, '__FLARE_MODAL_CLICKS__', clicks);
      const nameOf = (el) =>
        el.hasAttribute('data-flare-modal')
          ? 'dialog'
          : (el.getAttribute('data-testid') ?? el.tagName.toLowerCase());
      document.addEventListener(
        'click',
        (event) => clicks.push(event.target instanceof Element ? nameOf(event.target) : 'other'),
        true,
      );
    });
    const lastClick = () =>
      page.evaluate(() => Reflect.get(window, '__FLARE_MODAL_CLICKS__').at(-1) ?? 'none');
    /** Whether the modal is open and was not asked to close. */
    const open = () =>
      page.evaluate(() => {
        const dialog = document.querySelector('dialog[data-flare-modal]');
        const card = dialog?.querySelector('.modal-card');
        return dialog?.open === true && card != null && card.getAttribute('aria-hidden') !== 'true';
      });

    // Opened from the keyboard: a mouse click does not focus a button in WebKit, and the modal
    // gives focus back to what had it.
    await page.getByTestId('opener').focus();
    await page.keyboard.press('Enter');
    // By the id, not the name: only the first check is about the name.
    await page.locator('dialog[data-flare-modal]').waitFor({ state: 'attached' });
    const named = await page
      .getByRole('dialog', { name: MODAL_NAME, exact: true })
      .waitFor({ state: 'visible', timeout: 3000 })
      .then(
        () => '',
        (error) => String(error).split('\n')[0],
      );
    check('the dialog is found by its role and name', named === '', named);

    // The enter of both parts is over before anything is clicked.
    await page.waitForFunction(() => {
      const dialog = document.querySelector('dialog[data-flare-modal]');
      const parts = [dialog?.firstElementChild, dialog?.querySelector('.modal-card')];
      return parts.every((part) => part?.getAnimations().every((a) => a.playState !== 'running'));
    });

    const box = await page.getByTestId('modal-content').boundingBox();
    if (box === null) throw new Error('the content of the modal has no box');
    // In the padding of the content, beside its button.
    const inside = { x: box.x + 10, y: box.y + 10 };
    const outside = { x: 20, y: 20 };

    await page.mouse.click(inside.x, inside.y);
    await page.waitForTimeout(MODAL_SETTLE_MS);
    const onContent = await lastClick();
    check(
      'a click in the content leaves the modal open',
      onContent === 'modal-content' && (await open()),
      `the click landed on "${onContent}", and the modal is ${(await open()) ? 'open' : 'closing or closed'}`,
    );

    await page.mouse.move(inside.x, inside.y);
    await page.mouse.down();
    await page.mouse.move(outside.x, outside.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(MODAL_SETTLE_MS);
    result.dragClick = (await lastClick()) === onContent ? 'none' : await lastClick();
    check(
      'a drag from the content to the backdrop leaves the modal open',
      await open(),
      `the modal is closing or closed (the click of the drag landed on "${result.dragClick}")`,
    );

    // What the content looks like on every frame the dialog is still open.
    await page.evaluate(() => {
      const seen = { exiting: 0, opacity: 1 };
      Reflect.set(window, '__FLARE_MODAL_EXIT__', seen);
      const sample = () => {
        const dialog = document.querySelector('dialog[data-flare-modal]');
        if (dialog === null) return;
        const card = dialog.querySelector('.modal-card');
        if (dialog.open && card?.getAttribute('aria-hidden') === 'true') {
          seen.exiting++;
          seen.opacity = Math.min(seen.opacity, Number(getComputedStyle(card).opacity));
        }
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    await page.mouse.click(outside.x, outside.y);
    const onBackdrop = await lastClick();
    const closed = await page
      .waitForFunction(() => document.querySelector('dialog[data-flare-modal]') === null)
      .then(
        () => true,
        () => false,
      );
    check(
      'a click on the backdrop closes the modal',
      closed,
      `the dialog is still in the document ${MODAL_TIMEOUT_MS} ms after a click that landed on "${onBackdrop}"`,
    );
    const seen = await page.evaluate(() => Reflect.get(window, '__FLARE_MODAL_EXIT__'));
    check(
      'the exit played before the dialog was removed',
      seen.exiting > 0 && seen.opacity < 1,
      `the content was exiting on ${seen.exiting} frame(s) of the open dialog, down to opacity ${seen.opacity}`,
    );
    const returned = await page
      .waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'opener')
      .then(
        () => true,
        () => false,
      );
    check(
      'focus is back on the opener',
      returned,
      'the opener had focus when the modal opened, and does not have it now',
    );
    const policy = await policyProblems(page, response, DOM_POLICY);
    check(
      'served under the ./dom policy, with no violation',
      policy.length === 0,
      policy.join(' | '),
    );
  } catch (error) {
    check('the page finished', false, String(error).split('\n')[0]);
  } finally {
    await context.close();
  }
  check('no console errors', errors.length === 0, errors.join(' | '));
  return result;
}

/**
 * The served page of the `dom` fixture: the markup a server sends for a closed `FlareTooltip`,
 * parsed by the browser under the `./dom` policy and then hydrated. A `style` attribute in such
 * markup is blocked, and hydration does not set it again, so the markup must carry none, and the
 * anchor must have its `inline-block` once the page has hydrated.
 *
 * @param {import('playwright').Browser} browser
 * @param {string} engine
 * @param {string} url
 * @returns {Promise<ServedPageResult>}
 */
async function runServedPage(browser, engine, url) {
  /** @type {ServedPageResult} */
  const result = { engine, page: 'served', checks: [] };
  const check = (name, ok, detail = '') =>
    result.checks.push({ name, ok, detail: ok ? '' : detail });
  /** @type {string[]} */
  const errors = [];
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(MODAL_TIMEOUT_MS);
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console error: ${message.text()}`);
    });
    page.on('pageerror', (error) => errors.push(`page error: ${error.message}`));
    await page.addInitScript(recordViolations);

    const response = await page.goto(`${url}?case=served`);
    await page.waitForFunction(() => Reflect.has(window, '__FLARE_SERVED__'));
    /** @type {{ html: string, repaired: string[] }} */
    const served = await page.evaluate(() => Reflect.get(window, '__FLARE_SERVED__'));
    check(
      'the served markup holds the anchor and the dialog, and no style attribute',
      served.html.includes('data-served-anchor') &&
        served.html.includes('<dialog') &&
        !/\sstyle=/.test(served.html),
      served.html,
    );
    check('hydration repaired nothing', served.repaired.length === 0, served.repaired.join(' | '));
    /** The `display` of each element ui-fx styles, read as `anchor dialog`. */
    const displays = () =>
      page.evaluate(() =>
        [
          document.querySelector('[data-served-anchor]')?.parentElement,
          document.querySelector('dialog[data-flare-modal]'),
        ]
          .map((el) => (el == null ? 'missing' : getComputedStyle(el).display))
          .join(' '),
      );
    const want = 'inline-block flex';
    // Polled from here: the styles are set in the render after the one that hydrates.
    const deadline = Date.now() + MODAL_TIMEOUT_MS;
    let seen = await displays();
    while (seen !== want && Date.now() < deadline) {
      await page.waitForTimeout(50);
      seen = await displays();
    }
    check(
      'once hydrated the anchor is inline-block, and the dialog the flex box of the modal',
      seen === want,
      `their displays are "${seen}"`,
    );
    const policy = await policyProblems(page, response, DOM_POLICY);
    check(
      'served under the ./dom policy, with no violation',
      policy.length === 0,
      policy.join(' | '),
    );
  } catch (error) {
    check('the page finished', false, String(error).split('\n')[0]);
  } finally {
    await context.close();
  }
  check('no console errors', errors.length === 0, errors.join(' | '));
  return result;
}

/**
 * The rest page of the `dom` fixture: a `FlareDiv` that has entered, and one a press was let go
 * on, has to be back on its own styles. An animation left on it, held at rest, gives it a
 * transform, and with that it is the containing block of its `position: fixed` child, which then
 * sits at the bottom of the `FlareDiv` and not of the viewport.
 *
 * @param {import('playwright').Browser} browser
 * @param {string} engine
 * @param {string} url
 * @returns {Promise<ServedPageResult>}
 */
async function runRestPage(browser, engine, url) {
  /** @type {ServedPageResult} */
  const result = { engine, page: 'rest', checks: [] };
  const check = (name, ok, detail = '') =>
    result.checks.push({ name, ok, detail: ok ? '' : detail });
  /** @type {string[]} */
  const errors = [];
  const viewport = { width: 1000, height: 900 };
  const context = await browser.newContext({ viewport, reducedMotion: 'no-preference' });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(MODAL_TIMEOUT_MS);
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console error: ${message.text()}`);
    });
    page.on('pageerror', (error) => errors.push(`page error: ${error.message}`));
    await page.addInitScript(recordViolations);

    const response = await page.goto(`${url}?case=rest`);
    /** What the wrapper and its fixed child are right now. */
    const read = () =>
      page.evaluate(() => {
        const wrapper = document.querySelector('[data-testid="rest-wrapper"]');
        const pinned = document.querySelector('[data-testid="rest-pinned"]');
        if (wrapper === null || pinned === null) throw new Error('the rest page is not mounted');
        const style = getComputedStyle(wrapper);
        const box = pinned.getBoundingClientRect();
        return {
          animations: wrapper.getAnimations().map((a) => a.playState),
          transform: style.transform,
          opacity: style.opacity,
          left: box.left,
          bottom: box.bottom,
        };
      });
    /** @param {string} when  @param {Awaited<ReturnType<typeof read>>} seen */
    const checkAtRest = (when, seen) => {
      check(
        `${when}, the FlareDiv has no animation`,
        seen.animations.length === 0,
        `it has ${seen.animations.length}: ${seen.animations.join(', ')}`,
      );
      check(
        `${when}, the FlareDiv has a computed transform of none, and its own opacity`,
        seen.transform === 'none' && seen.opacity === '1',
        `its transform is "${seen.transform}" and its opacity "${seen.opacity}"`,
      );
      check(
        `${when}, the fixed child is at the bottom left of the viewport`,
        Math.abs(seen.left) < 0.5 && Math.abs(seen.bottom - viewport.height) < 0.5,
        `its left is ${seen.left} and its bottom ${seen.bottom}, in a viewport ${viewport.height} high`,
      );
    };

    await page.waitForFunction(() => Reflect.get(window, '__FLARE_REST__') === true);
    checkAtRest('once entered', await read());

    const box = await page.getByTestId('rest-wrapper').boundingBox();
    if (box === null) throw new Error('the FlareDiv has no box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // The press has run in and is held.
    await page.waitForFunction(() => {
      const animations =
        document.querySelector('[data-testid="rest-wrapper"]')?.getAnimations() ?? [];
      return animations.length === 1 && animations[0].playState === 'finished';
    });
    const pressed = await read();
    check(
      'while pressed, the FlareDiv holds the press pose',
      pressed.transform !== 'none',
      `its transform is "${pressed.transform}"`,
    );
    await page.mouse.up();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="rest-wrapper"]')?.getAnimations().length === 0,
    );
    checkAtRest('once the press was let go', await read());

    const policy = await policyProblems(page, response, DOM_POLICY);
    check(
      'served under the ./dom policy, with no violation',
      policy.length === 0,
      policy.join(' | '),
    );
  } catch (error) {
    check('the page finished', false, String(error).split('\n')[0]);
  } finally {
    await context.close();
  }
  check('no console errors', errors.length === 0, errors.join(' | '));
  return result;
}

// The header of `dom/main.tsx` has a `z-index` of 5: a host given this one draws under it.
const STACK_UNDER = 1;
const STACK_PICTURES = 5;

/**
 * How many pixels of a screenshot are the blue of the fixtures' boxes, `#2a6df4`. Neither the
 * orange of the header, the white of the text nor the white edge of `dust` counts.
 *
 * @param {Buffer} png
 */
function bluePixels(png) {
  const { data, channels } = decodePng(png);
  let count = 0;
  for (let at = 0; at < data.length; at += channels) {
    if (data[at + 2] - data[at] > 80 && data[at + 2] - data[at + 1] > 60) count++;
  }
  return count;
}

/**
 * The stack page of the `dom` fixture: a `FlareButton` inside a header that is
 * `position: relative; z-index: 5` leaves with `dust`. The button is unmounted once the effect is
 * drawn, so any blue seen where it stood is the canvas, above the header. The page is loaded
 * twice: with the host's own `z-index` the blue has to be there, and with a `zIndex` under the
 * header's it must not be, which also shows that the pictures tell the two apart.
 *
 * @param {import('playwright').Browser} browser
 * @param {string} engine
 * @param {string} url
 * @returns {Promise<ServedPageResult>}
 */
async function runStackPage(browser, engine, url) {
  /** @type {ServedPageResult} */
  const result = { engine, page: 'stack', checks: [] };
  const check = (name, ok, detail = '') =>
    result.checks.push({ name, ok, detail: ok ? '' : detail });
  /** @type {string[]} */
  const errors = [];
  const context = await browser.newContext({
    viewport: { width: 1000, height: 900 },
    reducedMotion: 'no-preference',
    // Playwright adds an inline style to take a screenshot in WebKit, which the policy refuses.
    bypassCSP: true,
  });
  try {
    for (const zIndex of [null, STACK_UNDER]) {
      const page = await context.newPage();
      const host = zIndex === null ? 'the default z-index' : `zIndex ${zIndex}`;
      try {
        page.setDefaultTimeout(MODAL_TIMEOUT_MS);
        page.on('console', (message) => {
          if (message.type() === 'error') errors.push(`console error: ${message.text()}`);
        });
        page.on('pageerror', (error) => errors.push(`page error: ${error.message}`));

        const address = `${url}?case=stack&rasterizer=on${zIndex === null ? '' : `&z=${zIndex}`}`;
        await page.goto(address);
        const button = page.getByTestId('stack-button');
        await button.waitFor({ state: 'visible' });
        const clip = await button.boundingBox();
        if (clip === null) throw new Error('the FlareButton has no box');
        const whole = bluePixels(await page.screenshot({ clip }));

        const styles = await page.evaluate(() => {
          const header = getComputedStyle(document.querySelector('[data-testid="stack-header"]'));
          const canvases = [...document.querySelectorAll('canvas[data-flare-fx]')];
          return {
            header: `${header.position} ${header.zIndex}`,
            canvases: canvases.map((canvas) => getComputedStyle(canvas).zIndex),
          };
        });
        check(
          `with ${host}, the header is relative with a z-index of 5, and the one canvas is found by data-flare-fx with its z-index`,
          styles.header === 'relative 5' && styles.canvases.join() === String(zIndex ?? 2147483646),
          `the header is "${styles.header}", and the canvases found have z-index [${styles.canvases.join(', ')}]`,
        );

        await page.getByTestId('stack-remove').click();
        // A host that takes the button over hides it, and an exit unmounts it at that moment. A
        // live fallback animates the button itself.
        const state = await page
          .waitForFunction(() => {
            const el = document.querySelector('[data-testid="stack-button"]');
            if (!(el instanceof HTMLElement) || el.style.visibility === 'hidden') return 'drawn';
            return el.getAnimations().length > 0 ? 'fallback' : null;
          })
          .then((handle) => handle.jsonValue());
        check(
          `with ${host}, the dust exit is drawn on the canvas`,
          state === 'drawn',
          'the button left without a snapshot effect: it played its live fallback',
        );
        if (state !== 'drawn') continue;

        let most = 0;
        for (let i = 0; i < STACK_PICTURES; i++) {
          most = Math.max(most, bluePixels(await page.screenshot({ clip })));
        }
        const seen = `${most} of the button's ${whole} blue pixels were seen where it stood`;
        if (zIndex === null) {
          check(`with ${host}, the dust is seen above the header`, most > whole / 4, seen);
        } else {
          check(`with ${host}, the header covers the dust`, most === 0, seen);
        }
      } finally {
        await page.close();
      }
    }
  } catch (error) {
    check('the page finished', false, String(error).split('\n')[0]);
  } finally {
    await context.close();
  }
  check('no console errors', errors.length === 0, errors.join(' | '));
  return result;
}

// The `aria-label` the list of `dom/main.tsx` is given, and the columns of `dom/public/grid.css`.
const GRID_NAME = 'Projects';
const GRID_COLUMNS = 3;
const GRID_CARDS = 6;

/**
 * The grid page of the `dom` fixture: a `FlareList` whose container is given a class and an
 * `aria-label`, and no style. The list has to be found by its role and that name, and the class
 * alone has to lay its rows out as the grid of `dom/public/grid.css`.
 *
 * @param {import('playwright').Browser} browser
 * @param {string} engine
 * @param {string} url
 * @returns {Promise<ServedPageResult>}
 */
async function runGridPage(browser, engine, url) {
  /** @type {ServedPageResult} */
  const result = { engine, page: 'grid', checks: [] };
  const check = (name, ok, detail = '') =>
    result.checks.push({ name, ok, detail: ok ? '' : detail });
  /** @type {string[]} */
  const errors = [];
  const context = await browser.newContext({
    viewport: { width: 1000, height: 900 },
    reducedMotion: 'no-preference',
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(MODAL_TIMEOUT_MS);
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console error: ${message.text()}`);
    });
    page.on('pageerror', (error) => errors.push(`page error: ${error.message}`));
    await page.addInitScript(recordViolations);

    const response = await page.goto(`${url}?case=grid`);
    // By the test id, not the name: only the first check is about the name.
    await page.getByTestId('grid').waitFor({ state: 'attached' });
    const named = await page
      .getByRole('list', { name: GRID_NAME, exact: true })
      .waitFor({ state: 'visible', timeout: 3000 })
      .then(
        () => '',
        (error) => String(error).split('\n')[0],
      );
    check('the list is found by its role and name', named === '', named);

    const seen = await page.evaluate(() => {
      const list = document.querySelector('[data-testid="grid"]');
      if (list === null) throw new Error('the grid page is not mounted');
      const style = getComputedStyle(list);
      return {
        tag: list.tagName.toLowerCase(),
        className: list.className,
        inline: list.getAttribute('style'),
        label: list.getAttribute('aria-label'),
        display: style.display,
        columns: style.gridTemplateColumns.split(' ').length,
        rows: [...list.children].map((row) => {
          const box = row.getBoundingClientRect();
          return {
            tag: row.tagName.toLowerCase(),
            testId: row.getAttribute('data-testid'),
            card: row.getAttribute('data-card'),
            left: Math.round(box.left),
            top: Math.round(box.top),
          };
        }),
      };
    });
    check(
      'the container is a <ul> with the class and the aria-label, and no style attribute',
      seen.tag === 'ul' &&
        seen.className === 'card-grid' &&
        seen.label === GRID_NAME &&
        seen.inline === null,
      `it is a <${seen.tag}> with class "${seen.className}", aria-label "${seen.label}" and style "${seen.inline}"`,
    );
    check(
      `the class makes the container a grid of ${GRID_COLUMNS} columns`,
      seen.display === 'grid' && seen.columns === GRID_COLUMNS,
      `its display is "${seen.display}", with ${seen.columns} column(s)`,
    );
    check(
      `the rows are ${GRID_CARDS} <li>, each with what rowProps gave it`,
      seen.rows.length === GRID_CARDS &&
        seen.rows.every(
          (row) => row.tag === 'li' && row.testId === 'grid-row' && row.card !== null,
        ) &&
        new Set(seen.rows.map((row) => row.card)).size === GRID_CARDS,
      JSON.stringify(seen.rows),
    );
    // Row by row: a card is below the one a row before it, and right of the one a column before.
    const placed = seen.rows.every((row, i) => {
      const above = seen.rows[i - GRID_COLUMNS];
      const beside = i % GRID_COLUMNS === 0 ? undefined : seen.rows[i - 1];
      return (
        (above === undefined || (row.left === above.left && row.top > above.top)) &&
        (beside === undefined || (row.top === beside.top && row.left > beside.left))
      );
    });
    check(
      `the rows are laid out ${GRID_COLUMNS} to a line`,
      seen.rows.length === GRID_CARDS && placed,
      `their top left corners are ${seen.rows.map((row) => `(${row.left}, ${row.top})`).join(' ')}`,
    );

    const policy = await policyProblems(page, response, DOM_POLICY);
    check(
      'served under the ./dom policy, with no violation',
      policy.length === 0,
      policy.join(' | '),
    );
  } catch (error) {
    check('the page finished', false, String(error).split('\n')[0]);
  } finally {
    await context.close();
  }
  check('no console errors', errors.length === 0, errors.join(' | '));
  return result;
}

// What the toasts of `dom/main.tsx` say. The last one holds a button, whose text follows its own.
const TOAST_SAVED = 'Saved';
const TOAST_FAILED = 'Not saved';
const TOAST_KEPT = 'Deleted Undo';
// Past the exit of a toast, 0.25 s, and the moment between showing the two toasts that leave: a
// toast still there after this, when the one shown before it has left, was not dismissed.
const TOAST_SETTLE_MS = 800;

/**
 * The toast page of the `dom` fixture: both live regions have to be in the document before any
 * toast is shown, an assertive toast has to be written into the assertive one and any other into
 * the polite one, and a toast has to stay while focus is on the button inside it, past the moment
 * a toast of the same duration shown just before it has left, and leave once focus is elsewhere.
 *
 * The mouse only ever clicks the buttons at the top of the page, far from the toasts at the bottom:
 * no pointer is over a toast to keep it.
 *
 * @param {import('playwright').Browser} browser
 * @param {string} engine
 * @param {string} url
 * @returns {Promise<ServedPageResult>}
 */
async function runToastPage(browser, engine, url) {
  /** @type {ServedPageResult} */
  const result = { engine, page: 'toast', checks: [] };
  const check = (name, ok, detail = '') =>
    result.checks.push({ name, ok, detail: ok ? '' : detail });
  /** @type {string[]} */
  const errors = [];
  const context = await browser.newContext({
    viewport: { width: 1000, height: 900 },
    reducedMotion: 'no-preference',
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(MODAL_TIMEOUT_MS);
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console error: ${message.text()}`);
    });
    page.on('pageerror', (error) => errors.push(`page error: ${error.message}`));
    await page.addInitScript(recordViolations);

    const response = await page.goto(`${url}?case=toast`);
    /** The live regions in document order, and whether a toast is showing. */
    const read = () =>
      page.evaluate(() => ({
        regions: [...document.querySelectorAll('[data-flare-toast-region]')].map((region) => ({
          urgency: region.getAttribute('data-flare-toast-region'),
          role: region.getAttribute('role'),
          live: region.getAttribute('aria-live'),
          messages: [...region.children].map((message) => message.textContent ?? ''),
        })),
        stack: document.querySelector('[data-flare-toaster]') !== null,
      }));
    /** @param {Awaited<ReturnType<typeof read>>} seen @param {string} urgency */
    const messagesOf = (seen, urgency) =>
      seen.regions.find((region) => region.urgency === urgency)?.messages ?? null;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    await page.locator('[data-flare-toast-region="assertive"]').waitFor({ state: 'attached' });
    const before = await read();
    check(
      'a polite and an assertive live region are in the document before any toast, both empty',
      !before.stack &&
        same(before.regions, [
          { urgency: 'polite', role: 'status', live: 'polite', messages: [] },
          { urgency: 'assertive', role: 'alert', live: 'assertive', messages: [] },
        ]),
      JSON.stringify(before),
    );
    const byRole = {
      status: await page.getByRole('status').count(),
      alert: await page.getByRole('alert').count(),
    };
    check(
      'each region is found by its role, and nothing else in the page has it',
      byRole.status === 1 && byRole.alert === 1,
      JSON.stringify(byRole),
    );

    await page.getByTestId('show-failed').click();
    await page.locator('[data-flare-toast-region="assertive"] > *').waitFor({ state: 'attached' });
    const failed = await read();
    check(
      'an assertive toast is written into the assertive region, and not into the polite one',
      same(messagesOf(failed, 'assertive'), [TOAST_FAILED]) &&
        same(messagesOf(failed, 'polite'), []),
      JSON.stringify(failed.regions),
    );

    await page.getByTestId('show-saved').click();
    await page.locator('[data-flare-toast-region="polite"] > *').waitFor({ state: 'attached' });
    const saved = await read();
    check(
      'a toast that is not assertive is written into the polite region, and not into the other',
      same(messagesOf(saved, 'polite'), [TOAST_SAVED]) &&
        same(messagesOf(saved, 'assertive'), [TOAST_FAILED]),
      JSON.stringify(saved.regions),
    );

    // The toast that leaves first, so that it is the clock for the one focus is moved into. The
    // button of that one is focused directly: a click anywhere else would take focus out again.
    await page.getByTestId('show-timed').click();
    await page.getByTestId('show-kept').click();
    await page.getByTestId('toast-undo').focus();
    await page.getByTestId('toast-timed').waitFor({ state: 'detached' });
    await page.waitForTimeout(TOAST_SETTLE_MS);
    const kept = await page.evaluate(() => {
      const toast = document.querySelector('[data-testid="toast-kept"]');
      return {
        attached: toast !== null,
        exiting: toast?.closest('[aria-hidden="true"]') != null,
        focused: document.activeElement?.getAttribute('data-testid') ?? null,
      };
    });
    const regions = await read();
    check(
      'a toast with focus inside stays after one shown before it, for as long, has left',
      kept.attached && !kept.exiting && kept.focused === 'toast-undo',
      JSON.stringify(kept),
    );
    check(
      'its text is still in the polite region, and that of the toast that left is not',
      same(messagesOf(regions, 'polite'), [TOAST_SAVED, TOAST_KEPT]),
      JSON.stringify(regions.regions),
    );

    await page.getByTestId('show-kept').focus();
    const left = await page
      .getByTestId('toast-kept')
      .waitFor({ state: 'detached' })
      .then(
        () => '',
        (error) => String(error).split('\n')[0],
      );
    check('the toast leaves once focus has left it', left === '', left);

    const policy = await policyProblems(page, response, DOM_POLICY);
    check(
      'served under the ./dom policy, with no violation',
      policy.length === 0,
      policy.join(' | '),
    );
  } catch (error) {
    check('the page finished', false, String(error).split('\n')[0]);
  } finally {
    await context.close();
  }
  check('no console errors', errors.length === 0, errors.join(' | '));
  return result;
}

// How far down the lock page is scrolled before its modal opens.
const LOCK_SCROLL_Y = 400;
// Long enough for a scroll the wheel or a key started to have moved the page.
const LOCK_SETTLE_MS = 500;
// With focus on a button, as it is inside the modal, each of these scrolls a page that can scroll.
const LOCK_KEYS = ['PageDown', 'ArrowDown', 'End'];

/**
 * The lock page of the `dom` fixture: a page several viewports tall, scrolled down, whose modal
 * has `lockScroll`. Opening the modal has to leave the page and everything in it where it was, a
 * real wheel and the keyboard must not scroll the page behind it, and once Escape has closed it
 * the page has to be where and how it was, with the `style` attribute of its root element as it
 * was, and scroll again.
 *
 * The engine's scrollbar is measured and reported with the result. Where it takes up no space, as
 * an overlay scrollbar does not, that the lock keeps that space was not observed.
 *
 * @param {import('playwright').Browser} browser
 * @param {string} engine
 * @param {string} url
 * @param {boolean} [shown]  Whether the browser was launched with its scrollbars shown.
 * @returns {Promise<ServedPageResult>}
 */
async function runLockPage(browser, engine, url, shown = false) {
  /** @type {ServedPageResult} */
  const result = { engine, page: 'lock', checks: [] };
  const check = (name, ok, detail = '') =>
    result.checks.push({ name, ok, detail: ok ? '' : detail });
  /** @type {string[]} */
  const errors = [];
  const context = await browser.newContext({
    viewport: { width: 1000, height: 900 },
    reducedMotion: 'no-preference',
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(MODAL_TIMEOUT_MS);
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console error: ${message.text()}`);
    });
    page.on('pageerror', (error) => errors.push(`page error: ${error.message}`));
    await page.addInitScript(recordViolations);

    const response = await page.goto(`${url}?case=lock`);
    await page.getByTestId('opener').waitFor({ state: 'attached' });
    await page.evaluate((y) => window.scrollTo(0, y), LOCK_SCROLL_Y);

    /** Where the page is scrolled to, how wide it is, and where its two boxes are. */
    const read = () =>
      page.evaluate(() => {
        const boxOf = (id) => {
          const box = document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
          return box === undefined
            ? null
            : [box.left, box.top, box.width, box.height].map(Math.round);
        };
        return {
          scroll: [Math.round(window.scrollX), Math.round(window.scrollY)],
          // Not `clientWidth`: in Chromium that grows although the lock keeps the gutter.
          width: Math.round(document.documentElement.getBoundingClientRect().width),
          page: boxOf('lock-page'),
          corner: boxOf('lock-corner'),
        };
      });
    const rootStyle = () => page.evaluate(() => document.documentElement.getAttribute('style'));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const wheel = async () => {
      await page.mouse.move(500, 450);
      await page.mouse.wheel(0, 600);
    };
    const scrolledOn = () =>
      page
        .waitForFunction((y) => window.scrollY > y, LOCK_SCROLL_Y, { timeout: 3000 })
        .then(
          () => true,
          () => false,
        );

    const scrollbar = await page.evaluate(
      () => window.innerWidth - document.documentElement.clientWidth,
    );
    result.note = `the scrollbar takes up ${scrollbar} px${shown ? ', scrollbars shown' : ''}`;
    if (shown) {
      check(
        'the scrollbar takes up space, so there is space for the lock to keep',
        scrollbar > 0,
        `it takes up ${scrollbar} px`,
      );
    }
    const before = await read();
    const styleBefore = await rootStyle();
    check(
      `the page is scrolled to ${LOCK_SCROLL_Y} px before the modal opens`,
      before.scroll[1] === LOCK_SCROLL_Y && before.page !== null && before.corner !== null,
      JSON.stringify(before),
    );

    // Opened from the keyboard, as on the modal page. The opener is fixed: focusing it scrolls
    // nothing.
    await page.getByTestId('opener').focus();
    await page.keyboard.press('Enter');
    await page.locator('dialog[data-flare-modal]').waitFor({ state: 'attached' });
    await page.waitForFunction(() => {
      const dialog = document.querySelector('dialog[data-flare-modal]');
      const parts = [dialog?.firstElementChild, dialog?.querySelector('.modal-card')];
      return parts.every((part) => part?.getAnimations().every((a) => a.playState !== 'running'));
    });
    const opened = await read();
    check(
      'opening the modal leaves the scroll position, the width of the page and both boxes as they were',
      same(opened, before),
      `before ${JSON.stringify(before)}, open ${JSON.stringify(opened)}`,
    );

    await wheel();
    await page.waitForTimeout(LOCK_SETTLE_MS);
    const wheeled = await read();
    check(
      'the wheel does not scroll the page behind the open modal',
      same(wheeled.scroll, before.scroll),
      `it is at ${JSON.stringify(wheeled.scroll)}, from ${JSON.stringify(before.scroll)}`,
    );

    for (const key of LOCK_KEYS) {
      await page.keyboard.press(key);
      await page.waitForTimeout(LOCK_SETTLE_MS);
      const keyed = await read();
      check(
        `${key} does not scroll the page behind the open modal`,
        same(keyed.scroll, before.scroll),
        `it is at ${JSON.stringify(keyed.scroll)}, from ${JSON.stringify(before.scroll)}`,
      );
    }
    const stillOpen = await page.evaluate(
      () => document.querySelector('dialog[data-flare-modal]')?.open === true,
    );
    check('the modal is still open after the wheel and the keys', stillOpen);

    await page.keyboard.press('Escape');
    const closed = await page
      .waitForFunction(() => document.querySelector('dialog[data-flare-modal]') === null)
      .then(
        () => true,
        () => false,
      );
    check('Escape closes the modal', closed, 'the dialog is still in the document');
    const after = await read();
    const styleAfter = await rootStyle();
    check(
      'after closing, the scroll position, the width of the page and both boxes are as they were',
      same(after, before),
      `before ${JSON.stringify(before)}, after ${JSON.stringify(after)}`,
    );
    check(
      'after closing, the root element has the style attribute it had',
      styleAfter === styleBefore,
      `it was ${JSON.stringify(styleBefore)}, and is ${JSON.stringify(styleAfter)}`,
    );

    // The same wheel and the same key do scroll the page now: what stopped them was the lock.
    await wheel();
    check(
      'after closing, the wheel scrolls the page again',
      await scrolledOn(),
      `the page is still at ${LOCK_SCROLL_Y} px`,
    );
    await page.evaluate((y) => window.scrollTo(0, y), LOCK_SCROLL_Y);
    await page.waitForFunction((y) => Math.round(window.scrollY) === y, LOCK_SCROLL_Y);
    await page.keyboard.press('PageDown');
    check(
      'after closing, PageDown scrolls the page again',
      await scrolledOn(),
      `the page is still at ${LOCK_SCROLL_Y} px`,
    );

    const policy = await policyProblems(page, response, DOM_POLICY);
    check(
      'served under the ./dom policy, with no violation',
      policy.length === 0,
      policy.join(' | '),
    );
  } catch (error) {
    check('the page finished', false, String(error).split('\n')[0]);
  } finally {
    await context.close();
  }
  check('no console errors', errors.length === 0, errors.join(' | '));
  return result;
}

/**
 * @param {string} engine
 * @param {string | undefined} channel  A browser installed on the machine, in place of the build
 *   Playwright downloads.
 * @param {boolean} [scrollbars]  Chromium only: without the `--hide-scrollbars` Playwright adds.
 */
function launch(engine, channel, scrollbars = false) {
  return ENGINES[engine].launch({
    headless: true,
    args: LAUNCH_ARGS[engine],
    channel,
    ignoreDefaultArgs: scrollbars ? ['--hide-scrollbars'] : undefined,
  });
}

/** @param {PageResult} r */
function line(r) {
  const verdict = r.failures.length === 0 ? 'PASS' : 'FAIL';
  return (
    `${verdict}  ${r.engine.padEnd(8)} ${r.fixture.padEnd(3)} rasterizer=${r.rasterizer.padEnd(3)} ` +
    `runs ${r.passed}/${r.total}  snapshot runs on the overlay ${r.drawn}/${r.snapshots}  ` +
    `WebGL contexts ${r.webgl} for ${r.hosts} host(s) that drew  console errors ` +
    `${r.failures.filter((f) => f.startsWith('console error') || f.startsWith('page error')).length}`
  );
}

/** @param {import('./ssr/page.mjs').ServerPageResult} r */
function serverLine(r) {
  const failed = r.checks.filter((check) => !check.ok).length;
  return (
    `${failed === 0 ? 'PASS' : 'FAIL'}  ${r.engine.padEnd(8)} ${r.app.padEnd(5)} ${r.mode.padEnd(11)} ` +
    `checks ${r.checks.length - failed}/${r.checks.length}`
  );
}

/** @param {ModalPageResult} r */
function modalLine(r) {
  const failed = r.checks.filter((check) => !check.ok).length;
  return (
    `${failed === 0 ? 'PASS' : 'FAIL'}  ${r.engine.padEnd(8)} dom modal  ` +
    `checks ${r.checks.length - failed}/${r.checks.length}  ` +
    `the click of the drag landed on: ${r.dragClick}`
  );
}

/** @param {ServedPageResult} r */
function servedLine(r) {
  const failed = r.checks.filter((check) => !check.ok).length;
  return (
    `${failed === 0 ? 'PASS' : 'FAIL'}  ${r.engine.padEnd(8)} dom ${r.page.padEnd(6)}  ` +
    `checks ${r.checks.length - failed}/${r.checks.length}` +
    (r.note === undefined ? '' : `  ${r.note}`)
  );
}

async function main() {
  const asked = process.argv.slice(2);
  const named = (known) => {
    const chosen = known.filter((name) => asked.includes(name));
    return chosen.length > 0 ? chosen : null;
  };
  const known = [...Object.keys(ENGINES), ...FIXTURES, ...SERVER_APPS];
  for (const name of asked) {
    if (!known.includes(name)) throw new Error(`unknown engine or fixture "${name}"`);
  }
  const engines = named(Object.keys(ENGINES)) ?? Object.keys(ENGINES);
  const allFixtures = named([...FIXTURES, ...SERVER_APPS]) === null;
  const fixtures = allFixtures ? FIXTURES : (named(FIXTURES) ?? []);
  const serverApps = allFixtures ? SERVER_APPS : (named(SERVER_APPS) ?? []);

  /** @type {Record<string, import('vite').ViteDevServer>} */
  const servers = {};
  /** @type {PageResult[]} */
  const results = [];
  /** @type {{ engine: string, version: string | null, error: string | null }[]} */
  const launches = [];
  /** @type {import('./ssr/page.mjs').ServerPageResult[]} */
  const serverResults = [];
  /** @type {ModalPageResult[]} */
  const modalResults = [];
  /** @type {ServedPageResult[]} */
  const servedResults = [];
  /** @type {import('./ssr/apps.mjs').RunningApp[]} */
  const running = [];
  /** @type {Awaited<ReturnType<typeof prepareServerApps>> | null} */
  let install = null;

  try {
    if (serverApps.length > 0) {
      console.log(`installing and building the server-rendered fixtures: ${serverApps.join(', ')}`);
      install = await prepareServerApps(serverApps);
      for (const app of serverApps) {
        for (const mode of SERVER_MODES) running.push(await serveApp(install.dir, app, mode));
      }
    }
    for (const fixture of fixtures) {
      const server = await createServer(serverConfig(fixture));
      await server.listen();
      servers[fixture] = server;
    }

    for (const engine of engines) {
      let browser;
      let channel;
      let build = "Playwright's build";
      try {
        browser = await launch(engine, undefined);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.log(`\n${engine}: did not launch\n${message}`);
        // Never a download: only a Chrome the machine already has.
        if (engine === 'chromium') {
          try {
            browser = await launch(engine, 'chrome');
            channel = 'chrome';
            build = 'the system Google Chrome, as Playwright has no Chromium here';
          } catch (second) {
            console.log(`chromium: no system Google Chrome either\n${String(second)}`);
          }
        }
        if (browser === undefined) {
          launches.push({ engine, version: null, error: message });
          continue;
        }
      }
      launches.push({ engine, version: `${browser.version()} (${build})`, error: null });
      console.log(`\n${engine} ${browser.version()} (${build}): launched`);
      try {
        for (const app of running) {
          const result = await runServerPage(browser, engine, app);
          serverResults.push(result);
          console.log(serverLine(result));
        }
        for (const fixture of fixtures) {
          const url = servers[fixture]?.resolvedUrls?.local[0];
          if (url === undefined) throw new Error(`the ${fixture} server has no URL`);
          if (fixture === 'dom') {
            const result = await runModalPage(browser, engine, url);
            modalResults.push(result);
            console.log(modalLine(result));
            const served = await runServedPage(browser, engine, url);
            servedResults.push(served);
            console.log(servedLine(served));
            const rest = await runRestPage(browser, engine, url);
            servedResults.push(rest);
            console.log(servedLine(rest));
            const stack = await runStackPage(browser, engine, url);
            servedResults.push(stack);
            console.log(servedLine(stack));
            const grid = await runGridPage(browser, engine, url);
            servedResults.push(grid);
            console.log(servedLine(grid));
            const toast = await runToastPage(browser, engine, url);
            servedResults.push(toast);
            console.log(servedLine(toast));
            const lock = await runLockPage(browser, engine, url);
            servedResults.push(lock);
            console.log(servedLine(lock));
            if (engine === 'chromium') {
              const withScrollbars = await launch(engine, channel, true);
              try {
                const shown = await runLockPage(withScrollbars, engine, url, true);
                servedResults.push(shown);
                console.log(servedLine(shown));
              } finally {
                await withScrollbars.close();
              }
            }
          }
          for (const rasterizer of RASTERIZER) {
            const result = await runPage(browser, engine, fixture, url, rasterizer);
            results.push(result);
            console.log(line(result));
          }
        }
      } finally {
        await browser.close();
      }
    }
  } finally {
    await Promise.all(Object.values(servers).map((server) => server.close()));
    for (const app of running) app.stop();
    install?.remove();
  }

  console.log('\n== summary ==');
  for (const launch of launches) {
    console.log(
      launch.error === null
        ? `${launch.engine} ${launch.version}: launched`
        : `${launch.engine}: NOT LAUNCHED, nothing observed (${launch.error.split('\n')[0]})`,
    );
  }
  for (const result of serverResults) console.log(serverLine(result));
  for (const result of modalResults) console.log(modalLine(result));
  for (const result of servedResults) console.log(servedLine(result));
  for (const result of results) console.log(line(result));

  const withFallbacks = results.filter((r) => r.rasterizer === 'on' && r.fellBack.length > 0);
  if (withFallbacks.length > 0) {
    console.log('\n== snapshot runs that played their live fallback with a rasterizer set ==');
    for (const r of withFallbacks) {
      /** @type {Map<string, Set<string>>} */
      const byComponent = new Map();
      for (const run of r.fellBack) {
        const presets = byComponent.get(run.component) ?? new Set();
        byComponent.set(run.component, presets.add(`${run.preset} ${run.run}`));
      }
      for (const [component, presets] of byComponent) {
        console.log(`${r.engine} ${r.fixture} ${component}: ${[...presets].join(', ')}`);
      }
    }
  }
  const warnings = new Set(results.flatMap((r) => r.warnings.map((w) => `${r.engine}: ${w}`)));
  if (warnings.size > 0) {
    console.log('\n== console warnings (not failures) ==');
    for (const warning of warnings) console.log(warning);
  }

  const pages = results.length + serverResults.length + modalResults.length + servedResults.length;
  const failed = results.filter((r) => r.failures.length > 0);
  const serverFailed = serverResults.filter((r) => r.checks.some((check) => !check.ok));
  const modalFailed = modalResults.filter((r) => r.checks.some((check) => !check.ok));
  const servedFailed = servedResults.filter((r) => r.checks.some((check) => !check.ok));
  const failures = failed.length + serverFailed.length + modalFailed.length + servedFailed.length;
  if (failures > 0) {
    console.log(`\n${failures} of ${pages} page(s) FAILED`);
    for (const r of servedFailed) {
      console.log(`\n${r.engine} dom ${r.page}`);
      for (const { name, ok, detail } of r.checks) if (!ok) console.log(`  ${name}: ${detail}`);
    }
    for (const r of modalFailed) {
      console.log(`\n${r.engine} dom modal`);
      for (const { name, ok, detail } of r.checks) if (!ok) console.log(`  ${name}: ${detail}`);
    }
    for (const r of serverFailed) {
      console.log(`\n${r.engine} ${r.app} ${r.mode}`);
      for (const { name, ok, detail } of r.checks) if (!ok) console.log(`  ${name}: ${detail}`);
    }
    for (const r of failed) {
      console.log(`\n${r.engine} ${r.fixture} rasterizer=${r.rasterizer}`);
      for (const failure of r.failures) console.log(`  ${failure}`);
    }
    return 1;
  }
  const missing = launches.filter((launch) => launch.error !== null);
  if (missing.length > 0) {
    console.log(
      `\n${pages} page(s) passed, but ${missing.map((l) => l.engine).join(', ')} did not launch: no result for them.`,
    );
    return 2;
  }
  console.log(`\nall ${pages} page(s) passed in ${launches.length} engine(s)`);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
