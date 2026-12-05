import { createContext, useContext } from 'react';
import type { IconName } from './Button';

export type ToastTone = 'default' | 'success' | 'error' | 'warning';

export interface ToastOptions {
  message: string;
  tone?: ToastTone;
  icon?: IconName;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

/** Context kept free of native imports so data hooks can raise toasts without pulling in the Toast UI. */
export const ToastContext = createContext<(o: ToastOptions | string) => void>(() => undefined);

export function useToast() {
  return useContext(ToastContext);
}
