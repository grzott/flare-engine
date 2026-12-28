import { type ReactNode, useCallback, useLayoutEffect, useReducer, useRef } from 'react';
import { type LayoutChangeEvent, Text, View, type ViewStyle } from 'react-native';
import type { PresetRef } from '../core/registry';
import { layoutToastStackInto } from '../core/toast-layout';
import { type SafeAreaInsets, useOptionalSafeAreaInsets } from '../native/safe-area';
import type { PresenceEntry } from '../runtime/list-presence';
import { ListRow, rowId } from '../runtime/list-rows';
import { useFlareContext } from '../runtime/provider-context';
import type { ToastRecord, ToastStore } from '../runtime/toast-store';
import {
  type FlareToasterProps,
  TOASTER_DEFAULTS,
  useToastCountdown,
  useVisibleToasts,
} from '../runtime/toaster';
import { FlareView } from './wrappers';

const FILL = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 } as const;

const NO_INSETS: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/** What a toaster keeps about its toasts between renders, by row id. */
interface Stack {
  /** The laid-out height of each toast, once it has reported one. */
  heights: Map<string, number>;
  /** How far each toast was from the stack's edge in the last commit. */
  distances: Map<string, number>;
  input: Float32Array;
  out: Float32Array;
}

interface ToastProps {
  id: string;
  store: ToastStore;
  entry: PresenceEntry<ToastRecord>;
  duration: number;
  enter: PresetRef;
  exit: PresetRef;
  /** Places the toast's slot in the layer. */
  style: ViewStyle;
  onHeight(id: string, height: number): void;
}

function Toast(props: ToastProps): ReactNode {
  const { id, store, entry, duration, enter, exit, style, onHeight } = props;
  const record = entry.item;
  const present = entry.phase !== 'exit';
  const countdown = useToastCountdown(store, record, record.duration ?? duration, present);
  const { message } = record;
  return (
    // The slot holds the place, so the presets move the toast inside it, from where it rests.
    <View
      style={style}
      pointerEvents="box-none"
      onLayout={(event: LayoutChangeEvent) => onHeight(id, event.nativeEvent.layout.height)}
    >
      <ListRow isPresent={present} release={entry.release}>
        <FlareView
          accessibilityLiveRegion={record.assertive ? 'assertive' : 'polite'}
          enter={record.enter ?? enter}
          exit={record.exit ?? exit}
          onTouchStart={countdown.pause}
          onTouchEnd={countdown.resume}
          onTouchCancel={countdown.resume}
          // A mouse over the toast, where there is one: react-native-web.
          onPointerEnter={countdown.pause}
          onPointerLeave={countdown.resume}
        >
          {typeof message === 'string' || typeof message === 'number' ? (
            <Text>{message}</Text>
          ) : (
            message
          )}
        </FlareView>
      </ListRow>
    </View>
  );
}

/**
 * Renders the toasts of a store, the one behind `toast()` unless it is given another: the first
 * `visibleToasts` of them, each a `FlareView` around its message, with no styling of its own. A
 * message that is a string or a number is put in a `Text`.
 *
 * The stack is drawn in the overlay layer of the nearest `FlareProvider`, and in place, as an
 * absolute fill, without one. A modal covers the layer of a provider outside it, so a modal takes
 * a provider and a toaster of its own. The stack keeps `offset` pixels from the edges `position`
 * names, inside the safe area when `react-native-safe-area-context` is installed and its provider
 * is mounted above the toaster. Touches between the toasts pass through. The toast nearest the
 * edge is the store's first.
 *
 * A toast enters when it shows and is dismissed `duration` seconds later, not counting the time
 * a finger is down on it. A dismissed toast plays its exit where it is while the others take
 * their new places at once, the next one waiting among them.
 *
 * Two toasters given the same store both render its toasts, each with timers of its own.
 */
export function FlareToaster({
  position = TOASTER_DEFAULTS.position,
  visibleToasts = TOASTER_DEFAULTS.visibleToasts,
  gap = TOASTER_DEFAULTS.gap,
  offset = TOASTER_DEFAULTS.offset,
  duration = TOASTER_DEFAULTS.duration,
  enter = TOASTER_DEFAULTS.enter,
  exit = TOASTER_DEFAULTS.exit,
  store,
}: FlareToasterProps): ReactNode {
  const { overlay: Overlay } = useFlareContext();
  const insets = useOptionalSafeAreaInsets() ?? NO_INSETS;
  const { store: used, entries } = useVisibleToasts(store, visibleToasts);
  const [, relayout] = useReducer((n: number) => n + 1, 0);
  const kept = useRef<Stack | null>(null);
  kept.current ??= {
    heights: new Map(),
    distances: new Map(),
    input: new Float32Array(TOASTER_DEFAULTS.visibleToasts),
    out: new Float32Array(TOASTER_DEFAULTS.visibleToasts),
  };
  const stack = kept.current;

  const onHeight = useCallback(
    (id: string, height: number) => {
      if (stack.heights.get(id) === height) return;
      stack.heights.set(id, height);
      relayout();
    },
    [stack],
  );

  const fromTop = position.startsWith('top');
  const ids = entries.map(rowId);

  // Only the toasts the store still holds are stacked. One that exits stays where it was.
  let stacked = 0;
  for (const entry of entries) if (entry.phase !== 'exit') stacked++;
  if (stack.input.length < stacked) {
    stack.input = new Float32Array(stacked);
    stack.out = new Float32Array(stacked);
  }
  let at = 0;
  entries.forEach((entry, i) => {
    if (entry.phase !== 'exit') stack.input[at++] = stack.heights.get(ids[i]!) ?? 0;
  });
  // A toast's distance from the edge the stack grows from is the same sum for either edge. So
  // the stack is laid out downward from that edge's inset, whatever the size of the layer, and a
  // bottom stack takes the result as `bottom` in place of `top`.
  const inset = fromTop ? insets.top : insets.bottom;
  layoutToastStackInto(
    stack.input,
    stacked,
    { x: 0, y: inset, width: 0, height: 0 },
    { position: 'top', gap, offset, visible: stacked },
    stack.out,
  );
  at = 0;
  const distances = entries.map((entry, i) =>
    entry.phase === 'exit' ? (stack.distances.get(ids[i]!) ?? inset + offset) : stack.out[at++]!,
  );

  useLayoutEffect(() => {
    const rendered = new Set(ids);
    for (const id of stack.heights.keys()) if (!rendered.has(id)) stack.heights.delete(id);
    for (const id of stack.distances.keys()) if (!rendered.has(id)) stack.distances.delete(id);
    entries.forEach((entry, i) => {
      if (entry.phase !== 'exit') stack.distances.set(ids[i]!, distances[i]!);
    });
  });

  if (entries.length === 0) return null;

  const alignItems = position.endsWith('left')
    ? 'flex-start'
    : position.endsWith('right')
      ? 'flex-end'
      : 'center';
  const layer = (
    <View style={FILL} pointerEvents="box-none">
      {entries.map((entry, i) => (
        <Toast
          key={ids[i]}
          id={ids[i]!}
          store={used}
          entry={entry}
          duration={duration}
          enter={enter}
          exit={exit}
          style={{
            position: 'absolute',
            left: insets.left + offset,
            right: insets.right + offset,
            alignItems,
            [fromTop ? 'top' : 'bottom']: distances[i],
          }}
          onHeight={onHeight}
        />
      ))}
    </View>
  );
  return Overlay === null ? layer : <Overlay>{layer}</Overlay>;
}
