import {
  createJoystickState,
  releaseJoystick,
  updateJoystick,
  type VirtualJoystickConfig,
  type VirtualJoystickState,
} from '@flare-engine/input';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GestureResponderEvent, ViewStyle } from 'react-native';
import { StyleSheet, View } from 'react-native';
import { isDown, useTouchControl } from './touch-router.js';

/** Props for the `<VirtualJoystick>` component. */
export interface VirtualJoystickProps {
  /** Joystick configuration (dead zone, max radius). */
  config?: VirtualJoystickConfig;
  /** Called on each state change. */
  onStateChange?: (state: VirtualJoystickState) => void;
  /** Style applied to the outer container. */
  style?: ViewStyle;
  /** Custom node rendered in place of the default base circle View. */
  base?: React.ReactNode;
  /** Custom node rendered in place of the default knob View. */
  thumb?: React.ReactNode;
}

type TouchPoint = GestureResponderEvent['nativeEvent'];

/** The finger that holds the stick, and the page position of the stick's top-left corner. */
interface Finger {
  id: TouchPoint['identifier'] | null;
  originX: number;
  originY: number;
}

/**
 * VirtualJoystick — an on-screen joystick overlay component.
 *
 * Renders a base circle and a knob that follows the user's touch.
 * Claims the React Native touch responder so children of a parent that
 * also claims the responder (e.g. `<GameView>`) still receive move/end events.
 *
 * On Android a parent `<GameView>` sends each finger to the control under it, so
 * the stick, a `<VirtualButton>` and the canvas take touches at the same time, in
 * any order. A finger that holds the stick is not delivered to `ctx.input`.
 *
 * Elsewhere the stick and the canvas of a parent `<GameView>` share one
 * responder, so they do not take touches at the same time. While the stick
 * holds the responder, a touch that starts on the canvas is not delivered to
 * `ctx.input`. While a finger is held on the canvas, a touch that starts on
 * the stick does not move it and is delivered to `ctx.input` instead.
 *
 * The stick is released when the finger that took it lifts, also while another
 * finger stays on it. That one does not take the stick over.
 */
export function VirtualJoystick({
  config,
  onStateChange,
  style,
  base,
  thumb,
}: VirtualJoystickProps): React.ReactElement {
  const stateRef = useRef<VirtualJoystickState>(createJoystickState());
  const sizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const fingerRef = useRef<Finger>({ id: null, originX: 0, originY: 0 });
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const handleLayout = useCallback(
    (e: { nativeEvent: { layout: { width: number; height: number } } }) => {
      sizeRef.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
    },
    [],
  );

  const moveTo = useCallback(
    (touchX: number, touchY: number) => {
      const { w, h } = sizeRef.current;
      updateJoystick(stateRef.current, w / 2, h / 2, touchX, touchY, config);
      onStateChange?.(stateRef.current);
      const { x, y } = stateRef.current.offset;
      setKnob((prev) => (prev.x === x && prev.y === y ? prev : { x, y }));
    },
    [config, onStateChange],
  );

  // No child of the stick is a touch target, so at grant `locationX/Y` is measured
  // against the stick on every platform. Android measures later events against
  // whichever view is under the finger by then, so moves are read as page
  // coordinates from the origin taken here.
  const handleGrant = useCallback(
    (e: GestureResponderEvent) => {
      const touch = e.nativeEvent;
      const finger = fingerRef.current;
      finger.id = touch.identifier;
      finger.originX = touch.pageX - touch.locationX;
      finger.originY = touch.pageY - touch.locationY;
      moveTo(touch.locationX, touch.locationY);
    },
    [moveTo],
  );

  const handleMove = useCallback(
    (e: GestureResponderEvent) => {
      const finger = fingerRef.current;
      const touch = findTouch(e.nativeEvent, finger.id);
      if (touch === undefined) return;
      moveTo(touch.pageX - finger.originX, touch.pageY - finger.originY);
    },
    [moveTo],
  );

  const handleRelease = useCallback(() => {
    const wasActive = stateRef.current.active;
    fingerRef.current.id = null;
    releaseJoystick(stateRef.current);
    if (wasActive) onStateChange?.(stateRef.current);
    setKnob((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
  }, [onStateChange]);

  // The responder is released only once the last finger on the stick lifts.
  const handleEnd = useCallback(
    (e: GestureResponderEvent) => {
      const { id } = fingerRef.current;
      if (id !== null && !isDown(e.nativeEvent, id)) handleRelease();
    },
    [handleRelease],
  );

  const onStateChangeRef = useRef(onStateChange);
  useEffect(() => {
    onStateChangeRef.current = onStateChange;
  }, [onStateChange]);

  // React Native sends no release or terminate to a responder removed
  // mid-gesture. react-native-web does terminate it, after this cleanup;
  // handleRelease then finds the stick released and reports nothing more.
  useEffect(
    () => () => {
      const state = stateRef.current;
      if (!state.active) return;
      releaseJoystick(state);
      onStateChangeRef.current?.(state);
    },
    [],
  );

  const { view, onTouchStart } = useTouchControl(true, {
    down: moveTo,
    move: moveTo,
    up: handleRelease,
  });
  // The stick still takes the responder when it is routed, so that the container does not.
  const touchProps =
    onTouchStart === null
      ? {
          onResponderGrant: handleGrant,
          onResponderMove: handleMove,
          onResponderEnd: handleEnd,
          onResponderRelease: handleRelease,
          onResponderTerminate: handleRelease,
        }
      : { onTouchStart };

  const maxRadius = config?.maxRadius ?? 50;

  return (
    <View
      ref={view}
      style={[
        styles.center,
        ...(base ? [] : [styles.baseBg]),
        {
          width: maxRadius * 2,
          height: maxRadius * 2,
          borderRadius: maxRadius,
        },
        style,
      ]}
      onLayout={handleLayout}
      onStartShouldSetResponder={returnTrue}
      onMoveShouldSetResponder={returnTrue}
      onResponderTerminationRequest={returnFalse}
      {...touchProps}
    >
      {base ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {base}
        </View>
      ) : null}
      {thumb ? (
        <View
          style={{ transform: [{ translateX: knob.x }, { translateY: knob.y }] }}
          pointerEvents="none"
        >
          {thumb}
        </View>
      ) : (
        <View
          style={[styles.knob, { transform: [{ translateX: knob.x }, { translateY: knob.y }] }]}
        />
      )}
    </View>
  );
}

/**
 * The stick's own finger in a touch event. The event's own fields describe the
 * first changed touch, which can be another finger on the screen.
 */
function findTouch(event: TouchPoint, id: Finger['id']): TouchPoint | undefined {
  const touches = event.touches;
  if (touches !== undefined) {
    for (let i = 0; i < touches.length; i++) {
      const touch = touches[i];
      if (touch !== undefined && touch.identifier === id) return touch;
    }
  }
  return event.identifier === id ? event : undefined;
}

function returnTrue(): boolean {
  return true;
}

function returnFalse(): boolean {
  return false;
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  baseBg: {
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  knob: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.6)',
    pointerEvents: 'none',
  },
});
