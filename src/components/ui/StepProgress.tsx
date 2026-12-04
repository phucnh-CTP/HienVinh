// src/components/ui/StepProgress.tsx
import React from 'react';
import { CheckCircle2, Circle, Loader2, AlertTriangle, X } from 'lucide-react';
import { Button } from './Button.tsx';
import { Alert } from './Alert.tsx';

export type StepStatus = 'pending' | 'active' | 'done' | 'error';

export interface ProgressStepItem {
  id: string;
  label: string;
  description?: string;
  status: StepStatus;
}

export interface StepProgressProps {
  steps: ProgressStepItem[];
  onCancel?: () => void;
  slowNotice?: string | null;
  className?: string;
}

export const StepProgress: React.FC<StepProgressProps> = ({
  steps,
  onCancel,
  slowNotice,
  className = '',
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`space-y-4 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-base font-bold text-text-primary">
          Đang xử lý yêu cầu tư vấn
        </div>
        {onCancel && (
          <Button
            variant="outline"
            size="sm"
            onClick={onCancel}
            icon={<X className="w-4 h-4" />}
          >
            Hủy
          </Button>
        )}
      </div>

      <ol className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {steps.map((step, index) => {
          const isDone = step.status === 'done';
          const isActive = step.status === 'active';
          const isError = step.status === 'error';

          return (
            <li
              key={step.id}
              aria-current={isActive ? 'step' : undefined}
              className={`p-3.5 rounded-md border flex items-start gap-3 transition-colors duration-150 ${
                isDone
                  ? 'bg-success-soft border-success-border text-success-text'
                  : isActive
                  ? 'bg-primary-soft border-primary text-primary-text'
                  : isError
                  ? 'bg-danger-soft border-danger-border text-danger-text'
                  : 'bg-surface-muted/60 border-border text-text-secondary'
              }`}
            >
              <span className="mt-0.5 shrink-0" aria-hidden="true">
                {isDone ? (
                  <CheckCircle2 className="w-5 h-5 text-success" />
                ) : isActive ? (
                  <Loader2 className="w-5 h-5 text-primary animate-spin" />
                ) : isError ? (
                  <AlertTriangle className="w-5 h-5 text-danger" />
                ) : (
                  <Circle className="w-5 h-5 text-text-muted" />
                )}
              </span>
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-medium text-text-secondary">
                  Bước {index + 1} ·{' '}
                  {isDone
                    ? 'Hoàn tất'
                    : isActive
                    ? 'Đang chạy'
                    : isError
                    ? 'Gián đoạn'
                    : 'Đang chờ'}
                </div>
                <div className="text-sm font-bold text-text-primary leading-snug">
                  {step.label}
                </div>
                {step.description && (
                  <p className="text-xs text-text-secondary leading-relaxed">
                    {step.description}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {slowNotice && <Alert variant="warning">{slowNotice}</Alert>}
    </div>
  );
};
