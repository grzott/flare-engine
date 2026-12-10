import { act, type ReactNode, Suspense, startTransition, use, useState } from 'react';

const never = new Promise<void>(() => {});

function Suspends({ when }: { when: boolean }): ReactNode {
  if (when) use(never);
  return null;
}

export interface DiscardedTransition {
  /**
   * Renders `renderIds(initial)` beside a sibling that suspends, for good, in every render whose
   * ids differ from `initial` in holding `suspendOn`.
   */
  Transitions(props: { initial: readonly string[]; suspendOn: string }): ReactNode;
  /** Asks for `ids` in a transition. One whose render suspends is thrown away by React. */
  transitionTo(ids: readonly string[]): Promise<void>;
  /** An urgent render that changes nothing: React starts again from what was committed. */
  tick(): Promise<void>;
}

/**
 * A tree whose transition React discards. A transition whose render suspends is thrown away, and
 * a later urgent render starts again from what was committed: nothing the thrown-away render saw
 * may survive it. Mount one `Transitions` at a time.
 */
export const createDiscardedTransition = (
  renderIds: (ids: readonly string[]) => ReactNode,
): DiscardedTransition => {
  let setIds: (ids: readonly string[]) => void = () => {};
  let rerender: () => void = () => {};
  return {
    Transitions({ initial, suspendOn }) {
      const [ids, set] = useState(initial);
      const [, setTick] = useState(0);
      setIds = set;
      rerender = () => setTick((n) => n + 1);
      return (
        <>
          {renderIds(ids)}
          <Suspense fallback={null}>
            <Suspends when={ids.includes(suspendOn) !== initial.includes(suspendOn)} />
          </Suspense>
        </>
      );
    },
    transitionTo: (ids) => act(async () => startTransition(() => setIds(ids))),
    tick: () => act(async () => rerender()),
  };
};
