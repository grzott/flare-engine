import { type ReactNode, useMemo, useState } from 'react';
import { type LayoutChangeEvent, Modal, View, type ViewStyle } from 'react-native';
import { ListRow } from '../runtime/list-rows';
import { type FlareModalProps, MODAL_DEFAULTS, useModal } from '../runtime/modal';
import { useFlareContext } from '../runtime/provider-context';
import { FlareProvider } from './provider';
import { FlareView } from './wrappers';

const FILL = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 } as const;

const CENTER: ViewStyle = { ...FILL, alignItems: 'center', justifyContent: 'center' };

const NO_SIZE = { width: 0, height: 0 };

/**
 * Shows `children` in a React Native `Modal`, over a black backdrop, with no styling of its own.
 *
 * The `Modal` is `transparent` and has no animation of its own, so the presets are all that
 * moves: the content, centred in the window, plays `enter` when `visible` becomes `true` and
 * `exit` when it becomes `false`, while the backdrop plays `backdrop` forwards and back. The
 * `Modal` is removed once both have ended. The Android back button does not close it at once: the
 * modal exits the same way, and then calls `onClose`.
 *
 * A native modal covers everything outside it. So the modal has a `FlareProvider` of its own,
 * with the registry, reduced motion and direction of the one above it, whose overlay layer is
 * where a `FlareToaster` or a `FlareTooltip` inside it draws. Under a `FlareFxHost` it mounts a
 * host of its own too, for the snapshot presets played inside it and by it.
 */
export function FlareModal({
  visible,
  onClose,
  children,
  enter = MODAL_DEFAULTS.enter,
  exit = MODAL_DEFAULTS.exit,
  backdrop = MODAL_DEFAULTS.backdrop,
  backdropOpacity = MODAL_DEFAULTS.backdropOpacity,
}: FlareModalProps): ReactNode {
  const { registry, reducedMotion, rtl, hostFactory } = useFlareContext();
  const modal = useModal(visible, onClose);
  const [size, setSize] = useState(NO_SIZE);
  const backdropStyle = useMemo<ViewStyle>(
    () => ({ ...size, backgroundColor: `rgba(0, 0, 0, ${backdropOpacity})` }),
    [size, backdropOpacity],
  );
  if (!modal.mounted) return null;

  const onLayout = (event: LayoutChangeEvent): void => {
    const { width, height } = event.nativeEvent.layout;
    setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
  };
  // `holdSpace` keeps a part mounted until a snapshot exit has ended, not only until the overlay
  // has taken it over: the host that draws the exit is unmounted with the modal.
  const layers = (
    <>
      {/* Under a host an element is laid out in a view of its own size, which it cannot fill. So
          the backdrop is given the size of the window, as this view measures it. */}
      <View style={FILL} pointerEvents="none" onLayout={onLayout}>
        <ListRow isPresent={modal.open} release={modal.releaseBackdrop}>
          <FlareView style={backdropStyle} enter={backdrop} exit={backdrop} holdSpace />
        </ListRow>
      </View>
      <View style={CENTER} pointerEvents="box-none">
        <ListRow isPresent={modal.open} release={modal.releaseContent}>
          <FlareView enter={enter} exit={exit} holdSpace>
            {children}
          </FlareView>
        </ListRow>
      </View>
    </>
  );
  return (
    <Modal
      key={modal.epoch}
      visible
      transparent
      animationType="none"
      onRequestClose={modal.dismiss}
    >
      <FlareProvider registry={registry} reducedMotion={reducedMotion} rtl={rtl}>
        {hostFactory === null ? layers : hostFactory(layers)}
      </FlareProvider>
    </Modal>
  );
}
