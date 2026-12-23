import { create } from "zustand";

export type ToastKind = "success" | "error" | "info";

export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastState {
  toasts: ToastItem[];
  show: (message: string, kind?: ToastKind, opts?: { actionLabel?: string; onAction?: () => void; duration?: number }) => void;
  dismiss: (id: number) => void;
}

let seq = 1;

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  show: (message, kind = "info", opts) => {
    const id = seq++;
    const item: ToastItem = { id, kind, message, actionLabel: opts?.actionLabel, onAction: opts?.onAction };
    set({ toasts: [...get().toasts.slice(-3), item] });
    const duration = opts?.duration ?? (kind === "error" ? 4000 : 2600);
    window.setTimeout(() => {
      get().dismiss(id);
    }, duration);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

export const toast = {
  success: (message: string, opts?: { actionLabel?: string; onAction?: () => void }) =>
    useToastStore.getState().show(message, "success", opts),
  error: (message: string) =>
    useToastStore.getState().show(message, "error", { duration: 4500 }),
  info: (message: string, opts?: { actionLabel?: string; onAction?: () => void }) =>
    useToastStore.getState().show(message, "info", opts),
};
