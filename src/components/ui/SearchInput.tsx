// src/components/ui/SearchInput.tsx
import React, { useId } from 'react';
import { Search, X } from 'lucide-react';
import { Button } from './Button.tsx';

export interface SearchInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  shortcutHint?: string;
  hint?: string;
}

export const SearchInput = React.forwardRef<HTMLInputElement, SearchInputProps>(
  (
    {
      label,
      value,
      onChange,
      onClear,
      shortcutHint,
      hint,
      placeholder = 'Nhập từ khóa tìm kiếm...',
      className = '',
      id,
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const inputId = id || generatedId;
    const hintId = `${inputId}-hint`;

    return (
      <div className="space-y-1.5">
        {label && (
          <label htmlFor={inputId} className="block text-sm font-semibold text-text-primary">
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          <Search
            className="w-4 h-4 text-text-secondary pointer-events-none absolute left-3.5"
            aria-hidden="true"
          />
          <input
            ref={ref}
            id={inputId}
            type="search"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            aria-describedby={hint ? hintId : undefined}
            className={`w-full min-h-[44px] pl-10 ${
              value || shortcutHint ? 'pr-20' : 'pr-4'
            } py-2 text-base text-text-primary bg-surface border border-border-strong rounded-md transition-colors duration-150 placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 ${className}`}
            {...rest}
          />
          <div className="absolute right-1.5 flex items-center gap-1">
            {value ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onChange('');
                  onClear?.();
                }}
                aria-label="Xóa từ khóa tìm kiếm"
                className="!min-h-[44px] !min-w-[44px] !px-2 text-text-secondary hover:text-text-primary"
                icon={<X className="w-4 h-4" />}
              />
            ) : shortcutHint ? (
              <kbd className="hidden sm:inline-flex items-center px-2 py-0.5 text-xs font-mono font-medium text-text-secondary bg-surface-muted border border-border rounded-sm">
                {shortcutHint}
              </kbd>
            ) : null}
          </div>
        </div>
        {hint && (
          <p id={hintId} className="text-sm text-text-secondary">
            {hint}
          </p>
        )}
      </div>
    );
  }
);

SearchInput.displayName = 'SearchInput';
