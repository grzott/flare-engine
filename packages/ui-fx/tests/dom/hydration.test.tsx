import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, type ReactNode, StrictMode, useState } from 'react';
import { fade, slide } from '../../src/core/presets';
import type { ToastStore } from '../../src/runtime/toast-store';
import { expectSameNode, installDom } from '../support/dom';
import { find, finishAnimations } from '../support/dom-harness';
import { installFakeAnimate } from '../support/fake-animate';
import { staticReducedMotion } from '../support/fakes';

installDom();
const waapi = installFakeAnimate();

const {
  createToastStore,
  FlareDiv,
  FlareList,
  FlareModal,
  FlareProvider,
  FlareToaster,
  FlareTooltip,
} = await import('../../src/dom');
const { renderToString } = await import('react-dom/server');
const { hydrateRoot } = await import('react-dom/client');

const enter = slide({ from: 'bottom' });
const motion = staticReducedMotion(false);
const HELLO = 'Hello';

interface Hydrated {
  container: HTMLElement;
  /** What the server sent. */
  html: string;
  /** What React recovered from: a mismatch between the two renders. */
  errors: string[];
}

const unmounts: (() => void)[] = [];

/** Renders `el` where there is no `document`, as on a server. */
const renderOnServer = (el: ReactNode): string => {
  const own = Object.getOwnPropertyDescriptor(globalThis, 'document')!;
  Reflect.deleteProperty(globalThis, 'document');
  try {
    return renderToString(el);
  } finally {
    Object.defineProperty(globalThis, 'document', own);
  }
};

/** Puts the server's markup for `el` in the page, runs `before`, then hydrates it. */
const hydrate = (el: ReactNode, before?: () => void): Hydrated => {
  const html = renderOnServer(el);
  const container = document.createElement('div');
  container.innerHTML = html;
  document.body.appendChild(container);
  before?.();
  const errors: string[] = [];
  act(() => {
    const root = hydrateRoot(container, el, {
      onRecoverableError: (error) => errors.push(String(error)),
    });
    unmounts.push(() => {
      root.unmount();
      container.remove();
    });
  });
  return { container, html, errors };
};

const click = (node: Element): void => {
  act(() => {
    node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
};

beforeEach(() => {
  waapi.reset();
});

afterEach(() => {
  act(() => {
    for (const unmount of unmounts.splice(0)) unmount();
  });
});

test('an element the server rendered does not play its enter when it hydrates', () => {
  const onEntered = mock(() => {});
  const onFx = mock(() => {});
  const r = hydrate(
    <FlareProvider reducedMotion={motion}>
      <FlareDiv data-testid="card" enter={enter} onEntered={onEntered} onFx={onFx} />
    </FlareProvider>,
  );
  expect(r.html).toContain('data-testid="card"');
  expect(r.errors).toEqual([]);
  expect(waapi.animations.length).toBe(0);
  expect(onEntered).not.toHaveBeenCalled();
  expect(onFx).not.toHaveBeenCalled();
});

test('nor in StrictMode, which runs the mount effects twice', () => {
  hydrate(
    <StrictMode>
      <FlareProvider reducedMotion={motion}>
        <FlareDiv enter={enter} />
      </FlareProvider>
    </StrictMode>,
  );
  expect(waapi.animations.length).toBe(0);
});

test('an element mounted after the page has hydrated plays its enter', () => {
  function App(): ReactNode {
    const [added, setAdded] = useState(false);
    return (
      <FlareProvider reducedMotion={motion}>
        <button type="button" data-testid="add" onClick={() => setAdded(true)} />
        {added ? <FlareDiv data-testid="late" enter={enter} /> : null}
      </FlareProvider>
    );
  }
  const r = hydrate(<App />);
  click(find({ ...r, rerender() {}, unmount() {} }, 'add')!);
  const late = r.container.querySelector('[data-testid="late"]');
  expect(waapi.liveOn(late).length).toBe(2);
});

test('a hydrated element plays its exit', async () => {
  const onExited = mock((_finished: boolean) => {});
  const r = hydrate(
    <FlareProvider reducedMotion={motion}>
      <FlareDiv data-testid="card" enter={enter} exit={fade()} exitOn="press" onExited={onExited} />
    </FlareProvider>,
  );
  click(r.container.querySelector('[data-testid="card"]')!);
  expect(waapi.animations.length).toBe(2);
  await finishAnimations(waapi.animations);
  expect(onExited.mock.calls).toEqual([[true]]);
  expectSameNode(r.container.querySelector('[data-testid="card"]'), null);
});

test('an enter that follows a progress is applied to a hydrated element', () => {
  // It is a pose for a scroll position, not an entrance that would play a second time.
  hydrate(
    <FlareProvider reducedMotion={motion}>
      <FlareDiv enter={enter} progress={{ value: 0.5 }} />
    </FlareProvider>,
  );
  expect(waapi.animations.length).toBe(2);
});

test('the rows of a list the server rendered do not enter, whatever animateInitial says', () => {
  const r = hydrate(
    <FlareProvider reducedMotion={motion}>
      <FlareList
        items={['a', 'b']}
        keyOf={(id) => id}
        render={(id) => id}
        enter={enter}
        stagger={0.1}
        animateInitial
      />
    </FlareProvider>,
  );
  expect(r.container.querySelectorAll('li').length).toBe(2);
  expect(waapi.animations.length).toBe(0);
});

const toaster = (store: ToastStore): ReactNode => (
  <FlareProvider reducedMotion={motion}>
    <hr />
    <FlareToaster store={store} />
  </FlareProvider>
);

test('a toast sent before the toaster hydrates shows after it, and enters', () => {
  const store = createToastStore();
  const r = hydrate(toaster(store), () => store.show('Saved', { id: 'saved' }));
  expect(r.errors).toEqual([]);
  expect(r.html).not.toContain('data-flare-toaster');
  const stack = document.body.querySelector('[data-flare-toaster]')!;
  expectSameNode(stack.parentElement, document.body);
  expect(stack.textContent).toBe('Saved');
  expect(waapi.liveOn(stack.firstElementChild).length).toBe(2);
});

test('a toast in the store on the server too is left out of the page it sends', () => {
  const store = createToastStore();
  store.show('Saved', { id: 'saved' });
  const r = hydrate(toaster(store));
  expect(r.html).not.toContain('Saved');
  expect(r.errors).toEqual([]);
  expect(document.body.querySelector('[data-flare-toaster]')!.textContent).toBe('Saved');
});

test('a toaster without a provider waits for hydration as well', async () => {
  const { FlareContext } = await import('../../src/runtime/provider-context');
  const { createTestContext } = await import('../support/fakes');
  const store = createToastStore();
  const r = hydrate(
    <FlareContext.Provider value={{ ...createTestContext(), overlay: null }}>
      <hr />
      <FlareToaster store={store} />
    </FlareContext.Provider>,
    () => store.show('Saved', { id: 'saved' }),
  );
  expect(r.errors).toEqual([]);
  expect(document.body.querySelector('[data-flare-toaster]')!.textContent).toBe('Saved');
});

// A policy without `'unsafe-inline'` blocks a `style` attribute in markup, and hydration does not
// set it again: what the server sends must not need one.
test('nothing a server renders carries a style attribute of its own', () => {
  const store = createToastStore();
  store.show('Saved', { id: 'saved' });
  const html = renderOnServer(
    <FlareProvider reducedMotion={motion}>
      <FlareDiv enter={enter} exit={fade()} press={fade()} holdSpace />
      <FlareList items={['a']} keyOf={(id) => id} render={(id) => id} enter={enter} />
      <FlareTooltip content={HELLO}>
        <button type="button" />
      </FlareTooltip>
      <FlareModal visible onClose={() => {}}>
        {HELLO}
      </FlareModal>
      <FlareToaster store={store} />
    </FlareProvider>,
  );
  expect(html).toContain('<button');
  expect(html).not.toContain('style=');
});

test('the anchor of a tooltip the server rendered is styled once it has hydrated', () => {
  const r = hydrate(
    <FlareProvider reducedMotion={motion}>
      <FlareTooltip content={HELLO}>
        <button type="button" />
      </FlareTooltip>
    </FlareProvider>,
  );
  expect(r.html).toContain('<span data-flare-tooltip-anchor="">');
  expect(r.errors).toEqual([]);
  const anchor = r.container.querySelector<HTMLElement>('[data-flare-tooltip-anchor]')!;
  expect(anchor.style.display).toBe('inline-block');
});

test('the style sheet gives the anchor the same display, from the first byte', () => {
  const css = readFileSync(join(import.meta.dir, '..', '..', 'src', 'dom.css'), 'utf8');
  expect(css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, '')).toBe(
    '[data-flare-tooltip-anchor]{display:inline-block;}',
  );
  expect(Buffer.byteLength(css)).toBeLessThan(1024);
});

test('a modal open from the first render shows its content once the page has hydrated', () => {
  const r = hydrate(
    <FlareProvider reducedMotion={motion}>
      <FlareModal visible onClose={() => {}}>
        <span data-testid="dialog">{HELLO}</span>
      </FlareModal>
    </FlareProvider>,
  );
  expect(r.html).not.toContain(HELLO);
  expect(r.errors).toEqual([]);
  expect(r.container.querySelector('[data-testid="dialog"]')!.textContent).toBe(HELLO);
  // The dialog is in the served page, empty and without the style it is given here.
  expect(r.html).toBe('<dialog data-flare-modal=""></dialog>');
  expect(r.container.querySelector('dialog')!.style.display).toBe('flex');
  // The content and the backdrop: the server rendered neither, so both enter.
  expect(new Set(waapi.animations.map((a) => a.target)).size).toBe(2);
});

test('a visible modal is served as a closed dialog with no style, and laid out once hydrated', () => {
  const r = hydrate(
    <FlareProvider reducedMotion={motion}>
      <FlareModal visible onClose={() => {}}>
        {HELLO}
      </FlareModal>
    </FlareProvider>,
  );
  // An inline `display` would override the `display: none` of a dialog that is not open, and the
  // box would cover the page until it hydrates.
  const served = /<dialog\b[^>]*>/.exec(r.html)?.[0] ?? '';
  expect(served).toContain('data-flare-modal');
  expect(served).not.toContain('style');
  expect(served).not.toMatch(/\sopen\b/);
  expect(r.errors).toEqual([]);
  const dialog = r.container.querySelector('dialog')!;
  expect(dialog.open).toBe(true);
  expect(dialog.style.display).toBe('flex');
  expect(dialog.style.position).toBe('fixed');
});
