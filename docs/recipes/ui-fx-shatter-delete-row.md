# Shatter a deleted list row

How to make a row of a `@flare-engine/ui-fx` list break into shards when its item is deleted, on React Native and on React DOM.

`shatter` is a snapshot preset: it needs a `FlareFxHost` above the list, and on the web a rasterizer. Both are set up in the [ui-fx quickstarts](https://github.com/grzott/flare-engine/blob/main/packages/ui-fx/README.md#quickstarts). Without them the row plays the preset's live fallback, a 0.15 s fade, and the rest of this recipe works unchanged.

---

## React Native: `FlareFlatList`

`FlareFlatList` is a `FlatList` that takes `enter` and `exit`. Deleting is a plain state update: the row whose key left `data` stays in the list while it plays `exit`.

```tsx
import { FlareFlatList } from '@flare-engine/ui-fx';
import { shatter, slide } from '@flare-engine/ui-fx/core';
import { type ReactNode, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

interface Task {
  id: string;
  title: string;
}

const keyOfTask = (task: Task): string => task.id;

// Presets are plain frozen objects. Building them once keeps the factory's validation out of render.
const rowEnter = slide({ from: 'end', distance: 32 });
const rowExit = shatter({
  fragment: { count: 24, focus: { x: 1, y: 0.5 } },
  forces: [{ origin: { x: 1, y: 0.5 }, strength: 700 }],
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', padding: 16 },
});

export function TaskList({ initial }: { initial: readonly Task[] }): ReactNode {
  const [tasks, setTasks] = useState(initial);
  return (
    <FlareFlatList
      data={tasks}
      keyExtractor={keyOfTask}
      enter={rowEnter}
      exit={rowExit}
      renderItem={({ item }) => (
        <View style={styles.row}>
          <Text>{item.title}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setTasks((now) => now.filter((task) => task.id !== item.id))}
          >
            <Text>Delete</Text>
          </Pressable>
        </View>
      )}
    />
  );
}
```

What to know:

- **`keyExtractor` is required and must be stable.** The rows are rebuilt whenever `data` or `keyExtractor` changes identity, so define it at module scope as above.
- **The break point is set in the preset, not by the tap.** `shatter` breaks around `'press'` by default, but a row that exits because its key left `data` has no press point, and `'press'` then resolves to the centre. `focus` and the force's `origin` above put it at the right edge, in 0..1 coordinates of the row.
- **The exiting row still counts as a row.** `renderItem` is called for it with the item it last had, and the `index` given to `renderItem` and `getItemLayout` includes it until it is released.
- **A snapshot exit releases the row at handoff**, once the overlay has drawn its first frame, so the rows below close the gap while the shards are still flying. On native the list is Reanimated's `Animated.FlatList` with `LinearTransition`, which animates that move in a single column; a `CellRendererComponent` is not passed on. On react-native-web the gap closes at once.
- `enter` plays only for keys that arrive after the first render. Pass `animateInitial` to play it for the first rows too, and `stagger` (seconds) to space rows mounted in the same commit.

`FlareFlashList` (`@flare-engine/ui-fx/flash-list`) and `FlareLegendList` (`@flare-engine/ui-fx/legend-list`) take the same four props; their differences are in the [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-engineui-fx-private-unpublished).

---

## React DOM: `FlareList`

On the `./dom` entry the list is `FlareList`: `items`, `keyOf` and `render` instead of `data`, `keyExtractor` and `renderItem`. It renders a `<ul>` of `<li>` rows by default.

```tsx
import { shatter } from '@flare-engine/ui-fx/core';
import { FlareList } from '@flare-engine/ui-fx/dom';
import { type ReactNode, useState } from 'react';

interface Task {
  id: string;
  title: string;
}

const keyOfTask = (task: Task): string => task.id;
const rowExit = shatter({ fragment: { count: 24, focus: { x: 1, y: 0.5 } } });

export function TaskList({ initial }: { initial: readonly Task[] }): ReactNode {
  const [tasks, setTasks] = useState(initial);
  return (
    <FlareList
      items={tasks}
      keyOf={keyOfTask}
      exit={rowExit}
      render={(task) => (
        <>
          <span>{task.title}</span>
          <button
            type="button"
            onClick={() => setTasks((now) => now.filter((other) => other.id !== task.id))}
          >
            Delete
          </button>
        </>
      )}
    />
  );
}
```

The rows that move into the gap are animated there, in the frame the exiting row is released.
