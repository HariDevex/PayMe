import { forwardRef } from 'react';

export const Input = forwardRef(function Input({ className = '', invalid, ...props }, ref) {
  return (
    <input
      ref={ref}
      className={`input-base ${className}`}
      aria-invalid={invalid ? 'true' : undefined}
      {...props}
    />
  );
});

export const Textarea = forwardRef(function Textarea({ className = '', invalid, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={`input-base min-h-[84px] resize-y py-2 ${className}`}
      aria-invalid={invalid ? 'true' : undefined}
      {...props}
    />
  );
});

export const Select = forwardRef(function Select({ className = '', invalid, children, ...props }, ref) {
  return (
    <select
      ref={ref}
      className={`input-base pr-8 ${className}`}
      aria-invalid={invalid ? 'true' : undefined}
      {...props}
    >
      {children}
    </select>
  );
});

export function FormField({ label, htmlFor, error, helper, required, children, className = '' }) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {label && (
        <label htmlFor={htmlFor} className="text-label text-subtle">
          {label}
          {required && <span className="ml-0.5 text-danger">*</span>}
        </label>
      )}
      {children}
      {error ? (
        <p className="text-helper text-danger" role="alert">
          {error}
        </p>
      ) : helper ? (
        <p className="text-helper text-muted">{helper}</p>
      ) : null}
    </div>
  );
}
