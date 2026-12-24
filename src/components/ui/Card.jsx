export function Card({ children, className = '', ...props }) {
  return (
    <div className={`surface p-[18px] ${className}`} {...props}>
      {children}
    </div>
  );
}

export function CardTitle({ children, action, className = '' }) {
  return (
    <div className={`mb-4 flex items-center justify-between gap-3 ${className}`}>
      <h2 className="text-card-title text-ink">{children}</h2>
      {action}
    </div>
  );
}
