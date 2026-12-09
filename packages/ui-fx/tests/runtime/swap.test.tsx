import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { act, type ReactNode, useLayoutEffect, useState } from 'react';
import { type CompiledLive, type LivePose, livePoseAtInto } from '../../src/core/live';
import { dust, fade, flip, iris, slide } from '../../src/core/presets';
import { createPresetRegistry } from '../../src/core/registry';
import { parallel } from '../../src/core/timeline';
import {
  type ElementPlatform,
  type FlareElementHandle,
  type FlareElementOptions,
  useFlareElement,
} from '../../src/runtime/element';
import { FlarePresence } from '../../src/runtime/presence';
import { FlareContext, type FlareContextValue } from '../../src/runtime/provider-context';
import { installDom, type Rendered, render } from '../support/dom';
import {
  createFakeDriver,
  createFakeFxRuntime,
  createFakeTarget,
  type FakeDriver,
  type FakeFxRuntime,
  type FakeTarget,
  staticReducedMotion,
} from '../support/fakes';

installDom();

spyOn(console, 'warn').mockImplementation(() => {});

interface Harness {
  driver: FakeDriver;
  target: FakeTarget;
  fx: FakeFxRuntime;
  /** What happened, in order: see each test. */
  log: string[];
  handle(): FlareElementHandle;
  /** The content the element shows now. */
  content(): string | null;
  /** An `update` that changes the content to `next`, and logs `update:<next>`. */
  update(next: string): () => void;
  /** Take the element out of the tree. */
  remove(): void;
  /** The same, for an `update` to call: the caller flushes it. */
  hide(): void;
  rendered: Rendered;
}

const rendered: Rendered[] = [];

afterEach(() => {
  for (const r of rendered.splice(0)) r.unmount();
});

function harness(
  o: {
    ctx?: Partial<FlareContextValue>;
    options?: FlareElementOptions;
    target?: Parameters<typeof createFakeTarget>[0];
    driver?: boolean;
  } = {},
): Harness {
  const driver = createFakeDriver();
  const target = createFakeTarget(o.target);
  const fx = createFakeFxRuntime();
  const log: string[] = [];
  const ctx: FlareContextValue = {
    registry: createPresetRegistry(),
    reducedMotion: staticReducedMotion(false),
    fx,
    capture: null,
    overlay: null,
    hostFactory: null,
    rtl: false,
    ...o.ctx,
  };
  const platform: ElementPlatform = {
    driver: o.driver === false ? null : driver,
    target,
    size: () => ({ w: 100, h: 40 }),
  };

  const capture = target.capture;
  target.capture = (maxPx) => {
    log.push('capture');
    return capture(maxPx);
  };
  const play = driver.play;
  driver.play = (c, direction, options) => {
    log.push(direction === -1 ? 'exit' : 'enter');
    play(c, direction, options);
  };
  const run = fx.run;
  fx.run = (t, p, options) => {
    const started = run(t, p, options);
    return {
      cancel: () => started.cancel(),
      resume() {
        log.push('resume');
        started.resume();
      },
    };
  };

  let latest: FlareElementHandle | null = null;
  let setContent: (next: string) => void = () => {};
  let setShown: (shown: boolean) => void = () => {};

  function Box({ content }: { content: string }): ReactNode {
    // Declared before the element's own effects, so a commit is logged before they hear of it.
    useLayoutEffect(() => {
      log.push(`commit:${content}`);
    }, [content]);
    latest = useFlareElement(o.options ?? {}, platform);
    return <div data-box="">{content}</div>;
  }

  function App(): ReactNode {
    const [content, set] = useState('old');
    const [shown, show] = useState(true);
    setContent = set;
    setShown = show;
    return (
      <FlareContext.Provider value={ctx}>
        <FlarePresence>{shown ? <Box key="a" content={content} /> : null}</FlarePresence>
      </FlareContext.Provider>
    );
  }

  const r = render(<App />);
  rendered.push(r);
  log.length = 0;

  return {
    driver,
    target,
    fx,
    log,
    rendered: r,
    handle() {
      if (latest === null) throw new Error('the element has not rendered');
      return latest;
    },
    content: () => r.container.querySelector('[data-box]')?.textContent ?? null,
    update: (next) => () => {
      log.push(`update:${next}`);
      setContent(next);
    },
    remove() {
      act(() => setShown(false));
    },
    hide: () => setShown(false),
  };
}

/** Lets pending promises (a measure, a capture) resolve and flushes the React work they cause. */
const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** Starts a swap and records what it resolves with. */
function swap(
  h: Harness,
  next: string,
  preset: Parameters<FlareElementHandle['swap']>[1],
): { result: boolean | null } {
  const box: { result: boolean | null } = { result: null };
  h.handle()
    .swap(h.update(next), preset)
    .then((finished) => {
      box.result = finished;
      h.log.push(`resolved:${finished}`);
    });
  return box;
}

const withoutCommits = (h: Harness): string[] =>
  h.log.filter((entry) => !entry.startsWith('commit'));

const endLive = (h: Harness, finished: boolean): Promise<void> =>
  act(async () => {
    h.driver.end(finished);
  });

const POSE: LivePose = {
  tx: 0,
  ty: 0,
  rotationDeg: 0,
  rotateXDeg: 0,
  rotateYDeg: 0,
  perspective: 0,
  scale: 1,
  opacity: 1,
  brightness: 1,
  shadowEdge: 1,
  shadowOpacity: 0,
};

const poseAt = (c: CompiledLive, t: number, direction: 1 | -1): LivePose => {
  livePoseAtInto(c, t, direction, 0, POSE);
  return { ...POSE };
};

const playOf = (h: Harness, n: number) => {
  const play = h.driver.plays[n];
  if (play === undefined) throw new Error(`there was no play ${n}`);
  return play;
};

describe('swap with a snapshot preset', () => {
  test('iris: capture, the first frame, update, commit, then the progress starts', async () => {
    const h = harness();
    const swapped = swap(h, 'new', iris());
    await settle();
    expect(h.log).toEqual(['capture']);
    expect(h.content()).toBe('old');

    await act(async () => {
      h.log.push('frame');
      h.fx.handoff();
    });
    await settle();
    expect(h.log).toEqual(['capture', 'frame', 'update:new', 'commit:new', 'resume']);
    expect(h.content()).toBe('new');
    expect(swapped.result).toBeNull();

    await act(async () => h.fx.end(true));
    await settle();
    expect(h.log.at(-1)).toBe('resolved:true');
    expect(swapped.result).toBe(true);
  });

  test('update is never called before the first frame of the overlay', async () => {
    const h = harness({ target: { deferCapture: true } });
    swap(h, 'new', iris());
    await settle();
    expect(h.log).toEqual(['capture']);
    h.target.landCaptures();
    await settle();
    await settle();
    // Captured and mounted, with no frame drawn yet.
    expect(h.fx.runs[0]?.mounted).toBe(true);
    expect(h.log).toEqual(['capture']);
    expect(h.content()).toBe('old');
    expect(h.fx.runs[0]?.resumes).toBe(0);
  });

  test('the run is a swap that plays as an exit, and the live view is never hidden', async () => {
    const h = harness();
    swap(h, 'new', iris());
    await settle();
    const run = h.fx.runs[0];
    expect(run?.options.swap).toBe(true);
    expect(run?.options.direction).toBe(-1);
    expect(run?.preset.kind).toBe('iris');
    await act(async () => h.fx.handoff());
    await settle();
    expect(h.target.hidden.value).toBe(0);
    expect(h.target.hideSyncs).toBe(0);
    expect(h.handle().phase).toBe('present');
    expect(h.handle().holdSpace).toBe(false);
    await act(async () => h.fx.end(true));
    expect(h.target.hidden.value).toBe(0);
    expect(h.handle().phase).toBe('present');
    // A swap is no exit: the live driver was never asked for anything.
    expect(h.driver.plays).toHaveLength(0);
  });

  test('any snapshot preset swaps the same way', async () => {
    const h = harness();
    const swapped = swap(h, 'new', dust());
    await settle();
    await act(async () => h.fx.handoff());
    await settle();
    expect(h.fx.runs[0]?.preset.kind).toBe('dust');
    expect(h.log).toEqual(['capture', 'update:new', 'commit:new', 'resume']);
    await act(async () => h.fx.end(true));
    await settle();
    expect(swapped.result).toBe(true);
  });

  test('a capture failure calls update at once and resolves false', async () => {
    const h = harness();
    const swapped = swap(h, 'new', iris());
    await settle();
    await act(async () => h.fx.fallback());
    await settle();
    // The swap resolves as soon as the change is asked for: it does not wait for the commit.
    expect(withoutCommits(h)).toEqual(['capture', 'update:new', 'resolved:false']);
    expect(h.content()).toBe('new');
    expect(swapped.result).toBe(false);
    // Nothing plays in its place.
    expect(h.driver.plays).toHaveLength(0);
  });

  test('an element that does not measure calls update at once and resolves false', async () => {
    const h = harness({ target: { rect: null } });
    const swapped = swap(h, 'new', iris());
    await settle();
    expect(withoutCommits(h)).toEqual(['update:new', 'resolved:false']);
    expect(h.content()).toBe('new');
    expect(swapped.result).toBe(false);
    expect(h.fx.runs).toHaveLength(0);
  });

  test('a run that ends unfinished resolves false, with the update applied once', async () => {
    const h = harness();
    const swapped = swap(h, 'new', iris());
    await settle();
    await act(async () => h.fx.handoff());
    await settle();
    await act(async () => h.fx.end(false));
    await settle();
    expect(swapped.result).toBe(false);
    expect(h.log.filter((entry) => entry.startsWith('update'))).toEqual(['update:new']);
  });

  test('without an FX host the live fallback swaps instead', async () => {
    const h = harness({ ctx: { fx: null } });
    const swapped = swap(h, 'new', iris());
    await settle();
    expect(h.log).toEqual(['exit']);
    await endLive(h, true);
    expect(h.log).toEqual(['exit', 'update:new', 'commit:new', 'enter']);
    await endLive(h, true);
    await settle();
    expect(swapped.result).toBe(true);
  });

  test('under reduced motion the live fallback swaps instead', async () => {
    const h = harness({ ctx: { reducedMotion: staticReducedMotion(true) } });
    swap(h, 'new', iris({ fallback: fade({ opacity: 0.5 }) }));
    await settle();
    expect(h.fx.runs).toHaveLength(0);
    expect(h.log).toEqual(['exit']);
    expect(poseAt(playOf(h, 0).c, 5, -1).opacity).toBeCloseTo(0.5, 6);
  });

  test('an update that takes the element away still lets the overlay play', async () => {
    const h = harness();
    const results: boolean[] = [];
    h.handle()
      .swap(() => h.hide(), iris())
      .then((finished) => results.push(finished));
    await settle();
    expect(h.fx.runs[0]?.resumes).toBe(0);
    await act(async () => h.fx.handoff());
    await settle();
    expect(h.content()).toBeNull();
    // Nothing is left to commit, and the overlay must not stay on its first frame for good.
    expect(h.fx.runs[0]?.resumes).toBeGreaterThan(0);
    expect(results).toEqual([false]);
  });
});

describe('swap with a live preset', () => {
  test('flip: the exit ends, then update, then the enter', async () => {
    const h = harness();
    const swapped = swap(h, 'new', flip());
    await settle();
    expect(h.log).toEqual(['exit']);
    expect(h.content()).toBe('old');

    await endLive(h, true);
    expect(h.log).toEqual(['exit', 'update:new', 'commit:new', 'enter']);
    expect(h.content()).toBe('new');
    expect(swapped.result).toBeNull();

    await endLive(h, true);
    await settle();
    expect(h.log.at(-1)).toBe('resolved:true');
    expect(h.fx.runs).toHaveLength(0);
  });

  test('flip turns one way: 90 at the exit end, -90 on the first enter frame, 0 at rest', async () => {
    const h = harness();
    swap(h, 'new', flip({ angle: 90 }));
    await settle();
    const exit = playOf(h, 0);
    expect(exit.direction).toBe(-1);
    expect(poseAt(exit.c, 0, -1).rotateYDeg).toBeCloseTo(0, 6);
    expect(poseAt(exit.c, exit.c.duration, -1).rotateYDeg).toBe(90);

    await endLive(h, true);
    const enter = playOf(h, 1);
    expect(enter.direction).toBe(1);
    expect(poseAt(enter.c, 0, 1).rotateYDeg).toBe(-90);
    const rest = poseAt(enter.c, enter.c.duration, 1);
    expect(rest.rotateYDeg).toBeCloseTo(0, 6);
    expect(rest.rotateXDeg).toBeCloseTo(0, 6);
    expect(rest.opacity).toBe(1);
  });

  test("flip with axis 'x' turns one way on rotateXDeg", async () => {
    const h = harness();
    swap(h, 'new', flip({ angle: 90, axis: 'x' }));
    await settle();
    const exit = playOf(h, 0);
    expect(poseAt(exit.c, exit.c.duration, -1).rotateXDeg).toBe(90);
    expect(poseAt(exit.c, exit.c.duration, -1).rotateYDeg).toBeCloseTo(0, 6);

    await endLive(h, true);
    const enter = playOf(h, 1);
    expect(poseAt(enter.c, 0, 1).rotateXDeg).toBe(-90);
    expect(poseAt(enter.c, 0, 1).rotateYDeg).toBeCloseTo(0, 6);
    expect(poseAt(enter.c, enter.c.duration, 1).rotateXDeg).toBeCloseTo(0, 6);
  });

  test('with fadeAtEdge the content changes while the element is invisible', async () => {
    const h = harness();
    swap(h, 'new', flip({ angle: 90 }));
    await settle();
    const exit = playOf(h, 0);
    expect(poseAt(exit.c, exit.c.duration, -1).opacity).toBeCloseTo(0, 6);
    await endLive(h, true);
    expect(poseAt(playOf(h, 1).c, 0, 1).opacity).toBeCloseTo(0, 6);
  });

  test('a negative angle is negated too', async () => {
    const h = harness();
    swap(h, 'new', flip({ angle: -60 }));
    await settle();
    expect(poseAt(playOf(h, 0).c, 5, -1).rotateYDeg).toBeCloseTo(-60, 5);
    await endLive(h, true);
    expect(poseAt(playOf(h, 1).c, 0, 1).rotateYDeg).toBeCloseTo(60, 5);
  });

  test('every flip entry of a timeline is negated for the enter, and nothing else is', async () => {
    const h = harness();
    swap(h, 'new', parallel(flip({ angle: 90 }), fade({ opacity: 0.5 })));
    await settle();
    const exit = playOf(h, 0);
    expect(poseAt(exit.c, 5, -1).rotateYDeg).toBeCloseTo(90, 5);
    await endLive(h, true);
    const start = poseAt(playOf(h, 1).c, 0, 1);
    expect(start.rotateYDeg).toBeCloseTo(-90, 5);
    expect(start.perspective).toBe(800);
  });

  test('a flip played outside a swap is unchanged', async () => {
    const h = harness();
    h.handle().play(flip({ angle: 90 }));
    await settle();
    expect(poseAt(playOf(h, 0).c, 5, -1).rotateYDeg).toBeCloseTo(90, 5);
    expect(h.driver.plays).toHaveLength(1);
  });

  test('another live preset plays the same both ways', async () => {
    const h = harness();
    swap(h, 'new', slide({ from: 'left', distance: 20 }));
    await settle();
    const away = poseAt(playOf(h, 0).c, 5, -1).tx;
    await endLive(h, true);
    expect(poseAt(playOf(h, 1).c, 0, 1).tx).toBeCloseTo(away, 5);
    expect(away).toBeCloseTo(-20, 5);
  });

  test('an exit that does not finish calls update at once and resolves false', async () => {
    const h = harness();
    const swapped = swap(h, 'new', flip());
    await settle();
    await endLive(h, false);
    await settle();
    expect(withoutCommits(h)).toEqual(['exit', 'update:new', 'resolved:false']);
    expect(h.content()).toBe('new');
    expect(h.driver.plays).toHaveLength(1);
    expect(swapped.result).toBe(false);
  });

  test('without a driver, update is called at once', async () => {
    const h = harness({ driver: false });
    const swapped = swap(h, 'new', flip());
    await settle();
    expect(h.content()).toBe('new');
    expect(swapped.result).toBe(true);
  });

  test('a registered name swaps like its preset', async () => {
    const registry = createPresetRegistry();
    registry.register('turn', flip());
    const h = harness({ ctx: { registry } });
    swap(h, 'new', 'turn');
    await settle();
    expect(h.log).toEqual(['exit']);
  });
});

describe('swap, queueing and the element life', () => {
  test('a swap asked for while one runs waits for it to finish', async () => {
    const h = harness();
    const first = swap(h, 'second', flip());
    const second = swap(h, 'third', flip());
    await settle();
    expect(h.driver.plays).toHaveLength(1);

    await endLive(h, true);
    expect(h.content()).toBe('second');
    expect(h.driver.plays).toHaveLength(2);
    await settle();
    // The first swap's enter is still playing: the second has not started.
    expect(h.driver.plays).toHaveLength(2);
    expect(second.result).toBeNull();

    await endLive(h, true);
    await settle();
    expect(first.result).toBe(true);
    expect(h.driver.plays).toHaveLength(3);
    expect(playOf(h, 2).direction).toBe(-1);
    expect(h.content()).toBe('second');

    await endLive(h, true);
    expect(h.content()).toBe('third');
    await endLive(h, true);
    await settle();
    expect(second.result).toBe(true);
    expect(h.log.filter((entry) => entry.startsWith('update'))).toEqual([
      'update:second',
      'update:third',
    ]);
  });

  test('a queued snapshot swap waits for the one before it', async () => {
    const h = harness();
    swap(h, 'second', iris());
    const second = swap(h, 'third', iris());
    await settle();
    expect(h.fx.runs).toHaveLength(1);
    await act(async () => h.fx.handoff());
    await settle();
    expect(h.fx.runs).toHaveLength(1);
    await act(async () => h.fx.end(true));
    await settle();
    expect(h.fx.runs).toHaveLength(2);
    await act(async () => h.fx.handoff());
    await settle();
    await act(async () => h.fx.end(true));
    await settle();
    expect(second.result).toBe(true);
    expect(h.content()).toBe('third');
  });

  test('a play started during a swap ends it, with the update applied', async () => {
    const h = harness();
    const swapped = swap(h, 'new', flip());
    await settle();
    await act(async () => {
      h.handle().play(fade());
    });
    await settle();
    expect(swapped.result).toBe(false);
    expect(h.content()).toBe('new');
    // The swap's own exit reports late, and is ignored.
    const plays = h.driver.plays.length;
    await act(async () => playOf(h, 0).onEnd(false));
    expect(h.driver.plays).toHaveLength(plays);
    expect(h.log.filter((entry) => entry.startsWith('update'))).toEqual(['update:new']);
  });

  test('an element removed during the exit half still gets its update', async () => {
    const h = harness();
    const updates: string[] = [];
    const results: boolean[] = [];
    h.handle()
      .swap(() => updates.push('applied'), flip())
      .then((finished) => results.push(finished));
    await settle();
    h.remove();
    await settle();
    expect(updates).toEqual(['applied']);
    expect(results).toEqual([false]);
  });

  test('on an element that is exiting, update is called at once and it resolves false', async () => {
    const h = harness({ options: { exit: fade() } });
    h.remove();
    const swapped = swap(h, 'new', flip());
    await settle();
    expect(h.log).toContain('update:new');
    expect(swapped.result).toBe(false);
    // Only the exit plays.
    expect(h.driver.plays).toHaveLength(1);
  });

  test('an unknown preset name rejects, and the next swap still runs', async () => {
    const h = harness();
    let rejected = false;
    h.handle()
      .swap(h.update('never'), 'no-such-preset')
      .catch(() => {
        rejected = true;
      });
    const next = swap(h, 'new', flip());
    await settle();
    expect(rejected).toBe(true);
    expect(h.log).not.toContain('update:never');
    expect(h.driver.plays).toHaveLength(1);
    // The next swap's exit half is still playing, so nothing has changed the content yet.
    expect(h.content()).toBe('old');
    await endLive(h, true);
    await endLive(h, true);
    await settle();
    expect(next.result).toBe(true);
    expect(h.log.filter((entry) => entry.startsWith('update'))).toEqual(['update:new']);
    expect(h.content()).toBe('new');
  });

  test('swap reports one start and one end as a play', async () => {
    const events: string[] = [];
    const h = harness({
      options: { onFx: (e) => events.push(`${e.phase}:${e.cause}:${e.finished}`) },
    });
    swap(h, 'new', flip());
    await settle();
    await endLive(h, true);
    await endLive(h, true);
    await settle();
    expect(events).toEqual(['start:play:false', 'end:play:true']);
  });
});
