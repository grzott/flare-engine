import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import { expectSameNode, installDom, type Rendered, render } from '../support/dom';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();

// Loaded after the mocks, so the entry never reaches the real `react-native` or Reanimated.
const { FlarePresence, FlareView, usePresence } = await import('../../src/index');
const { fade } = await import('../../src/core');
const { View } = await import('react-native');

const rendered: Rendered[] = [];

const mount = (el: ReactNode): Rendered => {
  const r = render(el);
  rendered.push(r);
  return r;
};

const find = (r: Rendered, testID: string): Element | null =>
  r.container.querySelector(`[data-testid="${testID}"]`);

beforeEach(() => {
  rn.reset();
  reanimated.reset();
});

afterEach(() => {
  for (const r of rendered.splice(0)) r.unmount();
});

test('a keyed FlareView removed from a FlarePresence stays mounted until its exit ends', () => {
  const onExited = mock((_finished: boolean) => {});
  const tree = (show: boolean): ReactNode => (
    <FlarePresence>
      {show ? <FlareView key="a" testID="row" exit={fade()} onExited={onExited} /> : null}
    </FlarePresence>
  );
  const r = mount(tree(true));
  const row = find(r, 'row');

  r.rerender(tree(false));
  expectSameNode(find(r, 'row'), row);
  expect(onExited).not.toHaveBeenCalled();

  act(() => reanimated.flush());
  expectSameNode(find(r, 'row'), null);
  expect(onExited.mock.calls).toEqual([[true]]);
});

test('a child holding a Flare component with no exit stays until its own exit ends', () => {
  const tree = (show: boolean): ReactNode => (
    <FlarePresence>
      {show ? (
        <FlareView key="a" testID="row" exit={fade()}>
          <FlareView testID="inner" />
        </FlareView>
      ) : null}
    </FlarePresence>
  );
  const r = mount(tree(true));
  const row = find(r, 'row');

  r.rerender(tree(false));
  expectSameNode(find(r, 'row'), row);

  act(() => reanimated.flush());
  expectSameNode(find(r, 'row'), null);
});

test('a Flare component inside a removed child does not play its own exit', () => {
  const onExited = mock((_finished: boolean) => {});
  const tree = (show: boolean): ReactNode => (
    <FlarePresence>
      {show ? (
        <FlareView key="a" testID="row" exit={fade()}>
          <FlareView testID="inner" exit={fade()} onExited={onExited} />
        </FlareView>
      ) : null}
    </FlarePresence>
  );
  const r = mount(tree(true));

  r.rerender(tree(false));
  expect(rn.props(find(r, 'row')).pointerEvents).toBe('none');
  expect(rn.props(find(r, 'inner')).pointerEvents).toBeUndefined();
  expect(reanimated.timings).toHaveLength(1);

  act(() => reanimated.flush());
  expectSameNode(find(r, 'row'), null);
  expect(onExited).not.toHaveBeenCalled();
});

test('usePresence reports the removal, and its release unmounts the child', () => {
  let release = (): void => {};
  function Child(): ReactNode {
    const [isPresent, releaseChild] = usePresence();
    release = releaseChild;
    return <View testID="child" accessibilityLabel={isPresent ? 'present' : 'removed'} />;
  }
  const tree = (show: boolean): ReactNode => (
    <FlarePresence>{show ? <Child key="a" /> : null}</FlarePresence>
  );
  const r = mount(tree(true));
  expect(rn.props(find(r, 'child')).accessibilityLabel).toBe('present');

  r.rerender(tree(false));
  expect(rn.props(find(r, 'child')).accessibilityLabel).toBe('removed');

  act(() => release());
  expectSameNode(find(r, 'child'), null);
});
