# Scrub an effect with an external `progress`

How to drive a `@flare-engine/ui-fx` preset from a scroll position, a gesture or a slider instead of letting it run on its own clock.

---

## What `progress` does

Every Flare component takes `progress`, a `ProgressSource`: any object with a readable `value` in 0..1. While it is set, an effect the element plays does not advance by itself. Each frame it shows the pose at `progress.value × duration`:

- For an **enter**, 0 is the away pose and 1 is the element at rest.
- For an **exit** or a `play()`, 0 is the element at rest and 1 is the away pose.
- The value goes through the preset's own timing, so with the default `easing` of a `slide` (`'easeOutCubic'`) the element moves fastest near 0. Give the preset `easing: 'linear'` for motion that tracks the value one to one.

A scrubbed effect has no end of its own. `onEntered`, `onExited` and the `end` event of `onFx` do not fire for it; only another play on the element ends it. So scrub elements that stay mounted, and keep `progress` off an element whose exit has to finish.

`swap()` is the exception: it always runs on its own clock.

---

## React Native: a shared value

On native the pose is computed in the element's animated style, on the UI thread, so the source has to be something a worklet can read: a Reanimated shared value.

```tsx
import { FlareView } from '@flare-engine/ui-fx';
import { slide } from '@flare-engine/ui-fx/core';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';

const REVEAL_PX = 240;

// Linear, so the banner tracks the scroll offset instead of easing along it.
const reveal = slide({ from: 'top', distance: 64, easing: 'linear' });

const styles = StyleSheet.create({
  fill: { flex: 1 },
  banner: { padding: 16, backgroundColor: '#2a6df4' },
  body: { height: 2000 },
});

export function ScrubbedBanner(): ReactNode {
  const progress = useSharedValue(0);
  return (
    <View style={styles.fill}>
      <FlareView enter={reveal} progress={progress} style={styles.banner}>
        <Text>Pull to reveal</Text>
      </FlareView>
      <ScrollView
        scrollEventThrottle={16}
        onScroll={(event) => {
          const y = event.nativeEvent.contentOffset.y;
          progress.value = Math.min(1, Math.max(0, y / REVEAL_PX));
        }}
      >
        <View style={styles.body} />
      </ScrollView>
    </View>
  );
}
```

The write above happens on the JS thread, once per scroll event. To stay on the UI thread, write the same shared value from a Reanimated scroll handler or a gesture worklet; `FlareView` only reads it.

---

## Web: any object with a `value`

On react-native-web and React DOM the effect is a paused Web Animations animation whose `currentTime` is set from `progress.value` once per animation frame. A plain object is enough, and writing to it needs no re-render.

```tsx
import { flip } from '@flare-engine/ui-fx/core';
import { FlareDiv } from '@flare-engine/ui-fx/dom';
import { type ReactNode, useRef } from 'react';

const turn = flip({ axis: 'y', angle: 90, easing: 'linear' });

export function ScrubbedCard(): ReactNode {
  const progress = useRef({ value: 0 }).current;
  return (
    <>
      <FlareDiv enter={turn} progress={progress}>
        Drag the slider
      </FlareDiv>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        defaultValue={0}
        onChange={(event) => {
          progress.value = Number(event.currentTarget.value);
        }}
      />
    </>
  );
}
```

---

## Snapshot presets

`progress` is handed to snapshot effects too: a `shatter`, `dust` or `iris` under a `FlareFxHost` reads it each frame in place of its clock. The capture is still taken once, when the effect starts, so content that changes while you scrub is not picked up.
