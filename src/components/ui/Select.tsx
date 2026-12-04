// src/components/ui/Select.tsx
import React, { useId } from 'react';
import { ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string | null;
  options?: SelectOption[];
}

export const Select: React.FC<SelectProps> = ({
  label,
  hint,
  error,
  options,
  children,
  className = '',
  id,
  disabled,
  ...rest
}) => {
  const generatedId = useId();
  const selectId = id || generatedId;
  const feedbackId = `${selectId}-feedback`;

  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={selectId} className="block text-sm font-semibold text-text-primary">
          {label}
        </label>
      )}
      <div className="relative">
        <select
          id={selectId}
          disabled={disabled}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error || hint ? feedbackId : undefined}
          className={`w-full min-h-[44px] pl-3.5 pr-10 py-2 text-base text-text-primary bg-surface border rounded-md appearance-none transition-colors duration-150 focus:outline-none focus-visible:ring-2 ${
            error
              ? 'border-danger focus-visible:border-danger focus-visible:ring-danger/20'
              : 'border-border-strong focus-visible:border-primary focus-visible:ring-primary/20'
          } ${disabled ? 'bg-surface-muted text-text-disabled cursor-not-allowed opacity-70' : ''} ${className}`}
          {...rest}
        >
          {options
            ? options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))
            : children}
        </select>
        <ChevronDown
          className="w-4 h-4 text-text-secondary pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2"
          aria-hidden="true"
        />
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
};
