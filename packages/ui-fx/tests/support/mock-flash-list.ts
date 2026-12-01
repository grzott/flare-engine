import { mock } from 'bun:test';
import {
  createElement,
  Fragment,
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
} from 'react';
import { rn } from './mock-rn';

interface FlashListProps {
  ref?: Ref<{ prepareForLayoutAnimationRender(): void }>;
  data?: ArrayLike<unknown> | null;
  renderItem?: ((info: { item: unknown; index: number; target: string }) => ReactNode) | null;
  keyExtractor?: (item: unknown, index: number) => string;
  testID?: string;
}

/** One render of the `FlashList`. */
export interface FlashListRender {
  /** What `keyExtractor` gave each item of `data`, in order. */
  keys: string[];
  /** Whether `prepareForLayoutAnimationRender` was called since the list last committed. */
  prepared: boolean;
  props: FlashListProps;
}

let prepared = false;

/** What the tests drive and read. */
export const flashList = {
  /** How many times `prepareForLayoutAnimationRender` was called on the ref. */
  prepareCalls: 0,
  /** Every render of the list, oldest first. */
  renders: [] as FlashListRender[],
  reset(): void {
    prepared = false;
    flashList.prepareCalls = 0;
    flashList.renders = [];
  },
};

/**
 * A `FlashList` that recycles every cell: the n-th row on screen always renders in the n-th cell,
 * so a cell is given another row without being mounted again. It renders the rows inside
 * `rn.listWindow`.
 */
function MockFlashList(props: FlashListProps): ReactNode {
  const { ref, data, renderItem, keyExtractor, testID } = props;
  useImperativeHandle(ref, () => ({
    prepareForLayoutAnimationRender(): void {
      flashList.prepareCalls++;
      prepared = true;
    },
  }));
  // As in FlashList: the list clears the flag itself once it has committed.
  useEffect(() => {
    prepared = false;
  });

  const items = Array.from(data ?? []);
  flashList.renders.push({
    keys: items.map((item, index) => keyExtractor?.(item, index) ?? String(index)),
    prepared,
    props,
  });
  const window = rn.listWindow;
  const cells: ReactNode[] = [];
  items.forEach((item, index) => {
    if (window !== null && (index < window.first || index > window.last)) return;
    cells.push(
      createElement(
        Fragment,
        { key: `cell-${cells.length}` },
        renderItem?.({ item, index, target: 'Cell' }),
      ),
    );
  });
  return createElement('div', { 'data-testid': testID }, cells);
}

/**
 * Replaces `@shopify/flash-list`. Call it before importing the module under test, and after
 * `installRnMock`.
 *
 * `useRecyclingState` is FlashList's own: the hook reads nothing but React and a context that is
 * absent here, as it is outside a `FlashList`.
 */
export const installFlashListMock = async (): Promise<typeof flashList> => {
  const { useRecyclingState } = await import(
    '@shopify/flash-list/dist/recyclerview/hooks/useRecyclingState'
  );
  mock.module('@shopify/flash-list', () => ({ FlashList: MockFlashList, useRecyclingState }));
  return flashList;
};
