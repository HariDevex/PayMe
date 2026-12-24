import { useState } from 'react';

export function PayMeLogo({ size = 34 }) {
  return (
    <span className="inline-flex items-center gap-2.5" aria-label="PayMe">
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-[10px] bg-primary text-white shadow-sm"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" width={size * 0.62} height={size * 0.62} fill="none">
          <path
            d="M7 19V5h6.2c2.9 0 4.8 1.8 4.8 4.6 0 2.9-1.9 4.7-4.8 4.7H10"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="17.4" cy="17.6" r="1.9" fill="currentColor" />
        </svg>
      </span>
      <span className="text-[19px] font-semibold tracking-tight text-ink">PayMe</span>
    </span>
  );
}

/**
 * Developer logo. Served from `assets/images/haridevx_logo.png` at `/images/haridevx_logo.png`. Falls back to a text wordmark until the asset is supplied.
 */
export function DeveloperLogo({ height = 24, className = '' }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className={`text-label font-semibold tracking-tight text-subtle ${className}`}>
        hariDevX
      </span>
    );
  }
  return (
    <img
      src="/images/haridevx_logo.png"
      alt="hariDevX — developer"
      style={{ height }}
      className={`w-auto object-contain ${className}`}
      onError={() => setFailed(true)}
    />
  );
}
