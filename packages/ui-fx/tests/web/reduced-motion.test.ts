import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { A11yManager } from '@flare-engine/a11y';
import { exitA11yProps, moveFocusOff, webReducedMotionSource } from '../../src/web/reduced-motion';
import { expectSameNode, installDom } from '../support/dom';

// The cases with no window are in reduced-motion.ssr.test.ts, which registers no DOM.
installDom();

const ownMatchMedia: unknown = Reflect.get(globalThis, 'matchMedia');

afterEach(() => {
  Reflect.set(globalThis, 'matchMedia', ownMatchMedia);
});

interface FakeMedia {
  matches: boolean;
  /** The query of every `matchMedia` call. */
  queries: string[];
  listeners: Set<(e: { matches: boolean }) => void>;
  emit(matches: boolean): void;
}

/** Replaces `globalThis.matchMedia` with one list that tests drive by hand. */
const installMatchMedia = (matches: boolean): FakeMedia => {
  const media: FakeMedia = {
    matches,
    queries: [],
    listeners: new Set(),
    emit(next) {
      media.matches = next;
      for (const listener of media.listeners) listener({ matches: next });
    },
  };
  const list = {
    get matches() {
      return media.matches;
    },
    addEventListener(type: string, listener: (e: { matches: boolean }) => void) {
      if (type === 'change') media.listeners.add(listener);
    },
    removeEventListener(_type: string, listener: (e: { matches: boolean }) => void) {
      media.listeners.delete(listener);
    },
  };
  Reflect.set(globalThis, 'matchMedia', (query: string) => {
    media.queries.push(query);
    return list;
  });
  return media;
};

describe('webReducedMotionSource', () => {
  test('matchMedia is called lazily, once, on the first get', () => {
    const media = installMatchMedia(true);
    const source = webReducedMotionSource();
    expect(media.queries).toEqual([]);

    expect(source.get()).toBe(true);
    expect(source.get()).toBe(true);
    source.subscribe(() => {});
    expect(media.queries).toEqual(['(prefers-reduced-motion: reduce)']);
  });

  test('matchMedia is called on the first subscribe', () => {
    const media = installMatchMedia(false);
    const source = webReducedMotionSource();
    const heard: boolean[] = [];
    source.subscribe((v) => heard.push(v));
    expect(media.queries).toHaveLength(1);
    // The first read is not a change.
    expect(heard).toEqual([]);
  });

  test('a change event updates get() and subscribers', () => {
    const media = installMatchMedia(false);
    const source = webReducedMotionSource();
    const first: boolean[] = [];
    const second: boolean[] = [];
    source.subscribe((v) => first.push(v));
    const unsubscribe = source.subscribe((v) => second.push(v));

    media.emit(true);
    expect(source.get()).toBe(true);
    unsubscribe();
    media.emit(false);
    expect(source.get()).toBe(false);
    expect(first).toEqual([true, false]);
    expect(second).toEqual([true]);
  });

  test('the first read and every change reach the manager', () => {
    const media = installMatchMedia(true);
    const manager = new A11yManager();
    const setReducedMotion = spyOn(manager, 'setReducedMotion');
    const source = webReducedMotionSource(manager);
    expect(setReducedMotion).not.toHaveBeenCalled();

    source.get();
    expect(manager.reducedMotion).toBe(true);

    media.emit(false);
    expect(setReducedMotion).toHaveBeenLastCalledWith(false);
    expect(manager.reducedMotion).toBe(false);
  });
});

describe('exitA11yProps', () => {
  test('an exiting element gets aria-hidden', () => {
    expect(exitA11yProps(true)).toEqual({ 'aria-hidden': true });
  });

  test('an element that is not exiting gets no props', () => {
    expect(exitA11yProps(false)).toEqual({});
  });

  // It is called on every render.
  test('each answer is the same object on every call', () => {
    expect(exitA11yProps(true)).toBe(exitA11yProps(true));
    expect(exitA11yProps(false)).toBe(exitA11yProps(false));
  });
});

describe('moveFocusOff', () => {
  const mounted: HTMLElement[] = [];

  const mount = (html: string): HTMLElement => {
    const root = document.createElement('div');
    root.innerHTML = html;
    document.body.appendChild(root);
    mounted.push(root);
    return root;
  };

  const focus = (root: HTMLElement, selector: string): HTMLElement => {
    const el = root.querySelector<HTMLElement>(selector)!;
    el.focus();
    expectSameNode(document.activeElement, el);
    return el;
  };

  afterEach(() => {
    for (const root of mounted.splice(0)) root.remove();
  });

  test('focus goes to the next focusable sibling, past ones that take none', () => {
    const root = mount(
      '<button id="a">a</button><span>text</span><button disabled>off</button><button id="b">b</button>',
    );
    const a = focus(root, '#a');

    moveFocusOff(a);
    expectSameNode(document.activeElement, root.querySelector('#b'));
  });

  test('a focused descendant counts, and a sibling may hold the focusable', () => {
    const root = mount(
      '<div id="row-a"><button id="a">a</button></div><div id="row-b"><a id="b" href="#b">b</a></div>',
    );
    focus(root, '#a');

    moveFocusOff(root.querySelector('#row-a')!);
    expectSameNode(document.activeElement, root.querySelector('#b'));
  });

  test('a sibling that is itself leaving is skipped', () => {
    const root = mount(
      '<button id="a">a</button><button id="b" aria-hidden="true">b</button><button id="c">c</button>',
    );
    const a = focus(root, '#a');

    moveFocusOff(a);
    expectSameNode(document.activeElement, root.querySelector('#c'));
  });

  test('a sibling whose focusable refuses focus is skipped', () => {
    const root = mount(
      '<button id="a">a</button><div inert><button>off</button></div><button id="c">c</button>',
    );
    const a = focus(root, '#a');

    moveFocusOff(a);
    expectSameNode(document.activeElement, root.querySelector('#c'));
  });

  test('a hidden input is not a focus target', () => {
    const root = mount(
      '<button id="a">a</button><input type="hidden" name="token" /><button id="c">c</button>',
    );
    const a = focus(root, '#a');

    moveFocusOff(a);
    expectSameNode(document.activeElement, root.querySelector('#c'));
  });

  test('with no focusable sibling after it, focus goes to document.body', () => {
    const root = mount('<button id="before">before</button><button id="a">a</button><p>text</p>');
    const a = focus(root, '#a');

    moveFocusOff(a);
    expectSameNode(document.activeElement, document.body);
  });

  test('focus elsewhere is left alone', () => {
    const root = mount('<button id="a">a</button><button id="b">b</button><input id="c" />');
    const c = focus(root, '#c');

    moveFocusOff(root.querySelector('#a')!);
    expectSameNode(document.activeElement, c);
  });
});
