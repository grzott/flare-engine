export const UI_FX_ENTRY = 'dom';

export {
  createFlareComponent,
  type FlareComponent,
  type FlareHost,
  type FlareHostProps,
} from './dom/create-flare-component';
export { FlareList, type FlareListProps } from './dom/flare-list';
export { FlareModal } from './dom/modal';
export { FlareProvider, type FlareProviderProps } from './dom/provider';
export { FlareToaster } from './dom/toaster';
export { FlareTooltip } from './dom/tooltip';
export { type FlareFx, useFlareFx } from './dom/use-flare-fx';
export { FlareButton, FlareDiv, FlareImg, FlareLi, FlareSpan } from './dom/wrappers';
export { FlareFxHost, type FlareFxHostProps } from './fx/web/host';
export type { FxEvent, ProgressSource, ReducedMotionSource } from './runtime/contracts';
export type { FlareElementOptions } from './runtime/element';
export type { FlareModalProps } from './runtime/modal';
export { FlarePresence, usePresence } from './runtime/presence';
export {
  createToastStore,
  type ToastFunction,
  type ToastOptions,
  type ToastQueueMode,
  type ToastRecord,
  type ToastStore,
  toast,
} from './runtime/toast-store';
export type { FlareToasterProps } from './runtime/toaster';
export type { FlareTooltipProps, TooltipTrigger } from './runtime/tooltip';
