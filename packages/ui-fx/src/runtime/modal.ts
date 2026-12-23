import {
  type ReactNode,
  useCallback,
  useInsertionEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
// From the `core` entry and not `core/presets`: the built declaration chunks follow this edge.
import type { FadePreset, PresetCommon, SlidePreset } from '../core';
import { fade, slide } from '../core/presets';
import type { PresetRef } from '../core/registry';

export interface FlareModalProps {
  /** Whether the modal is asked for. Once it is not, the modal stays until it has exited. */
  visible: boolean;
  /**
   * The user asked to close the modal, with the back button or Escape, and it has exited. Set
   * `visible` to `false` here: a modal left visible shows again.
   */
  onClose(): void;
  children?: ReactNode;
  /**
   * Played by the content when the modal shows. Defaults to
   * `slide({ from: 'bottom', distance: 24 })`.
   */
  enter?: PresetRef;
  /** Played by the content before the modal is removed. Defaults to `fade()`. */
  exit?: PresetRef;
  /**
   * Played by the backdrop, forwards when the modal shows and back before it is removed. Defaults
   * to `fade({ opacity: 0 })`.
   */
  backdrop?: PresetRef;
  /** How opaque the black backdrop is, 0..1. Defaults to 0.6. */
  backdropOpacity?: number;
}

export const MODAL_DEFAULTS: {
  readonly enter: SlidePreset & PresetCommon;
  readonly exit: FadePreset & PresetCommon;
  readonly backdrop: FadePreset & PresetCommon;
  readonly backdropOpacity: 0.6;
} = {
  enter: /* @__PURE__ */ slide({ from: 'bottom', distance: 24 }),
  exit: /* @__PURE__ */ fade(),
  backdrop: /* @__PURE__ */ fade({ opacity: 0 }),
  backdropOpacity: 0.6,
} as const satisfies Omit<FlareModalProps, 'visible' | 'onClose' | 'children'>;

export interface ModalHandle {
  /** Whether the modal is asked for. It is `false` while the modal exits. */
  open: boolean;
  /** Whether the modal is rendered: while it is open, and until its exit has ended. */
  mounted: boolean;
  /** Changes whenever what is rendered has to be mounted anew. Key the modal by it. */
  epoch: number;
  /** The user asked to close the modal: it exits, and `onClose` is called when that ends. */
  dismiss(): void;
  /** The platform took the modal away itself: it is removed without an exit. */
  closed(): void;
  /** The backdrop has exited. It does nothing while the modal is open. */
  releaseBackdrop(): void;
  /** The content has exited. It does nothing while the modal is open. */
  releaseContent(): void;
}

const BACKDROP = 1;
const CONTENT = 2;

/**
 * Whether a modal shows, from `visible` and from what the user asks of it. A modal that stops
 * being open stays mounted until both its backdrop and its content have exited.
 *
 * `dismiss` starts the same exit while `visible` is still `true`, and `onClose` is called once it
 * has ended. A caller that leaves `visible` as it was gets the modal back, mounted anew.
 */
export function useModal(visible: boolean, onClose: () => void): ModalHandle {
  const [mounted, setMounted] = useState(visible);
  const [dismissed, setDismissed] = useState(false);
  const [epoch, setEpoch] = useState(0);
  if (visible && !mounted) setMounted(true);
  // The caller closed it first, so the exit that runs is theirs and `onClose` has nothing to say.
  if (!visible && dismissed) setDismissed(false);
  const open = visible && !dismissed;

  const live = useRef({ visible, open, mounted, onClose, exited: 0, gone: false });
  const s = live.current;

  // An insertion effect runs before every layout effect of the commit, so a part that reports its
  // release from its own layout effect, as one with nothing to play does, sees this render.
  useInsertionEffect(() => {
    s.visible = visible;
    s.open = open;
    s.mounted = mounted;
    s.onClose = onClose;
  });

  useLayoutEffect(() => {
    s.gone = false;
    return () => {
      // The parts that unmount with the modal report their release. There is nothing left to end.
      s.gone = true;
    };
  }, [s]);

  useLayoutEffect(() => {
    if (!open || s.exited === 0) return;
    // A part that has exited is gone for good, so a modal that comes back after one mounts anew.
    s.exited = 0;
    setEpoch((n) => n + 1);
  }, [s, open]);

  const closed = useCallback(() => {
    if (s.gone || !s.mounted) return;
    s.mounted = false;
    s.exited = 0;
    setMounted(false);
    setDismissed(false);
    setEpoch((n) => n + 1);
    // Still asked for, so it was the user who closed it.
    if (s.visible) s.onClose();
  }, [s]);

  const release = useCallback(
    (part: number) => {
      if (s.gone || !s.mounted || s.open) return;
      s.exited |= part;
      if (s.exited === (BACKDROP | CONTENT)) closed();
    },
    [s, closed],
  );
  const releaseBackdrop = useCallback(() => release(BACKDROP), [release]);
  const releaseContent = useCallback(() => release(CONTENT), [release]);
  const dismiss = useCallback(() => {
    if (s.open) setDismissed(true);
  }, [s]);

  return { open, mounted, epoch, dismiss, closed, releaseBackdrop, releaseContent };
}
