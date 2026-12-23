# @flare-engine/devtools

In-game devtools — entity inspector, time scrub, pause / step. `<DevtoolsPanel>` is a web-only floating panel; `<DevtoolsHUD>` is a native-only compact overlay. The package has no `__DEV__` guard of its own: guard its use in your app, as below, to keep it out of a production bundle. The snapshot ring buffer allocates its slots once and stores what your `snapshot` callback returns, so the callback must return a new value for each capture.

## Install

```sh
bun add @flare-engine/devtools
```

Peer deps: `react`, `react-native`.

## Usage

```tsx
import { DevtoolsProvider, DevtoolsPanel, DevtoolsHUD, useEntityInspector } from '@flare-engine/devtools';
import type { World } from '@flare-engine/ecs';
import type { GameLoop } from '@flare-engine/core';
import type { ReactNode } from 'react';

declare const world: World;
declare const loop: GameLoop;
declare const __DEV__: boolean;

function App({ children }: { children?: ReactNode }) {
  if (!__DEV__) return <>{children}</>;
  return (
    <DevtoolsProvider
      world={world}
      loop={loop}
      snapshot={() => ({})}
      config={{ ringSize: 120 }}
    >
      {children}
      <DevtoolsPanel />
      <DevtoolsHUD />
    </DevtoolsProvider>
  );
}

function CustomInspector() {
  const { selected, entities } = useEntityInspector();
  // ...
}
```

## Pause, step and rewind

Pause and Resume set `loop.clock.timescale` to 0 and back to the speed it had. A paused loop still runs its frames, with a `dt` of 0.

- **History.** The provider captures nothing while the timescale is 0, and those updates do not count towards `captureInterval`, so the ring buffer keeps the frames that led up to the pause however long it lasts. `rewind(framesAgo)` pauses and hands that snapshot to your `restore` callback. It does not drop the frames captured after that snapshot: when you resume, new frames are added behind them, so a later `rewind` that reaches back past the resume returns a frame from the abandoned timeline.
- **Resume.** `resume()` restores the pre-pause speed only while the loop is paused. On a loop that is already running it leaves the timescale alone, so a slow-motion rate the game set itself is kept.
- **Unmount.** Unmounting the provider while its scrubber holds the loop paused resumes the loop at the pre-pause speed, and so does passing it another `loop`. A pause the game made itself (it set the timescale to 0) is left as it is. The scrubber's pause ends when the loop next runs an update with a non-zero timescale, whoever restarted it, so a pause the game makes after that is the game's. A new `ringSize` during a pause empties the history and keeps the loop paused.
- **Display.** `<DevtoolsPanel>` and `<DevtoolsHUD>` refresh a few times per second while the loop runs, and after each of their buttons. The values `useTimeScrub()` and `useEntityInspector()` return are read when your component renders; nothing re-renders it when they change.
- **Step.** The Step button (`>|` on the HUD) and `step()` only raise a flag. Nothing in the engine advances the simulation for it: your own frame code polls `scrubber.consumeStep()` and runs one tick when it returns `true`.

```tsx
import { useDevtools } from '@flare-engine/devtools';
import { useEffect } from 'react';

// Your own update: systems, physics, whatever one tick of the game is.
declare function simulate(dt: number): void;

// Render it inside <DevtoolsProvider>.
function StepDriver() {
  const { loop, scrubber, buffer } = useDevtools();
  useEffect(
    () =>
      loop.onUpdate.add(() => {
        // True once per press of Step. Read `paused` first, so a press while running is dropped.
        const paused = scrubber.paused;
        if (!scrubber.consumeStep() || !paused) return;
        // The loop's own dt is 0 while paused, so pass the tick length yourself.
        simulate(loop.clock.fixedDt);
        // Optional: a stepped frame is not captured on its own, the loop being paused.
        buffer.capture();
      }),
    [loop, scrubber, buffer],
  );
  return null;
}
```

See [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-enginedevtools-tree-shaken-in-prod).

## License

Apache-2.0
