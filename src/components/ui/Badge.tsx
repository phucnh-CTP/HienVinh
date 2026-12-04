// src/components/ui/Badge.tsx
import React from 'react';
import { CheckCircle2, AlertTriangle, ShieldAlert, Info } from 'lucide-react';

export type BadgeTone = 'neutral' | 'primary' | 'accent' | 'success' | 'warning' | 'danger';

export interface BadgeProps {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
  hideIcon?: boolean;
}

const TONE_CONFIG: Record<
  BadgeTone,
  {
    classes: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  neutral: {
    classes: 'bg-surface-muted text-text-primary border-border-strong font-medium',
    Icon: Info,
  },
  primary: {
    classes: 'bg-primary-soft text-primary-text border-primary-border font-semibold',
    Icon: CheckCircle2,
  },
  accent: {
    classes: 'bg-accent-soft text-accent-text border-accent-border font-semibold',
    Icon: CheckCircle2,
  },
  success: {
    classes: 'bg-success-soft text-success-text border-success-border font-semibold',
    Icon: CheckCircle2,
  },
  warning: {
    classes: 'bg-warning-soft text-warning-text border-warning-border font-semibold',
    Icon: AlertTriangle,
  },
  danger: {
    classes: 'bg-danger-soft text-danger-text border-danger-border font-semibold',
    Icon: ShieldAlert,
  },
};

export const Badge: React.FC<BadgeProps> = ({
  tone = 'neutral',
  children,
  className = '',
  hideIcon = false,
}) => {
  const config = TONE_CONFIG[tone];
  const IconComp = config.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-sm border text-sm whitespace-nowrap ${config.classes} ${className}`}
    >
      {!hideIcon && <IconComp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
};
