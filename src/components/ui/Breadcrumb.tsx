// src/components/ui/Breadcrumb.tsx
import React from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from './Button.tsx';

export interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
}

export interface BreadcrumbProps {
  items: BreadcrumbItem[];
  className?: string;
}

export const Breadcrumb: React.FC<BreadcrumbProps> = ({ items, className = '' }) => {
  if (items.length === 0) return null;

  return (
    <nav aria-label="Đường dẫn" className={className}>
      <ol className="flex flex-wrap items-center gap-1 text-sm text-text-secondary">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={`${item.label}-${idx}`} className="inline-flex items-center gap-1 min-w-0">
              {idx > 0 && (
                <ChevronRight
                  className="w-4 h-4 text-text-muted shrink-0"
                  aria-hidden="true"
                />
              )}
              {isLast || !item.onClick ? (
                <span
                  aria-current={isLast ? 'page' : undefined}
                  className={`truncate max-w-[260px] sm:max-w-md ${
                    isLast ? 'font-semibold text-text-primary' : 'text-text-secondary'
                  }`}
                >
                  {item.label}
                </span>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={item.onClick}
                  className="!px-2 !py-1 !min-h-[36px] text-text-secondary hover:text-primary-text font-medium"
                >
                  {item.label}
                </Button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
