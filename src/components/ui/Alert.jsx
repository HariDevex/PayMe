import { AlertCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react';

const styles = {
  info: {
    box: 'border-primary/40 bg-primary/10 text-ink',
    Icon: Info,
    icon: 'text-primary',
  },
  success: {
    box: 'border-success/40 bg-success/10 text-ink',
    Icon: CheckCircle2,
    icon: 'text-success',
  },
  warning: {
    box: 'border-warning/40 bg-warning/10 text-ink',
    Icon: TriangleAlert,
    icon: 'text-warning',
  },
  error: {
    box: 'border-danger/40 bg-danger/10 text-ink',
    Icon: AlertCircle,
    icon: 'text-danger',
  },
};

export function Alert({ type = 'info', title, children, className = '' }) {
  const style = styles[type] ?? styles.info;
  const { Icon } = style;
  return (
    <div className={`flex gap-2.5 rounded-lg border px-3 py-2.5 text-body ${style.box} ${className}`} role="alert">
      <Icon size={16} className={`mt-0.5 shrink-0 ${style.icon}`} aria-hidden="true" />
      <div className="min-w-0 space-y-0.5">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className="text-subtle">{children}</div>}
      </div>
    </div>
  );
}
