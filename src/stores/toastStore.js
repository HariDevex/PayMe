import { create } from 'zustand';

let nextId = 1;

export const useToastStore = create((set) => ({
  toasts: [],
  push({ type = 'info', title, message, duration = 4500 }) {
    const id = nextId++;
    set((state) => ({ toasts: [...state.toasts, { id, type, title, message }] }));
    if (duration > 0) {
      setTimeout(() => {
        set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
      }, duration);
    }
    return id;
  },
  dismiss(id) {
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
  },
}));

export function toast(options) {
  return useToastStore.getState().push(options);
}
