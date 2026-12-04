// src/components/ui/Tooltip.tsx
import React, { useId, useState } from 'react';

export interface TooltipProps {
  content: string;
  children: React.ReactElement;
  position?: 'right' | 'top' | 'bottom';
  disabled?: boolean;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  position = 'right',
  disabled = false,
}) => {
  const [visible, setVisible] = useState(false);
  const tooltipId = useId();

  if (disabled || !content) {
    return children;
  }

  const posClasses =
    position === 'right'
      ? 'left-full top-1/2 -translate-y-1/2 ml-2'
      : position === 'top'
      ? 'bottom-full left-1/2 -translate-x-1/2 mb-2'
      : 'top-full left-1/2 -translate-x-1/2 mt-2';

  return (
    <div
      className="relative inline-flex"
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
    >
      {React.cloneElement(children as React.ReactElement<any>, {
        'aria-describedby': visible ? tooltipId : undefined,
      })}
      {visible && (
        <span
          id={tooltipId}
          role="tooltip"
          className={`pointer-events-none absolute z-50 ${posClasses} px-2.5 py-1.5 text-xs font-medium text-white bg-text-primary rounded-sm shadow-level-2 whitespace-nowrap`}
        >
          {content}
        </span>
      )}
    </div>
  );
};
