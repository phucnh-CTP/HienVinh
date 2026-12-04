// src/components/ui/Skeleton.tsx
import React from 'react';

export interface SkeletonProps {
  lines?: number;
  variant?: 'text' | 'card' | 'page';
  className?: string;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  lines = 3,
  variant = 'text',
  className = '',
}) => {
  if (variant === 'page') {
    return (
      <div className={`space-y-6 ${className}`} role="status" aria-busy="true" aria-label="Đang tải nội dung">
        <div className="space-y-2">
          <div className="h-8 w-64 max-w-full bg-surface-muted rounded-md animate-pulse" />
          <div className="h-4 w-96 max-w-full bg-surface-muted rounded-sm animate-pulse" />
        </div>
        <div className="bg-surface border border-border rounded-lg p-6 space-y-4">
          <div className="h-6 w-48 bg-surface-muted rounded-sm animate-pulse" />
          <div className="space-y-3">
            <div className="h-11 w-full bg-surface-muted rounded-md animate-pulse" />
            <div className="h-11 w-full bg-surface-muted rounded-md animate-pulse" />
            <div className="h-24 w-full bg-surface-muted rounded-md animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'card') {
    return (
      <div
        className={`p-5 bg-surface border border-border rounded-lg space-y-3 animate-pulse ${className}`}
        aria-busy="true"
      >
        <div className="h-5 w-1/3 bg-surface-muted rounded-sm" />
        <div className="h-4 w-full bg-surface-muted rounded-sm" />
        <div className="h-4 w-3/4 bg-surface-muted rounded-sm" />
      </div>
    );
  }

  return (
    <div className={`space-y-3 animate-pulse ${className}`} aria-busy="true">
      {Array.from({ length: lines }).map((_, idx) => (
        <div
          key={idx}
          className={`h-5 bg-surface-muted rounded-sm ${
            idx === lines - 1 && lines > 1 ? 'w-2/3' : 'w-full'
          }`}
        />
      ))}
    </div>
  );
};
