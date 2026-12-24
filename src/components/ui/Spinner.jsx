import { Loader2 } from 'lucide-react';

export function Spinner({ size = 18, className = '' }) {
  return <Loader2 size={size} className={`animate-spin text-primary ${className}`} aria-hidden="true" />;
}

export function LoadingScreen({ label = 'Loading PayMe…' }) {
  return (
    <div className="flex h-full min-h-screen flex-col items-center justify-center gap-3 bg-app" role="status">
      <Spinner size={26} />
      <p className="text-body text-subtle">{label}</p>
    </div>
  );
}
