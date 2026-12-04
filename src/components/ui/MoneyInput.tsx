// src/components/ui/MoneyInput.tsx
import React, { useId } from 'react';

export interface MoneyInputProps {
  label?: string;
  value: number | string;
  onChange: (rawValue: string, numericValue: number) => void;
  placeholder?: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  disabled?: boolean;
  id?: string;
}

/**
 * Đọc nhanh số tiền sang tiếng Việt ngắn gọn:
 * Ví dụ: 500000000 -> "500 triệu đồng", 1500000000 -> "1,5 tỷ đồng", 2600000 -> "2,6 triệu đồng"
 */
export function formatQuickVietnameseMoney(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '';

  if (amount >= 1_000_000_000) {
    const billions = amount / 1_000_000_000;
    const formatted = Number.isInteger(billions)
      ? String(billions)
      : billions.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
    return `${formatted} tỷ đồng`;
  }

  if (amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    const formatted = Number.isInteger(millions)
      ? String(millions)
      : millions.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
    return `${formatted} triệu đồng`;
  }

  if (amount >= 1_000) {
    const thousands = amount / 1_000;
    const formatted = Number.isInteger(thousands)
      ? String(thousands)
      : thousands.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
    return `${formatted} nghìn đồng`;
  }

  return `${amount.toLocaleString('vi-VN')} đồng`;
}

function formatDotThousands(digitsOnly: string): string {
  if (!digitsOnly) return '';
  const normalized = digitsOnly.replace(/^0+(?=\d)/, '');
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export const MoneyInput: React.FC<MoneyInputProps> = ({
  label,
  value,
  onChange,
  placeholder = 'Để trống hoặc nhập số tiền',
  hint,
  error,
  required,
  disabled,
  id,
}) => {
  const generatedId = useId();
  const inputId = id || generatedId;
  const feedbackId = `${inputId}-feedback`;

  const rawDigits =
    value === '' || value === undefined || value === null
      ? ''
      : String(value).replace(/[^\d]/g, '');

  const displayFormatted = formatDotThousands(rawDigits);
  const numericValue = rawDigits === '' ? 0 : Number(rawDigits);
  const quickReading =
    rawDigits !== '' && numericValue > 0 ? formatQuickVietnameseMoney(numericValue) : '';

  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={inputId} className="block text-sm font-semibold text-text-primary">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <input
          id={inputId}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          required={required}
          disabled={disabled}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error || hint || quickReading ? feedbackId : undefined}
          value={displayFormatted}
          onChange={(e) => {
            const digits = e.target.value.replace(/[^\d]/g, '');
            if (digits === '') {
              onChange('', 0);
              return;
            }
            const normalizedDigits = digits.replace(/^0+(?=\d)/, '');
            const num = Number(normalizedDigits);
            onChange(normalizedDigits, Number.isNaN(num) ? 0 : num);
          }}
          placeholder={placeholder}
          className={`w-full min-h-[44px] pl-3.5 pr-16 py-2 text-base tabular-nums font-mono text-text-primary bg-surface border rounded-md transition-colors duration-150 placeholder:font-sans placeholder:text-text-muted focus:outline-none focus-visible:ring-2 ${
            error
              ? 'border-danger focus-visible:border-danger focus-visible:ring-danger/20'
              : 'border-border-strong focus-visible:border-primary focus-visible:ring-primary/20'
          } ${disabled ? 'bg-surface-muted text-text-disabled cursor-not-allowed opacity-70' : ''}`}
        />
        <span
          className="absolute right-3.5 text-sm font-semibold text-text-secondary pointer-events-none"
          aria-hidden="true"
        >
          VNĐ
        </span>
      </div>
      {error ? (
        <p id={feedbackId} className="text-sm text-danger-text font-medium" role="alert">
          {error}
        </p>
      ) : (
        <div id={feedbackId} className="space-y-0.5">
          {quickReading && (
            <p className="text-sm font-semibold text-primary-text tabular-nums">{quickReading}</p>
          )}
          {hint && <p className="text-sm text-text-secondary leading-relaxed">{hint}</p>}
        </div>
      )}
    </div>
  );
};
