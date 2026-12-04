// src/components/ui/Input.tsx
import React, { useId } from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string | null;
  monoCode?: boolean;
  rightElement?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      hint,
      error,
      monoCode = false,
      rightElement,
      className = '',
      id,
      disabled,
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const inputId = id || generatedId;
    const feedbackId = `${inputId}-feedback`;

    return (
      <div className="space-y-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="block text-sm font-semibold text-text-primary"
          >
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          <input
            ref={ref}
            id={inputId}
            disabled={disabled}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={error || hint ? feedbackId : undefined}
            className={`w-full min-h-[44px] px-3.5 py-2 text-base text-text-primary bg-surface border rounded-md transition-colors duration-150 placeholder:text-text-muted focus:outline-none focus-visible:ring-2 ${
              error
                ? 'border-danger focus-visible:border-danger focus-visible:ring-danger/20'
                : 'border-border-strong focus-visible:border-primary focus-visible:ring-primary/20'
            } ${disabled ? 'bg-surface-muted text-text-disabled cursor-not-allowed opacity-70' : ''} ${
              monoCode ? 'font-mono' : ''
            } ${rightElement ? 'pr-24' : ''} ${className}`}
            {...rest}
          />
          {rightElement && (
            <div className="absolute right-1.5 flex items-center">{rightElement}</div>
          )}
        </div>
        {error ? (
          <p id={feedbackId} className="text-sm text-danger-text font-medium" role="alert">
            {error}
          </p>
        ) : hint ? (
          <p id={feedbackId} className="text-sm text-text-secondary leading-relaxed">
            {hint}
          </p>
        ) : null}
      </div>
    );
  }
);

Input.displayName = 'Input';
