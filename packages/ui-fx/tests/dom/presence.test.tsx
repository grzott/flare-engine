import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import { expectSameNode, installDom, type Rendered, render } from '../support/dom';
import { installFakeAnimate } from '../support/fake-animate';

installDom();
const waapi = installFakeAnimate();

const { FlareDiv, FlarePresence, FlareSpan, usePresence } = await import('../../src/dom');
const { fade } = await import('../../src/core');

const rendered: Rendered[] = [];

const mount = (el: ReactNode): Rendered => {
  const r = render(el);
  rendered.push(r);
  return r;
};

const find = (r: Rendered, id: string): HTMLElement | null =>
  r.container.querySelector<HTMLElement>(`[data-testid="${id}"]`);

beforeEach(() => {
  waapi.reset();
});

afterEach(() => {
  for (const r of rendered.splice(0)) r.unmount();
});

test('a keyed FlareDiv removed from a FlarePresence stays mounted until its exit ends', async () => {
  const onExited = mock((_finished: boolean) => {});
  const tree = (show: boolean): ReactNode => (
    <FlarePresence>
      {show ? <FlareDiv key="a" data-testid="row" exit={fade()} onExited={onExited} /> : null}
    </FlarePresence>
  );
  const r = mount(tree(true));
  const row = find(r, 'row');

  r.rerender(tree(false));
  expectSameNode(find(r, 'row'), row);
  expect(waapi.animations.length).toBeGreaterThan(0);
  expect(onExited).not.toHaveBeenCalled();

  await act(async () => {
    for (const animation of waapi.animations) animation.finish();
  });
  expectSameNode(find(r, 'row'), null);
  expect(onExited.mock.calls).toEqual([[true]]);
});

test('a child holding a Flare component with no exit stays until its own exit ends', async () => {
  const tree = (show: boolean): ReactNode => (
    <FlarePresence>
      {show ? (
        <FlareDiv key="a" data-testid="row" exit={fade()}>
          <FlareSpan data-testid="inner" />
        </FlareDiv>
      ) : null}
    </FlarePresence>
  );
  const r = mount(tree(true));
  const row = find(r, 'row');

  r.rerender(tree(false));
  expectSameNode(find(r, 'row'), row);

  await act(async () => {
    for (const animation of waapi.animations) animation.finish();
  });
  expectSameNode(find(r, 'row'), null);
});

test('a Flare component inside a removed child does not play its own exit', async () => {
  const onExited = mock((_finished: boolean) => {});
  const tree = (show: boolean): ReactNode => (
    <FlarePresence>
      {show ? (
        <FlareDiv key="a" data-testid="row" exit={fade()}>
          <FlareSpan data-testid="inner" exit={fade()} onExited={onExited} />
        </FlareDiv>
      ) : null}
    </FlarePresence>
  );
  const r = mount(tree(true));
  const inner = find(r, 'inner')!;

  r.rerender(tree(false));
  expect(waapi.liveOn(inner)).toHaveLength(0);
  expect(inner.getAttribute('aria-hidden')).toBeNull();
  expect(waapi.liveOn(find(r, 'row')!).length).toBeGreaterThan(0);

  await act(async () => {
    for (const animation of waapi.animations) animation.finish();
  });
  expectSameNode(find(r, 'row'), null);
  expect(onExited).not.toHaveBeenCalled();
});

test('usePresence reports the removal, and its release unmounts the child', () => {
  let release = (): void => {};
  function Child(): ReactNode {
    const [isPresent, releaseChild] = usePresence();
    release = releaseChild;
    return <span data-testid="child" data-present={String(isPresent)} />;
  }
  const tree = (show: boolean): ReactNode => (
    <FlarePresence>{show ? <Child key="a" /> : null}</FlarePresence>
  );
  const r = mount(tree(true));
  expect(find(r, 'child')?.dataset.present).toBe('true');

  r.rerender(tree(false));
  expect(find(r, 'child')?.dataset.present).toBe('false');

  act(() => release());
  expectSameNode(find(r, 'child'), null);
});
