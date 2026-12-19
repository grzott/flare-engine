'use client';

export const UI_FX_ENTRY = 'rn';

export {
  createFlareComponent,
  type FlareComponent,
  type FlareHostProps,
} from './rn/create-flare-component';
export { FlareFlatList, type FlareFlatListProps } from './rn/flare-flat-list';
export { FlareItem, type FlareItemProps } from './rn/flare-item';
export { FlareModal } from './rn/modal';
export { FlareProvider, type FlareProviderProps } from './rn/provider';
export { FlareToaster } from './rn/toaster';
export { FlareTooltip } from './rn/tooltip';
export { type FlareFx, useFlareFx } from './rn/use-flare-fx';
export {
  FlareButton,
  type FlareButtonProps,
  FlareImage,
  FlarePressable,
  FlareText,
  FlareView,
} from './rn/wrappers';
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
