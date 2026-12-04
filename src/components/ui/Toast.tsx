// src/components/ui/Toast.tsx
import React, { useEffect } from 'react';
import { X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Button } from './Button.tsx';

export interface ToastProps {
  message: string | null;
  variant?: 'info' | 'success' | 'warning' | 'danger';
  onClose: () => void;
}

export const Toast: React.FC<ToastProps> = ({ message, variant = 'info', onClose }) => {
  useEffect(() => {
    if (!message) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [message, onClose]);

  const isWarning = variant === 'warning';
  const isDanger = variant === 'danger';
  const isSuccess = variant === 'success';

  return (
    <AnimatePresence>
      {message && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          className={`fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 max-w-md flex items-start gap-3 p-4 rounded-md border shadow-level-3 text-sm ${
            isDanger
              ? 'bg-danger-soft border-danger-border text-danger-text'
              : isWarning
              ? 'bg-warning-soft border-warning-border text-warning-text'
              : isSuccess
              ? 'bg-success-soft border-success-border text-success-text'
              : 'bg-surface border-border-strong text-text-primary'
          }`}
        >
          {isDanger || isWarning ? (
            <AlertTriangle
              className={`w-5 h-5 shrink-0 mt-0.5 ${isDanger ? 'text-danger' : 'text-warning'}`}
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2
              className={`w-5 h-5 shrink-0 mt-0.5 ${isSuccess ? 'text-success' : 'text-primary'}`}
              aria-hidden="true"
            />
          )}
          <div className="flex-1 font-medium leading-relaxed">{message}</div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label="Đóng thông báo"
            className="!px-2 !min-w-[44px] !min-h-[44px]"
            icon={<X className="w-4 h-4" />}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
};
