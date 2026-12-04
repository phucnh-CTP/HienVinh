// src/components/ui/Textarea.tsx
import React, { useId } from 'react';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string | null;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, hint, error, className = '', id, disabled, ...rest }, ref) => {
    const generatedId = useId();
    const textareaId = id || generatedId;
    const feedbackId = `${textareaId}-feedback`;

    return (
      <div className="space-y-1.5">
        {label && (
          <label
            htmlFor={textareaId}
            className="block text-sm font-semibold text-text-primary"
          >
            {label}
          </label>
        )}
        <textarea
          ref={ref}
          id={textareaId}
          disabled={disabled}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error || hint ? feedbackId : undefined}
          className={`w-full px-3.5 py-2.5 text-base text-text-primary bg-surface border rounded-md transition-colors duration-150 placeholder:text-text-muted leading-relaxed focus:outline-none focus-visible:ring-2 ${
            error
              ? 'border-danger focus-visible:border-danger focus-visible:ring-danger/20'
              : 'border-border-strong focus-visible:border-primary focus-visible:ring-primary/20'
          } ${disabled ? 'bg-surface-muted text-text-disabled cursor-not-allowed opacity-70' : ''} ${className}`}
          {...rest}
        />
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

Textarea.displayName = 'Textarea';
