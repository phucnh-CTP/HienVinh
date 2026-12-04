// src/components/ui/Tabs.tsx
import React, { useId, useRef } from 'react';

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
}

export interface TabsProps<T extends string = string> {
  items: TabItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  className?: string;
}

export function Tabs<T extends string = string>({
  items,
  activeId,
  onChange,
  ariaLabel = 'Danh mục lựa chọn',
  className = '',
}: TabsProps<T>) {
  const baseId = useId();
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const focusAndSelect = (targetIndex: number) => {
    const target = items[targetIndex];
    if (!target) return;
    onChange(target.id);
    buttonRefs.current[targetIndex]?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (items.length <= 1) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      focusAndSelect((index + 1) % items.length);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusAndSelect((index - 1 + items.length) % items.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusAndSelect(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusAndSelect(items.length - 1);
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`flex flex-wrap items-center gap-1.5 p-1 bg-surface-muted border border-border rounded-md ${className}`}
    >
      {items.map((item, idx) => {
        const isActive = item.id === activeId;
        const tabId = `${baseId}-tab-${item.id}`;
        const panelId = `${baseId}-panel-${item.id}`;
        return (
          <button
            key={item.id}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            id={tabId}
            role="tab"
            type="button"
            aria-selected={isActive}
            aria-controls={panelId}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`min-h-[var(--density-control-h)] px-3.5 py-2 text-sm font-semibold rounded-sm transition-colors duration-150 text-left sm:whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              isActive
                ? 'bg-surface text-primary-text shadow-level-1 border border-border'
                : 'text-text-secondary hover:text-text-primary hover:bg-surface/60 border border-transparent'
            }`}
          >
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span className="ml-1.5 font-mono tabular-nums text-xs text-text-secondary">
                ({item.count})
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
