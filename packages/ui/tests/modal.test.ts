import { describe, expect, test } from 'bun:test';
import { childAt, h, render, renderRoot, styleOf } from './support/element-tree.js';

const { Modal } = await import('../src/modal.js');

describe('Modal', () => {
  test('visible: false renders nothing, children included', () => {
    expect(Modal({ visible: false, children: 'body' })).toBe(null);
    expect(render(h(Modal, { visible: false, children: 'body' }))).toEqual([]);
  });

  test('visible: true renders a full-screen overlay holding a backdrop and a panel', () => {
    const overlay = renderRoot(h(Modal, { visible: true, children: 'body' }));

    expect(overlay.type).toBe('View');
    expect(overlay.props.pointerEvents).toBe('box-none');
    expect(styleOf(overlay)).toEqual({
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      justifyContent: 'center',
    });
    expect(overlay.children.length).toBe(2);
    expect(childAt(overlay, 0).type).toBe('Pressable');
    expect(childAt(overlay, 1).type).toBe('View');
  });

  test('children render inside an elevated, lg-padded panel', () => {
    const panel = childAt(renderRoot(h(Modal, { visible: true, children: 'body' })), 1);

    expect(panel.children).toEqual(['body']);
    // Elevated panel in the dark theme: surfaceAlt + 1px border; padding lg is 20.
    expect(styleOf(panel)).toEqual({
      backgroundColor: '#1d232b',
      padding: 20,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: '#2a323c',
      minWidth: 240,
      maxWidth: '80%',
    });
  });

  test('pressing the backdrop calls onBackdropPress once', () => {
    let presses = 0;
    const overlay = renderRoot(
      h(Modal, {
        visible: true,
        onBackdropPress: () => {
          presses++;
        },
      }),
    );

    (childAt(overlay, 0).props.onPress as () => void)();

    expect(presses).toBe(1);
  });

  test('the backdrop covers the overlay at 0.6 opacity by default', () => {
    const backdrop = childAt(renderRoot(h(Modal, { visible: true })), 0);

    expect(styleOf(backdrop)).toEqual({
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0,0,0,0.6)',
    });
  });

  test('backdropOpacity overrides the default', () => {
    const backdrop = childAt(renderRoot(h(Modal, { visible: true, backdropOpacity: 0.25 })), 0);

    expect(styleOf(backdrop).backgroundColor).toBe('rgba(0,0,0,0.25)');
  });
});
