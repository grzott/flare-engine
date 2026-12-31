import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import type { PresetRef } from '../core/registry';
import { ListRow } from '../runtime/list-rows';
import { MODAL_DEFAULTS, type ModalHandle, useModal } from '../runtime/modal';
import { FlareContext, type FlareContextValue, useFlareContext } from '../runtime/provider-context';
import { lockPageScroll, unlockPageScroll } from './scroll-lock';
import { FlareDiv } from './wrappers';

export interface FlareModalProps {
  /** Whether the modal is asked for. Once it is not, the modal stays until it has exited. */
  visible: boolean;
  /**
   * The user asked to close the modal, with Escape or, with `dismissOnBackdrop`, a click on the
   * backdrop, and it has exited. Set `visible` to `false` here: a modal left visible shows again.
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
  /**
   * The name of the dialog, for a modal that shows no title. A modal needs a name: give it this or
   * `aria-labelledby`.
   */
  'aria-label'?: string;
  /**
   * The `id` of the element inside the modal that is its title. A modal needs a name: give it this
   * or `aria-label`.
   */
  'aria-labelledby'?: string;
  /** The `id` of the element inside the modal that describes it. */
  'aria-describedby'?: string;
  /** The class of the element around `children`, the one that plays `enter` and `exit`. */
  className?: string;
  /**
   * Whether a click on the backdrop closes the modal, as Escape does: it exits, and `onClose` is
   * then called. A click inside the content does not, nor one that began there. Escape remains the
   * way out by keyboard. Defaults to `false`.
   */
  dismissOnBackdrop?: boolean;
  /**
   * Whether the page behind the modal is kept from scrolling, from when the modal shows until its
   * exit has ended. The scroll position is kept, and where the page's scrollbar takes up space,
   * that space stays. Of several modals that lock, the last to go releases the page. Defaults to
   * `false`.
   */
  lockScroll?: boolean;
}

// The dialog is only the box the modal is laid out in: it fills the viewport and draws nothing.
const DIALOG_STYLE: CSSProperties = {
  position: 'fixed',
  inset: 0,
  width: '100%',
  height: '100%',
  maxWidth: 'none',
  maxHeight: 'none',
  margin: 0,
  padding: 0,
  border: 'none',
  background: 'transparent',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

// Positioned, or the backdrop, which is, would be painted over it.
const CONTENT_STYLE: CSSProperties = { position: 'relative' };

interface LayersProps {
  dialog: HTMLDialogElement;
  modal: ModalHandle;
  children: ReactNode;
  enter: PresetRef;
  exit: PresetRef;
  backdrop: PresetRef;
  backdropOpacity: number;
  className: string | undefined;
  dismissOnBackdrop: boolean;
}

interface DialogProps extends Omit<LayersProps, 'dialog'> {
  'aria-label': string | undefined;
  'aria-labelledby': string | undefined;
  'aria-describedby': string | undefined;
  lockScroll: boolean;
}

function Layers(props: LayersProps): ReactNode {
  const { dialog, modal, children, enter, exit, backdrop, backdropOpacity } = props;
  const { className, dismissOnBackdrop } = props;
  const parent = useFlareContext();
  const value = useMemo<FlareContextValue>(
    () => ({ ...parent, overlay: ({ children: sent }) => createPortal(sent, dialog) }),
    [parent, dialog],
  );
  const backdropStyle = useMemo<CSSProperties>(
    () => ({ position: 'fixed', inset: 0, backgroundColor: `rgba(0, 0, 0, ${backdropOpacity})` }),
    [backdropOpacity],
  );
  // `holdSpace` keeps a part mounted until a snapshot exit has ended, not only until the overlay
  // has taken it over: the host that draws the exit is unmounted with the modal.
  const layers = (
    <>
      <ListRow isPresent={modal.open} release={modal.releaseBackdrop}>
        {/* On the backdrop, not the dialog: a drag that starts in the content and ends outside
            it clicks the dialog, the ancestor both have in common. */}
        <FlareDiv
          style={backdropStyle}
          enter={backdrop}
          exit={backdrop}
          holdSpace
          onClick={dismissOnBackdrop ? modal.dismiss : undefined}
        />
      </ListRow>
      <ListRow isPresent={modal.open} release={modal.releaseContent}>
        <FlareDiv className={className} style={CONTENT_STYLE} enter={enter} exit={exit} holdSpace>
          {children}
        </FlareDiv>
      </ListRow>
    </>
  );
  return (
    <FlareContext.Provider value={value}>
      {parent.hostFactory === null ? layers : parent.hostFactory(layers, dialog)}
    </FlareContext.Provider>
  );
}

function Dialog(props: DialogProps): ReactNode {
  const {
    'aria-label': label,
    'aria-labelledby': labelledBy,
    'aria-describedby': describedBy,
    lockScroll,
    ...layers
  } = props;
  const { modal } = layers;
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  /** Whether the dialog is being closed here, and not by the browser. */
  const closing = useRef(false);

  // The dialog is shown as it is attached, before anything in it mounts: what is focused then is
  // the opener, and not yet a child that takes focus as it mounts.
  const attach = useCallback((node: HTMLDialogElement) => {
    const opener = document.activeElement;
    closing.current = false;
    node.showModal();
    setDialog(node);
    return () => {
      closing.current = true;
      node.close();
      // After the commit that removes the dialog: React ends a commit by putting focus back where
      // it found it, which is not on the opener.
      queueMicrotask(() => {
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      });
    };
  }, []);

  // For as long as the dialog is mounted, which is until the exit has ended, however it ends.
  useLayoutEffect(() => {
    if (!lockScroll) return;
    lockPageScroll();
    return unlockPageScroll;
  }, [lockScroll]);

  return (
    <dialog
      ref={attach}
      data-flare-modal=""
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      // Not before it is shown: a served dialog is closed until it hydrates, and an inline
      // `display` would make it a box over the page. A strict policy would block the attribute too.
      style={dialog === null ? undefined : DIALOG_STYLE}
      onCancel={(event) => {
        // Only its own: a `cancel` bubbles from a file input inside it.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        modal.dismiss();
      }}
      onClose={(event) => {
        // Not while it is open: the `close` queued by an earlier `close()` arrives after the
        // dialog was shown again, as when StrictMode runs the ref twice.
        if (event.target === event.currentTarget && !closing.current && !event.currentTarget.open)
          modal.closed();
      }}
    >
      {/* Its children wait for the dialog itself: they portal into it and append a canvas to it. */}
      {dialog !== null && <Layers dialog={dialog} {...layers} />}
    </dialog>
  );
}

/**
 * Shows `children` in a modal `<dialog>`, over a black backdrop, with no styling of its own.
 *
 * The dialog is rendered in place and shown with `showModal()`, so it is in the top layer, makes
 * the page behind it inert and keeps focus inside. It fills the viewport, draws nothing itself
 * and centres its content. The browser's own `dialog::backdrop` is not the backdrop of the modal,
 * and no preset moves it: style it away under `dialog[data-flare-modal]::backdrop`.
 *
 * The content plays `enter` when `visible` becomes `true`, and `exit` when it becomes `false`,
 * while the backdrop plays `backdrop` forwards and back. The dialog is closed and removed once
 * both have ended, and focus then returns to the element that had it when the modal showed.
 * Escape is not left to close the dialog at once: the modal exits the same way, and then calls
 * `onClose`. So does a dialog the browser closed itself, without the exit. With
 * `dismissOnBackdrop` a click on the backdrop closes the modal as Escape does.
 *
 * The page behind an open dialog is inert but still scrolls. With `lockScroll` it does not, from
 * when the modal shows until its exit has ended: the root element is given `overflow: hidden`
 * from script, and its own inline styles are put back afterwards.
 *
 * The dialog has no name of its own: give it one with `aria-label`, or with `aria-labelledby` and
 * the `id` of its title. `aria-describedby` goes to the dialog too, and `className` to the
 * element around `children`.
 *
 * What is in the top layer covers everything outside it. So the modal is the overlay of what is
 * inside it, a `FlareToaster` or a `FlareTooltip`, and under a `FlareFxHost` it mounts a host of
 * its own, whose canvas is in the dialog, for the snapshot presets played inside it and by it.
 */
export function FlareModal({
  visible,
  onClose,
  children,
  enter = MODAL_DEFAULTS.enter,
  exit = MODAL_DEFAULTS.exit,
  backdrop = MODAL_DEFAULTS.backdrop,
  backdropOpacity = MODAL_DEFAULTS.backdropOpacity,
  'aria-label': label,
  'aria-labelledby': labelledBy,
  'aria-describedby': describedBy,
  className,
  dismissOnBackdrop = false,
  lockScroll = false,
}: FlareModalProps): ReactNode {
  const modal = useModal(visible, onClose);
  if (!modal.mounted) return null;
  return (
    <Dialog
      key={modal.epoch}
      modal={modal}
      enter={enter}
      exit={exit}
      backdrop={backdrop}
      backdropOpacity={backdropOpacity}
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className={className}
      dismissOnBackdrop={dismissOnBackdrop}
      lockScroll={lockScroll}
    >
      {children}
    </Dialog>
  );
}
