/**
 * What one browser sees of a server-rendered app: whether the page hydrates without React having
 * to repair it, whether what the server rendered stays put while it does, and whether ui-fx still
 * animates what comes later.
 */

/** @typedef {{ name: string, ok: boolean, detail: string }} Check */
/** @typedef {{ engine: string, app: string, mode: string, checks: Check[] }} ServerPageResult */

// The first load of a development server compiles the page.
const READY_TIMEOUT_MS = 60_000;
const ACTION_TIMEOUT_MS = 10_000;
// Past the longest enter of the fixtures with its stagger, 0.7 s.
const SETTLE_MS = 1200;

// The toast `shared/cases.tsx` sends as it loads.
const EARLY_TOAST = 'A toast sent before the toaster hydrated';

// The roots on the index page of each app. The second list hydrates once it is scrolled to.
const ROOTS = {
  next: { first: ['Main', 'Toasts'], scrolled: [] },
  astro: { first: ['Load', 'Idle', 'Only'], scrolled: ['Visible', 'Toasts'] },
};

/**
 * Runs in the page before any script of its own. It records the name of every element that is
 * animated, and on each frame how far every named element is from its place.
 */
function record() {
  const log = { animated: [], seen: {} };
  Reflect.set(window, '__FLARE_SSR__', log);
  const nameOf = (el) => {
    const own = el.getAttribute('data-server') ?? el.getAttribute('data-client');
    // A list row has no attributes of its own: its content carries the name.
    return own ?? el.querySelector(':scope > [data-server-row]')?.getAttribute('data-server-row');
  };
  const { animate } = Element.prototype;
  Element.prototype.animate = function recorded(keyframes, options) {
    const name = nameOf(this);
    const duration = typeof options === 'object' ? options?.duration : options;
    if (name != null && Number(duration) > 0) log.animated.push(name);
    return animate.call(this, keyframes, options);
  };
  const sample = () => {
    for (const marked of document.querySelectorAll('[data-server], [data-server-row]')) {
      const el = marked.hasAttribute('data-server') ? marked : marked.parentElement;
      const name = nameOf(el);
      const style = getComputedStyle(el);
      const matrix = new DOMMatrix(style.transform === 'none' ? '' : style.transform);
      const opacity = style.visibility === 'hidden' ? 0 : Number(style.opacity);
      log.seen[name] ??= { opacity: 1, shift: 0 };
      const seen = log.seen[name];
      seen.opacity = Math.min(seen.opacity, opacity);
      seen.shift = Math.max(seen.shift, Math.abs(matrix.m41), Math.abs(matrix.m42));
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}

/** Open `url` in a page of its own, with what it logs kept. */
async function open(browser, url) {
  const context = await browser.newContext({
    viewport: { width: 900, height: 800 },
    reducedMotion: 'no-preference',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(ACTION_TIMEOUT_MS);
  /** @type {Set<string>} */
  const problems = new Set();
  page.on('console', (message) => {
    const text = message.text();
    const repaired = message.type() === 'warning' && /hydrat|did not match/i.test(text);
    if (message.type() === 'error' || repaired) problems.add(`${message.type()}: ${text}`);
  });
  page.on('pageerror', (error) => problems.add(`page error: ${error.message}`));
  await page.addInitScript(record);
  const response = await page.goto(url, { timeout: READY_TIMEOUT_MS });
  return { context, page, problems, html: (await response?.text()) ?? '' };
}

/** Wait until every root named has hydrated or mounted. */
const ready = (page, names) =>
  page.waitForFunction(
    (all) => all.every((name) => `ready${name}` in document.documentElement.dataset),
    names,
    { timeout: READY_TIMEOUT_MS },
  );

const animated = (page, name) =>
  page.waitForFunction((asked) => {
    const log = Reflect.get(window, '__FLARE_SSR__');
    return log.animated.includes(asked);
  }, name);

const list = (problems) =>
  [...problems].map((problem) => problem.replace(/\s+/g, ' ').slice(0, 500)).join(' | ');

/**
 * @param {import('playwright').Browser} browser
 * @param {string} engine
 * @param {import('./apps.mjs').RunningApp} running
 * @returns {Promise<ServerPageResult>}
 */
export async function runServerPage(browser, engine, running) {
  const { app, mode, url } = running;
  /** @type {Check[]} */
  const checks = [];
  const check = (name, ok, detail = '') => checks.push({ name, ok, detail: ok ? '' : detail });
  /** A check that passes when `wait` resolves. */
  const passes = (name, wait) =>
    wait.then(
      () => check(name, true),
      (error) => check(name, false, String(error).split('\n')[0]),
    );

  const opened = [];
  try {
    const index = await open(browser, url);
    opened.push(index);
    const { page, problems, html } = index;
    const { first, scrolled } = ROOTS[app];
    await ready(page, first);
    if (scrolled.length > 0) {
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      await ready(page, scrolled);
    }
    await page.waitForTimeout(SETTLE_MS);

    /** @type {{ animated: string[], seen: Record<string, { opacity: number, shift: number }> }} */
    const log = await page.evaluate(() => Reflect.get(window, '__FLARE_SSR__'));
    const served = [...html.matchAll(/data-server(?:-row)?="([^"]+)"/g)].map((match) => match[1]);
    const unseen = served.filter((name) => log.seen[name] === undefined);
    check(
      'the server rendered the content, and the page showed it',
      served.length >= 4 && unseen.length === 0,
      `served ${served.join(' ') || 'nothing'}, never seen ${unseen.join(' ') || 'none'}`,
    );
    const replayed = [...new Set(log.animated)].filter((name) => served.includes(name));
    check('no enter replayed on served content', replayed.length === 0, replayed.join(' '));
    const moved = Object.entries(log.seen)
      .filter(([, seen]) => seen.opacity < 1 || seen.shift > 0.5)
      .map(([name, seen]) => `${name} opacity ${seen.opacity} shift ${seen.shift}px`);
    check('served content was never hidden or moved', moved.length === 0, moved.join(', '));

    const toaster = page.locator('body > [data-flare-toaster]');
    const overlays = await toaster.count();
    check('the overlay is not in the served page', !html.includes('data-flare-toaster'));
    check('the overlay is in the body after hydration', overlays === 1, `${overlays} overlays`);
    await passes(
      'a toast sent before hydration shows',
      toaster.getByText(EARLY_TOAST).waitFor({ state: 'visible' }),
    );

    if (app === 'astro') await passes('a client:only island enters', animated(page, 'Only-card'));
    await page.evaluate(() => scrollTo(0, 0));
    await page.getByTestId(`${first[0]}-add`).click();
    await passes('an element mounted after hydration enters', animated(page, `${first[0]}-late`));
    const leaving = page.getByTestId(`${first[0]}-leave`);
    await leaving.click();
    await passes('served content exits', leaving.waitFor({ state: 'detached' }));
    if (app === 'next') {
      await page.getByTestId('navigate').click();
      await passes('a page reached by navigation enters', animated(page, 'navigated'));
    }
    check('no console error or hydration warning', problems.size === 0, list(problems));

    const modal = await open(browser, `${url}/modal`);
    opened.push(modal);
    await ready(modal.page, ['Modal']);
    const dialog = modal.page.getByTestId('Modal-dialog');
    await passes('a modal open from the first render shows', dialog.waitFor({ state: 'visible' }));
    await modal.page.waitForTimeout(SETTLE_MS);
    check('no console error on the modal page', modal.problems.size === 0, list(modal.problems));

    // Without scripts the page stays as the server sent it, as it is until it hydrates. A real
    // click: Playwright refuses it while another element would receive it.
    const unhydrated = await browser.newContext({
      viewport: { width: 900, height: 800 },
      javaScriptEnabled: false,
    });
    opened.push({ context: unhydrated });
    const plain = await unhydrated.newPage();
    plain.setDefaultTimeout(ACTION_TIMEOUT_MS);
    await plain.goto(`${url}/modal`, { timeout: READY_TIMEOUT_MS });
    const behind = plain.getByTestId('Modal-behind');
    await passes(
      'the served modal does not cover the page before it hydrates',
      behind.click().then(async () => {
        if (!(await behind.isChecked())) throw new Error('the click did not tick the checkbox');
      }),
    );
  } catch (error) {
    check('the run finished', false, String(error));
  } finally {
    for (const { context } of opened) await context.close();
  }
  return { engine, app, mode, checks };
}
