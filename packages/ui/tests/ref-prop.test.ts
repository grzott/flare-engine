import { describe, expect, it } from 'bun:test';
import type { RefObject } from 'react';
import type { Text, View } from 'react-native';
import { installUiMocks } from './support/mock-react.js';

installUiMocks();

const { Button } = await import('../src/button.js');
const { Label } = await import('../src/label.js');
const { Panel } = await import('../src/panel.js');

type VNode = { type: unknown; props: Record<string, unknown> };

describe('ref prop reaches the root element', () => {
  it('Button passes an object ref to its root Pressable', () => {
    const ref: RefObject<View | null> = { current: null };
    const el = Button({ label: 'Go', ref }) as VNode;
    expect(el.type).toBe('Pressable');
    expect(el.props.ref).toBe(ref);
  });

  it('Button passes a callback ref to its root Pressable', () => {
    const ref = (_node: View | null): void => {};
    const el = Button({ label: 'Go', ref }) as VNode;
    expect(el.props.ref).toBe(ref);
  });

  it('Panel passes an object ref to its root View', () => {
    const ref: RefObject<View | null> = { current: null };
    const el = Panel({ ref }) as VNode;
    expect(el.type).toBe('View');
    expect(el.props.ref).toBe(ref);
  });

  it('Panel passes a callback ref to its root View', () => {
    const ref = (_node: View | null): void => {};
    const el = Panel({ ref }) as VNode;
    expect(el.props.ref).toBe(ref);
  });

  it('Label passes an object ref to its root Text', () => {
    const ref: RefObject<Text | null> = { current: null };
    const el = Label({ children: 'hello', ref }) as VNode;
    expect(el.type).toBe('Text');
    expect(el.props.ref).toBe(ref);
  });

  it('Label passes a callback ref to its root Text', () => {
    const ref = (_node: Text | null): void => {};
    const el = Label({ children: 'hello', ref }) as VNode;
    expect(el.props.ref).toBe(ref);
  });

  it('omitting ref leaves it undefined on every root element', () => {
    expect((Button({ label: 'Go' }) as VNode).props.ref).toBeUndefined();
    expect((Panel({}) as VNode).props.ref).toBeUndefined();
    expect((Label({ children: 'hello' }) as VNode).props.ref).toBeUndefined();
  });
});
