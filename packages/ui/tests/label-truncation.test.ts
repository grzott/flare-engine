import { describe, expect, it } from 'bun:test';
import { installUiMocks } from './support/mock-react.js';

installUiMocks();

const { Label } = await import('../src/label.js');

type VNode = { type: unknown; props: Record<string, unknown> };

describe('Label truncation props (CW7-2)', () => {
  it('forwards numberOfLines to Text', () => {
    const el = Label({ children: 'hello', numberOfLines: 3 }) as VNode;
    expect(el.props.numberOfLines).toBe(3);
  });

  it('forwards ellipsizeMode to Text', () => {
    const el = Label({ children: 'hello', ellipsizeMode: 'tail' }) as VNode;
    expect(el.props.ellipsizeMode).toBe('tail');
  });

  it('forwards adjustsFontSizeToFit to Text', () => {
    const el = Label({ children: 'hello', adjustsFontSizeToFit: true }) as VNode;
    expect(el.props.adjustsFontSizeToFit).toBe(true);
  });

  it('forwards minimumFontScale to Text', () => {
    const el = Label({ children: 'hello', minimumFontScale: 0.5 }) as VNode;
    expect(el.props.minimumFontScale).toBe(0.5);
  });

  it('omitting truncation props leaves output unchanged (all undefined)', () => {
    const el = Label({ children: 'hello' }) as VNode;
    expect(el.props.numberOfLines).toBeUndefined();
    expect(el.props.ellipsizeMode).toBeUndefined();
    expect(el.props.adjustsFontSizeToFit).toBeUndefined();
    expect(el.props.minimumFontScale).toBeUndefined();
  });

  it('renders Text as the root element type', () => {
    const el = Label({ children: 'hello' }) as VNode;
    expect(el.type).toBe('Text');
  });
});
