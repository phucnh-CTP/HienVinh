// src/components/ui/Alert.tsx
import React from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';

export type AlertVariant = 'info' | 'success' | 'warning' | 'danger';

export interface AlertProps {
  variant?: AlertVariant;
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

const VARIANT_STYLES: Record<
  AlertVariant,
  { box: string; iconColor: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  info: {
    box: 'bg-info-soft border-info-border text-text-primary',
    iconColor: 'text-info',
    Icon: Info,
  },
  success: {
    box: 'bg-success-soft border-success-border text-success-text',
    iconColor: 'text-success',
    Icon: CheckCircle2,
  },
  warning: {
    box: 'bg-warning-soft border-warning-border text-warning-text',
    iconColor: 'text-warning',
    Icon: AlertTriangle,
  },
  danger: {
    box: 'bg-danger-soft border-danger-border text-danger-text',
    iconColor: 'text-danger',
    Icon: ShieldAlert,
  },
};

export const Alert: React.FC<AlertProps> = ({
  variant = 'info',
  title,
  children,
  action,
  className = '',
}) => {
  const style = VARIANT_STYLES[variant];
  const IconComp = style.Icon;

  return (
    <div
      role={variant === 'danger' || variant === 'warning' ? 'alert' : 'status'}
      className={`flex items-start gap-3 p-4 border rounded-md text-sm ${style.box} ${className}`}
    >
      <IconComp className={`w-5 h-5 shrink-0 mt-0.5 ${style.iconColor}`} aria-hidden="true" />
      <div className="space-y-1 flex-1 min-w-0">
        {title && <div className="text-base font-bold">{title}</div>}
        <div className="leading-relaxed">{children}</div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};
