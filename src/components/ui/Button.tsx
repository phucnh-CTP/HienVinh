// src/components/ui/Button.tsx
import React from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant =
  | 'primary'
  | 'accent'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  iconRight?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-white hover:bg-primary-hover active:bg-primary-active border border-transparent shadow-level-1 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:bg-text-disabled disabled:text-white',
  accent:
    'bg-accent text-white hover:bg-accent-hover active:bg-accent-active border border-transparent shadow-level-1 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:bg-text-disabled disabled:text-white',
  secondary:
    'bg-surface-muted text-text-primary hover:bg-border active:bg-border-strong border border-transparent focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:bg-surface-muted disabled:text-text-disabled',
  outline:
    'border border-border-strong bg-surface text-text-primary hover:bg-surface-muted active:bg-border focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:bg-surface-muted disabled:text-text-disabled disabled:border-border',
  ghost:
    'bg-transparent text-text-secondary hover:bg-surface-muted hover:text-text-primary active:bg-border border border-transparent focus-visible:ring-2 focus-visible:ring-primary disabled:text-text-disabled',
  danger:
    'bg-danger text-white hover:bg-danger-hover active:bg-danger-active border border-transparent shadow-level-1 focus-visible:ring-2 focus-visible:ring-danger focus-visible:ring-offset-2 disabled:bg-text-disabled disabled:text-white',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[44px] px-3 py-1.5 text-sm rounded-sm',
  md: 'min-h-[44px] px-4 py-2 text-sm rounded-md',
  lg: 'min-h-[48px] px-6 py-3 text-base rounded-md',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      fullWidth = false,
      loading = false,
      icon,
      iconRight,
      children,
      className = '',
      disabled,
      type = 'button',
      ...rest
    },
    ref
  ) => {
    const isDisabled = Boolean(disabled || loading);

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        className={`inline-flex items-center justify-center gap-2 font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed ${
          VARIANT_CLASSES[variant]
        } ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
        {...rest}
      >
        {loading ? (
          <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
        ) : (
          icon && <span className="shrink-0 inline-flex items-center" aria-hidden="true">{icon}</span>
        )}
        {children !== undefined && children !== null && <span>{children}</span>}
        {!loading && iconRight && (
          <span className="shrink-0 inline-flex items-center" aria-hidden="true">
            {iconRight}
          </span>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';
