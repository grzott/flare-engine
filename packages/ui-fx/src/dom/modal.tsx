import { type CSSProperties, type ReactNode, useCallback, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PresetRef } from '../core/registry';
import { ListRow } from '../runtime/list-rows';
import { type FlareModalProps, MODAL_DEFAULTS, type ModalHandle, useModal } from '../runtime/modal';
import { FlareContext, type FlareContextValue, useFlareContext } from '../runtime/provider-context';
import { FlareDiv } from './wrappers';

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
}

function Layers(props: LayersProps): ReactNode {
  const { dialog, modal, children, enter, exit, backdrop, backdropOpacity } = props;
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
        <FlareDiv style={backdropStyle} enter={backdrop} exit={backdrop} holdSpace />
      </ListRow>
      <ListRow isPresent={modal.open} release={modal.releaseContent}>
        <FlareDiv style={CONTENT_STYLE} enter={enter} exit={exit} holdSpace>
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

function Dialog(props: Omit<LayersProps, 'dialog'>): ReactNode {
  const { modal } = props;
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

  return (
    <dialog
      ref={attach}
      data-flare-modal=""
      style={DIALOG_STYLE}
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
      {dialog !== null && <Layers dialog={dialog} {...props} />}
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
 * `onClose`. So does a dialog the browser closed itself, without the exit.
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
    >
      {children}
    </Dialog>
  );
}
