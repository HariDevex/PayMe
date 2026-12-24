import { CheckCircle2, Info, TriangleAlert, X, XCircle } from 'lucide-react';
import { useToastStore } from '../../stores/toastStore.js';

const styles = {
  success: { box: 'border-success/50', Icon: CheckCircle2, icon: 'text-success' },
  error: { box: 'border-danger/50', Icon: XCircle, icon: 'text-danger' },
  warning: { box: 'border-warning/50', Icon: TriangleAlert, icon: 'text-warning' },
  info: { box: 'border-line', Icon: Info, icon: 'text-primary' },
};

export function ToastProvider() {
  const toasts = useToastStore((state) => state.toasts);
  const dismiss = useToastStore((state) => state.dismiss);

  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-2"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const style = styles[toast.type] ?? styles.info;
        const { Icon } = style;
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border bg-card p-3 shadow-xl ${style.box}`}
            role={toast.type === 'error' ? 'alert' : 'status'}
          >
            <Icon size={17} className={`mt-0.5 shrink-0 ${style.icon}`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              {toast.title && <p className="text-body font-medium text-ink">{toast.title}</p>}
              {toast.message && <p className="mt-0.5 text-helper text-subtle">{toast.message}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              className="rounded p-0.5 text-muted hover:text-ink"
              aria-label="Dismiss notification"
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
