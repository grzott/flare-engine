import { describe, expect, test } from 'bun:test';
import type { MainMenuItem } from '../src/main-menu-kit.js';
import {
  childAt,
  findAll,
  flushEffects,
  h,
  renderRoot,
  styleOf,
  textOf,
} from './support/element-tree.js';

const { createFocusManager } = await import('../src/focus.js');
const { FocusProvider } = await import('../src/focus-provider.js');
const { MainMenuKit } = await import('../src/main-menu-kit.js');

function items(calls: string[] = []): MainMenuItem[] {
  return [
    { id: 'play', label: 'Play', onPress: () => calls.push('play') },
    { id: 'options', label: 'Options', onPress: () => calls.push('options') },
    { id: 'quit', label: 'Quit', onPress: () => calls.push('quit') },
  ];
}

describe('MainMenuKit focus wiring', () => {
  test('registers each item under its id, in item order', () => {
    const manager = createFocusManager();
    renderRoot(
      h(FocusProvider, { manager, children: h(MainMenuKit, { title: 'T', items: items() }) }),
    );
    flushEffects();

    expect(manager.getOrder()).toEqual(['play', 'options', 'quit']);
  });

  test('gives item i tabIndex i, so a tabIndex-1 node sorts between the first two items', () => {
    const manager = createFocusManager();
    // Registered first: among equal tabIndex it would sort ahead of the menu's index-1 item.
    manager.register({ id: 'outside', tabIndex: 1 });
    renderRoot(
      h(FocusProvider, { manager, children: h(MainMenuKit, { title: 'T', items: items() }) }),
    );
    flushEffects();

    expect(manager.getOrder()).toEqual(['play', 'outside', 'options', 'quit']);
  });

  test('activating the focused item calls that item only', () => {
    const calls: string[] = [];
    const manager = createFocusManager();
    renderRoot(
      h(FocusProvider, { manager, children: h(MainMenuKit, { title: 'T', items: items(calls) }) }),
    );
    flushEffects();

    manager.focus('options');
    manager.activate();

    expect(calls).toEqual(['options']);
  });

  test('the focus ring is drawn on the item whose id is focused', () => {
    const manager = createFocusManager();
    const tree = h(FocusProvider, {
      manager,
      children: h(MainMenuKit, { title: 'T', items: items() }),
    });
    renderRoot(tree);
    flushEffects();
    manager.focus('quit');

    const buttons = findAll(renderRoot(tree), 'Pressable');

    expect(buttons.map((b) => b.props.accessibilityState)).toEqual([
      { disabled: false, selected: false },
      { disabled: false, selected: false },
      { disabled: false, selected: true },
    ]);
  });

  test('a disabled item is left out of the tab order and ignores a press', () => {
    const calls: string[] = [];
    const manager = createFocusManager();
    const list: MainMenuItem[] = [
      { id: 'play', label: 'Play', onPress: () => calls.push('play') },
      { id: 'load', label: 'Load', disabled: true, onPress: () => calls.push('load') },
    ];
    const root = renderRoot(
      h(FocusProvider, { manager, children: h(MainMenuKit, { title: 'T', items: list }) }),
    );
    flushEffects();
    const buttons = findAll(root, 'Pressable');

    expect(manager.getOrder()).toEqual(['play']);
    expect(buttons.map((b) => b.props.disabled)).toEqual([false, true]);
    (buttons[1]!.props.onPress as () => void)();
    expect(calls).toEqual([]);
  });
});

describe('MainMenuKit layout', () => {
  test('renders the title, then one Button per item top to bottom', () => {
    const calls: string[] = [];
    const root = renderRoot(h(MainMenuKit, { title: 'Flare', items: items(calls) }));
    const buttons = findAll(root, 'Pressable');

    expect(findAll(root, 'Text').map(textOf)).toEqual(['Flare', 'Play', 'Options', 'Quit']);
    expect(buttons.map((b) => b.props.accessibilityLabel)).toEqual(['Play', 'Options', 'Quit']);
    (buttons[2]!.props.onPress as () => void)();
    expect(calls).toEqual(['quit']);
  });

  test('items are spaced sm apart after the first', () => {
    const root = renderRoot(h(MainMenuKit, { title: 'Flare', items: items() }));
    // Root View > [title, spacer, item list View].
    const list = childAt(root, 2);

    expect(list.children.length).toBe(3);
    expect(styleOf(childAt(list, 0)).marginTop).toBe(0);
    expect(styleOf(childAt(list, 1)).marginTop).toBe(8);
    expect(styleOf(childAt(list, 2)).marginTop).toBe(8);
  });

  test('items default to the primary variant; an item variant overrides it', () => {
    const list: MainMenuItem[] = [
      { id: 'play', label: 'Play', onPress: () => {} },
      { id: 'quit', label: 'Quit', variant: 'ghost', onPress: () => {} },
    ];
    const buttons = findAll(renderRoot(h(MainMenuKit, { title: 'T', items: list })), 'Pressable');

    // Dark theme: primary is the accent colour, ghost is transparent.
    expect(styleOf(buttons[0]!).backgroundColor).toBe('#4aa3ff');
    expect(styleOf(buttons[1]!).backgroundColor).toBe('transparent');
  });

  test('a subtitle renders under the title', () => {
    const root = renderRoot(h(MainMenuKit, { title: 'Flare', subtitle: 'v1', items: [] }));

    expect(childAt(root, 1).type).toBe('Text');
    expect(textOf(childAt(root, 1))).toBe('v1');
    expect(styleOf(childAt(root, 1)).marginBottom).toBe(20);
  });

  test('without a subtitle an lg spacer keeps the list at the same offset', () => {
    const root = renderRoot(h(MainMenuKit, { title: 'Flare', items: [] }));

    expect(findAll(root, 'Text').map(textOf)).toEqual(['Flare']);
    expect(childAt(root, 1).type).toBe('View');
    expect(styleOf(childAt(root, 1))).toEqual({ height: 20 });
  });

  test('a footer renders last, in an lg-spaced slot', () => {
    const root = renderRoot(h(MainMenuKit, { title: 'Flare', items: [], footer: 'build 7' }));

    expect(root.children.length).toBe(4);
    expect(childAt(root, 3).children).toEqual(['build 7']);
    expect(styleOf(childAt(root, 3)).marginTop).toBe(20);
  });

  test('without a footer the root ends at the item list', () => {
    const root = renderRoot(h(MainMenuKit, { title: 'Flare', items: [] }));

    expect(root.children.length).toBe(3);
  });

  test('style is applied to the root after the defaults', () => {
    const root = renderRoot(
      h(MainMenuKit, { title: 'Flare', items: [], style: { padding: 3, opacity: 0.5 } }),
    );

    expect(styleOf(root)).toEqual({
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 3,
      opacity: 0.5,
    });
  });
});
