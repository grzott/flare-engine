import {
  createButtonState,
  pressButton,
  releaseButton,
  resetButtonFrame,
  type VirtualButtonState,
} from '@flare-engine/input';
import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import type { GestureResponderEvent, ViewStyle } from 'react-native';
import { StyleSheet, View } from 'react-native';
import { changedTouches, isDown, type TouchHandlers, useTouchControl } from './touch-router.js';

/** Props for the `<VirtualButton>` component. */
export interface VirtualButtonProps {
  /** Called on each state change. */
  onStateChange?: (state: VirtualButtonState) => void;
  /** Style applied to the button. */
  style?: ViewStyle;
  /** Button label / overlay content. */
  children?: React.ReactNode;
}

/**
 * VirtualButton — an on-screen button overlay component.
 *
 * Press and release fire regardless of which ancestor holds the RN responder, so
 * under a `<GameView>` it can be pressed while a `<VirtualJoystick>` or the
 * canvas is held, and it follows the finger that pressed it: another finger
 * neither presses it again nor releases it.
 *
 * On Android that takes the `<GameView>`. React Native sends every finger of a
 * gesture to the view under the first one, and `<GameView>` sends each later
 * finger on to the control at its position. A button outside a `<GameView>`
 * reports nothing there while another finger is held elsewhere.
 */
export function VirtualButton({
  onStateChange,
  style,
  children,
}: VirtualButtonProps): React.ReactElement {
  const stateRef = useRef<VirtualButtonState>(createButtonState());

  const handlePress = useCallback(() => {
    resetButtonFrame(stateRef.current);
    pressButton(stateRef.current);
    onStateChange?.(stateRef.current);
  }, [onStateChange]);

  const handleRelease = useCallback(() => {
    resetButtonFrame(stateRef.current);
    releaseButton(stateRef.current);
    onStateChange?.(stateRef.current);
  }, [onStateChange]);

  const onStateChangeRef = useRef(onStateChange);
  useEffect(() => {
    onStateChangeRef.current = onStateChange;
  }, [onStateChange]);

  // No touch end reaches a view removed while it is pressed.
  useEffect(
    () => () => {
      const state = stateRef.current;
      if (!state.isPressed) return;
      resetButtonFrame(state);
      releaseButton(state);
      onStateChangeRef.current?.(state);
    },
    [],
  );

  // Without a router the view gets the touches of every finger on it, so it follows one itself.
  const fingerRef = useRef<GestureResponderEvent['nativeEvent']['identifier'] | null>(null);

  const handleTouchStart = useCallback(
    (e: GestureResponderEvent) => {
      const landed = changedTouches(e.nativeEvent)[0]?.identifier ?? null;
      const held = fingerRef.current;
      // A held finger that is no longer down lifted without an end, so this one takes its place.
      if (held !== null && held !== landed && isDown(e.nativeEvent, held)) return;
      fingerRef.current = landed;
      handlePress();
    },
    [handlePress],
  );

  const handleTouchEnd = useCallback(
    (e: GestureResponderEvent) => {
      if (fingerRef.current === null || isDown(e.nativeEvent, fingerRef.current)) return;
      fingerRef.current = null;
      handleRelease();
    },
    [handleRelease],
  );

  const handlers: TouchHandlers = { down: handlePress, move: ignoreMove, up: handleRelease };
  const { view, onTouchStart } = useTouchControl(false, handlers);
  const touchProps =
    onTouchStart === null
      ? {
          onTouchStart: handleTouchStart,
          onTouchEnd: handleTouchEnd,
          onTouchCancel: handleTouchEnd,
        }
      : { onTouchStart };

  return (
    <View ref={view} style={[styles.button, style]} {...touchProps}>
      {children}
    </View>
  );
}

function ignoreMove(): void {}

const styles = StyleSheet.create({
  button: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255,255,255,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
