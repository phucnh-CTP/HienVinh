// src/components/UpgradePaywallModal.tsx
// Hộp thoại nâng cấp gói thống nhất toàn ứng dụng (B5).
// Giọng văn điềm tĩnh, giải thích rõ giới hạn đang gặp và quyền lợi gói cao hơn; không tạo áp lực giả.

import React from 'react';
import { ArrowUpRight, CheckCircle2, Sparkles } from 'lucide-react';
import { Alert, Badge, Button, Modal } from './ui/index.ts';
import type { PlanCode, ServicePlan } from '../types.ts';
import { FEATURE_KEY_LABELS, formatVndCurrency, PLAN_CODE_LABELS } from '../billingLabels.ts';

export interface UpgradePaywallContext {
  featureKey: string;
  requiredPlanCode: PlanCode;
  customMessage?: string;
}

interface UpgradePaywallModalProps {
  open: boolean;
  context: UpgradePaywallContext | null;
  plans: ServicePlan[];
  currentPlanCode: PlanCode;
  onClose: () => void;
  onGoToPlans: (highlightPlan: PlanCode) => void;
}

export const UpgradePaywallModal: React.FC<UpgradePaywallModalProps> = ({
  open,
  context,
  plans,
  currentPlanCode,
  onClose,
  onGoToPlans,
}) => {
  if (!context) return null;

  const featureMeta = FEATURE_KEY_LABELS[context.featureKey] || {
    title: 'Tính năng thuộc gói dịch vụ cao hơn',
    benefit: 'Nâng cấp gói để mở rộng hạn mức sử dụng và mở khóa các công cụ tư vấn chuyên sâu.',
    defaultPlan: context.requiredPlanCode === 'SPECIAL' ? 'SPECIAL' : 'ADVANCED',
  };

  const targetCode: PlanCode =
    context.requiredPlanCode && context.requiredPlanCode !== 'BASIC'
      ? context.requiredPlanCode
      : featureMeta.defaultPlan;

  const targetPlan = plans.find((p) => p.code === targetCode);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={featureMeta.title}
      description={`Tài khoản của bạn hiện đang dùng ${PLAN_CODE_LABELS[currentPlanCode] || currentPlanCode}.`}
      size="md"
    >
      <div className="space-y-4">
        <Alert variant="info" title="Vì sao cần nâng cấp gói?">
          {context.customMessage || featureMeta.benefit}
        </Alert>

        {targetPlan && (
          <div className="rounded-md border border-primary-border bg-primary-soft/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />
                <span className="text-base font-bold text-text-primary">{targetPlan.name}</span>
                {targetPlan.badgeLabel && (
                  <Badge tone="accent" hideIcon>
                    {targetPlan.badgeLabel}
                  </Badge>
                )}
              </div>
              <div className="text-right">
                <div className="text-lg font-bold font-mono tabular-nums text-primary-text">
                  {formatVndCurrency(targetPlan.monthlyPriceVnd)}
                  <span className="text-xs font-sans font-normal text-text-secondary"> / tháng</span>
                </div>
                {targetPlan.yearlyPriceVnd > 0 && (
                  <div className="text-xs text-text-secondary">
                    Hoặc {formatVndCurrency(targetPlan.yearlyPriceVnd)} / năm
                  </div>
                )}
              </div>
            </div>

            <p className="text-sm text-text-secondary">{targetPlan.shortDescription}</p>

            <ul className="space-y-1.5 text-sm text-text-primary">
              {targetPlan.features.slice(0, 5).map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="text-xs text-text-secondary">
          Dữ liệu hồ sơ và lịch sử tra cứu của bạn luôn được giữ nguyên. Nếu nâng cấp giữa kỳ từ gói trả phí khác, hệ thống sẽ tự động khấu trừ theo ngày còn lại.
        </p>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border">
          <Button variant="secondary" onClick={onClose}>
            Để sau
          </Button>
          <Button
            variant="primary"
            icon={<ArrowUpRight className="w-4 h-4" />}
            onClick={() => {
              onClose();
              onGoToPlans(targetCode);
            }}
          >
            Xem gói và nâng cấp
          </Button>
        </div>
      </div>
    </Modal>
  );
};
