# A custom `sequence`

How to place several `@flare-engine/ui-fx` presets in time with `sequence`, `parallel`, `stagger` and `delay`, register the result under a name, and end an exit with a snapshot step.

---

## Build a timeline

The four combinators live in `@flare-engine/ui-fx/core` and take presets or other timelines. Each returns a frozen `FlareTimeline`, and a timeline goes wherever a preset does: `enter`, `exit`, `press`, `play()`, `swap()`.

```ts
import { delay, fade, parallel, sequence, slide, stagger } from '@flare-engine/ui-fx/core';

// One after another: each item starts when the one before it ends.
export const cardIn = sequence(
  fade({ duration: 0.12 }),
  delay(0.05),
  slide({ from: 'bottom', distance: 16, spring: { duration: 0.4, bounce: 0.3 } }),
);

// All at once. The timeline lasts as long as its longest item.
export const fadeUp = parallel(fade(), slide({ from: 'bottom', distance: 24 }));

// Each item starts 0.08 s after the one before it started.
export const cascade = stagger(0.08, fade(), slide({ from: 'start' }), cardIn);

// Seconds from the start to the latest end.
export const cardInSeconds = cardIn.duration;
```

How the entries combine on one element:

- **Every entry runs on its own clock.** Before its start an entry sits in its initial pose, and once it has ended it holds its final pose. In `cardIn` the card is therefore already 16 px low while it fades in, and only then slides up.
- **Poses compose.** Translations and rotations add; scale, opacity and brightness multiply.
- **An item's length is `presetDuration(preset)`**, delay included. A spring lasts its settle time, which is why `sequence` can follow one. A spring sets its own duration, so do not give it `duration` or `easing` as well: that throws a `RangeError`.
- Nested timelines are flattened into `entries`, each `{ start, preset }`.

---

## Register it under a name

A `PresetRef` is a preset, a timeline, or the name one was registered under. Names keep screens free of animation imports and let you retune in one place.

```tsx
import { FlareProvider, FlareView } from '@flare-engine/ui-fx';
import { createPresetRegistry, fade, sequence, slide } from '@flare-engine/ui-fx/core';
import type { ReactNode } from 'react';

const registry = createPresetRegistry();
registry.register('card-in', sequence(fade({ duration: 0.12 }), slide({ distance: 16 })));
registry.register('card-out', fade({ duration: 0.2 }));

export function Root({ children }: { children: ReactNode }): ReactNode {
  return <FlareProvider registry={registry}>{children}</FlareProvider>;
}

export function Card({ children }: { children: ReactNode }): ReactNode {
  return (
    <FlareView enter="card-in" exit="card-out">
      {children}
    </FlareView>
  );
}
```

A name is resolved against the registry of the nearest `FlareProvider` when the animation starts. An unknown name throws `RangeError('ui-fx: unknown preset "…"')`; from `play()` and `swap()` it rejects the returned promise instead. Without a `registry` prop a provider has an empty registry of its own.

---

## End an exit with a snapshot step

A timeline may hold one snapshot preset (`shatter`, `disintegrate`, `dust`, `iris`, shader `emerge`, a `shaderEffect`), and only as its last step: the live steps play on the element, then the element is captured as they left it and the overlay takes over.

```ts
import { disintegrate, fade, sequence } from '@flare-engine/ui-fx/core';

// Dim for 60 ms, then crumble.
export const dimThenCrumble = sequence(fade({ opacity: 0.7, duration: 0.06 }), disintegrate());
```

The constraints are checked when the timeline is built:

- A second snapshot step that starts together with the first, as in a `parallel`, throws `RangeError('ui-fx: a timeline takes one snapshot step at most')`.
- Anything that starts after the snapshot step throws `RangeError('ui-fx: nothing can follow a snapshot step')`.
- A live entry that starts together with the snapshot step is accepted but not played, since the element is hidden from that moment.

Without a `FlareFxHost` above the element the live steps play as they are and the snapshot step plays its live fallback, a 0.15 s fade unless the preset names a `fallback`. Under reduced motion every entry plays its live fallback. With `exitOn: 'press'` a lone snapshot `exit` is captured at press-in; a timeline is captured later, after its live part, because the capture has to include that part's final pose.
