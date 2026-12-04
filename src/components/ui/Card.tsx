// src/components/ui/Card.tsx
import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
  subtitle?: string;
  headerAction?: React.ReactNode;
  noPadding?: boolean;
  elevated?: boolean;
}

export const Card: React.FC<CardProps> = ({
  title,
  subtitle,
  headerAction,
  noPadding = false,
  elevated = false,
  children,
  className = '',
  ...rest
}) => {
  return (
    <div
      className={`bg-surface border border-border rounded-lg ${
        elevated ? 'shadow-level-2' : 'shadow-level-1'
      } ${noPadding ? '' : 'p-[var(--density-card-pad)]'} ${className}`}
      {...rest}
    >
      {(title || subtitle || headerAction) && (
        <div
          className={`flex flex-col md:flex-row md:items-center md:justify-between gap-3 border-b border-border pb-[var(--density-card-header-pb)] mb-[var(--density-card-header-mb)] ${
            noPadding ? 'px-[var(--density-card-pad)] pt-[var(--density-card-pad)]' : ''
          }`}
        >
          <div className="space-y-1 min-w-0">
            {title && (
              <h2 className="text-lg sm:text-xl font-bold text-text-primary font-display">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="text-sm text-text-secondary leading-relaxed">{subtitle}</p>
            )}
          </div>
          {headerAction && <div className="shrink-0">{headerAction}</div>}
        </div>
      )}
      {children}
    </div>
  );
};
