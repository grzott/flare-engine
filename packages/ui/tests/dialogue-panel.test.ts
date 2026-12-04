import { describe, expect, test } from 'bun:test';
import { childAt, findAll, h, renderRoot, styleOf, textOf } from './support/element-tree.js';

const { DialoguePanel } = await import('../src/dialogue-panel.js');

function press(node: { readonly props: Readonly<Record<string, unknown>> }): void {
  (node.props.onPress as () => void)();
}

describe('DialoguePanel without choices', () => {
  test('wraps the panel in a Pressable that calls onAdvance', () => {
    let advanced = 0;
    const root = renderRoot(
      h(DialoguePanel, {
        speaker: 'Guide',
        text: 'Welcome.',
        onAdvance: () => {
          advanced++;
        },
      }),
    );

    expect(root.type).toBe('Pressable');
    // The only Pressable is the tap-advance wrapper: no choice buttons.
    expect(findAll(root, 'Pressable').length).toBe(1);
    press(root);
    expect(advanced).toBe(1);
  });

  test('renders the speaker above the line text', () => {
    const root = renderRoot(h(DialoguePanel, { speaker: 'Guide', text: 'Welcome.' }));

    expect(findAll(root, 'Text').map(textOf)).toEqual(['Guide', 'Welcome.']);
  });

  test('an empty choices array still tap-advances', () => {
    let advanced = 0;
    const root = renderRoot(
      h(DialoguePanel, {
        speaker: 'Guide',
        text: 'Welcome.',
        choices: [],
        onAdvance: () => {
          advanced++;
        },
      }),
    );

    expect(root.type).toBe('Pressable');
    expect(findAll(root, 'Pressable').length).toBe(1);
    press(root);
    expect(advanced).toBe(1);
  });
});

describe('DialoguePanel with choices', () => {
  test('renders one Button per choice, in order, and no tap-advance wrapper', () => {
    let advanced = 0;
    const root = renderRoot(
      h(DialoguePanel, {
        speaker: 'Guide',
        text: 'Which way?',
        choices: [
          { label: 'Left', onPress: () => {} },
          { label: 'Right', onPress: () => {} },
        ],
        onAdvance: () => {
          advanced++;
        },
      }),
    );
    const buttons = findAll(root, 'Pressable');

    // The root is the Panel's View, so nothing in the tree is wired to onAdvance.
    expect(root.type).toBe('View');
    expect(buttons.map((b) => b.props.accessibilityLabel)).toEqual(['Left', 'Right']);
    expect(buttons.map((b) => b.props.accessibilityRole)).toEqual(['button', 'button']);
    for (const button of buttons) press(button);
    expect(advanced).toBe(0);
    expect(findAll(root, 'Text').map(textOf)).toEqual(['Guide', 'Which way?', 'Left', 'Right']);
  });

  test('pressing a choice calls that choice only', () => {
    const calls: string[] = [];
    const root = renderRoot(
      h(DialoguePanel, {
        speaker: 'Guide',
        text: 'Which way?',
        choices: [
          { label: 'Left', onPress: () => calls.push('left') },
          { label: 'Right', onPress: () => calls.push('right') },
        ],
      }),
    );
    const buttons = findAll(root, 'Pressable');

    press(buttons[1]!);
    expect(calls).toEqual(['right']);
    press(buttons[0]!);
    expect(calls).toEqual(['right', 'left']);
  });

  test('a disabled choice renders disabled and ignores a press', () => {
    let pressed = 0;
    const root = renderRoot(
      h(DialoguePanel, {
        speaker: 'Guide',
        text: 'Which way?',
        choices: [
          {
            label: 'Locked',
            disabled: true,
            onPress: () => {
              pressed++;
            },
          },
          { label: 'Open', onPress: () => {} },
        ],
      }),
    );
    const buttons = findAll(root, 'Pressable');

    expect(buttons.map((b) => b.props.disabled)).toEqual([true, false]);
    press(buttons[0]!);
    expect(pressed).toBe(0);
  });

  test('choices use the secondary Button variant, spaced xs apart after the first', () => {
    const root = renderRoot(
      h(DialoguePanel, {
        speaker: 'Guide',
        text: 'Which way?',
        choices: [
          { label: 'Left', onPress: () => {} },
          { label: 'Right', onPress: () => {} },
        ],
      }),
    );
    // Panel View > row View > text column View > [speaker, text, choice list View].
    const list = childAt(childAt(childAt(root, 0), 0), 2);

    expect(list.children.length).toBe(2);
    expect(styleOf(childAt(list, 0)).marginTop).toBe(0);
    expect(styleOf(childAt(list, 1)).marginTop).toBe(4);
    // Secondary in the dark theme: surfaceAlt background, border-coloured outline.
    for (const button of findAll(root, 'Pressable')) {
      expect(styleOf(button).backgroundColor).toBe('#1d232b');
      expect(styleOf(button).borderColor).toBe('#2a323c');
    }
  });
});

describe('DialoguePanel portrait and style', () => {
  test('a portrait renders in its own slot before the text column', () => {
    const root = renderRoot(
      h(DialoguePanel, { speaker: 'Guide', text: 'Welcome.', portrait: 'PORTRAIT' }),
    );
    // Pressable > Panel View > row View.
    const row = childAt(childAt(root, 0), 0);

    expect(row.children.length).toBe(2);
    expect(childAt(row, 0).children).toEqual(['PORTRAIT']);
    expect(styleOf(childAt(row, 0)).marginRight).toBe(12);
    expect(findAll(childAt(row, 1), 'Text').map(textOf)).toEqual(['Guide', 'Welcome.']);
  });

  test('without a portrait the slot collapses to the text column alone', () => {
    const root = renderRoot(h(DialoguePanel, { speaker: 'Guide', text: 'Welcome.' }));
    const row = childAt(childAt(root, 0), 0);

    expect(row.children.length).toBe(1);
    expect(styleOf(childAt(row, 0))).toEqual({ flex: 1 });
  });

  test('style reaches the elevated panel in both modes', () => {
    const style = { marginBottom: 7 };
    const tap = renderRoot(h(DialoguePanel, { speaker: 'S', text: 'T', style }));
    const pick = renderRoot(
      h(DialoguePanel, {
        speaker: 'S',
        text: 'T',
        style,
        choices: [{ label: 'Go', onPress: () => {} }],
      }),
    );

    for (const panel of [childAt(tap, 0), pick]) {
      expect(styleOf(panel).marginBottom).toBe(7);
      expect(styleOf(panel).backgroundColor).toBe('#1d232b');
      expect(styleOf(panel).padding).toBe(12);
    }
  });
});
