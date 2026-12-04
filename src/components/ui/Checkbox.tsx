// src/components/ui/Checkbox.tsx
import React, { useId } from 'react';

export interface CheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: React.ReactNode;
  description?: string;
  boxed?: boolean;
}

export const Checkbox: React.FC<CheckboxProps> = ({
  label,
  description,
  boxed = false,
  checked,
  disabled,
  id,
  className = '',
  ...rest
}) => {
  const generatedId = useId();
  const checkboxId = id || generatedId;

  return (
    <label
      htmlFor={checkboxId}
      className={`min-h-[44px] flex items-start gap-3 transition-colors duration-150 ${
        disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
      } ${
        boxed
          ? `p-3 rounded-md border ${
              checked
                ? 'bg-primary-soft border-primary text-text-primary'
                : 'bg-surface border-border hover:bg-surface-muted text-text-primary'
            }`
          : 'py-1.5'
      } ${className}`}
    >
      <input
        id={checkboxId}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        className="w-5 h-5 mt-0.5 rounded-sm border-border-strong text-primary accent-primary shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        {...rest}
      />
      <span className="space-y-0.5 min-w-0 flex-1">
        <span
          className={`block text-sm leading-relaxed ${
            checked && boxed ? 'font-semibold text-primary-text' : 'font-medium text-text-primary'
          }`}
        >
          {label}
        </span>
        {description && (
          <span className="block text-sm text-text-secondary leading-relaxed">
            {description}
          </span>
        )}
      </span>
    </label>
  );
};
