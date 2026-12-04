// src/components/BillingPlansView.tsx
// Màn hình /goi-dich-vu: So sánh 3 gói dịch vụ, quy trình thanh toán (VNPay/MoMo/VietQR),
// xác nhận tự động gia hạn minh bạch, kiểm tra trạng thái, biên lai giao dịch và "Thuê bao của tôi".

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Phone,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Modal,
  PageHeader,
  Skeleton,
  Tabs,
} from './ui/index.ts';
import type {
  BillingCycle,
  BillingMeResponse,
  PaymentProviderCode,
  PaymentTransactionItem,
  PlanCode,
  ServicePlan,
  SessionUser,
} from '../types.ts';
import {
  BILLING_CYCLE_LABELS,
  formatLimitText,
  formatVndCurrency,
  PAYMENT_PROVIDER_LABELS,
  PAYMENT_STATUS_LABELS,
  PLAN_CODE_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
} from '../billingLabels.ts';

interface CheckoutPreview {
  targetPlan: ServicePlan;
  billingCycle: BillingCycle;
  actionType: 'UPGRADE' | 'RENEW' | 'DOWNGRADE_NEXT_CYCLE' | 'SAME_PLAN';
  baseAmountVnd: number;
  prorationCreditVnd: number;
  subtotalAfterProrationVnd: number;
  vatEnabled: boolean;
  vatRatePercent: number;
  vatAmountVnd: number;
  totalAmountVnd: number;
  newExpiresAt: string;
  prorationNote: string | null;
}

interface ActiveCheckoutSession {
  transaction: PaymentTransactionItem;
  checkout: {
    provider: PaymentProviderCode;
    isMock: boolean;
    paymentUrl: string | null;
    qrPayload: string | null;
    bankTransferInfo: {
      bankName: string;
      bankBin: string;
      accountNo: string;
      accountName: string;
      transferContent: string;
      amountVnd: number;
    } | null;
    expiresInSeconds: number;
  };
  preview: CheckoutPreview;
}

interface BillingPlansViewProps {
  token: string;
  user: SessionUser;
  billingMe: BillingMeResponse | null;
  highlightPlan?: PlanCode | null;
  onRefreshBilling: () => Promise<void>;
  onOpenExpertCall: () => void;
  onRequireUpgrade: (featureKey: string, requiredPlanCode: PlanCode, customMessage?: string) => void;
  onNotify: (message: string, tone?: 'success' | 'warning' | 'danger' | 'info') => void;
}

const PLAN_RANK: Record<PlanCode, number> = { BASIC: 1, ADVANCED: 2, SPECIAL: 3 };

function formatDateVi(iso: string | null): string {
  if (!iso) return 'Không giới hạn';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('vi-VN');
}

function formatDateTimeVi(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN');
}

export const BillingPlansView: React.FC<BillingPlansViewProps> = ({
  token,
  user,
  billingMe,
  highlightPlan,
  onRefreshBilling,
  onOpenExpertCall,
  onRequireUpgrade,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'PLANS' | 'SUBSCRIPTION'>('PLANS');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('MONTHLY');
  const [plans, setPlans] = useState<ServicePlan[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Checkout modal & active transaction states
  const [checkoutTarget, setCheckoutTarget] = useState<{ plan: ServicePlan; cycle: BillingCycle } | null>(null);
  const [preview, setPreview] = useState<CheckoutPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<PaymentProviderCode>('VIETQR');
  const [autoRenewConsent, setAutoRenewConsent] = useState(false); // Luôn mặc định KHÔNG đánh dấu sẵn
  const [creatingCheckout, setCreatingCheckout] = useState(false);
  const [activeSession, setActiveSession] = useState<ActiveCheckoutSession | null>(null);
  const [countdownSec, setCountdownSec] = useState(0);
  const [pollingCount, setPollingCount] = useState(0);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [simulatingWebhook, setSimulatingWebhook] = useState(false);

  // Downgrade & Auto-renew confirm dialogs
  const [downgradeTarget, setDowngradeTarget] = useState<PlanCode | null>(null);
  const [confirmAutoRenewToggle, setConfirmAutoRenewToggle] = useState<boolean | null>(null);
  const [mutatingSub, setMutatingSub] = useState(false);

  // Receipt modal
  const [receiptTx, setReceiptTx] = useState<PaymentTransactionItem | null>(null);

  const fetchPlans = useCallback(async () => {
    setLoadingPlans(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/v1/billing/plans');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không tải được bảng giá gói dịch vụ.');
      setPlans(data.plans || []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Lỗi tải danh sách gói dịch vụ.');
    } finally {
      setLoadingPlans(false);
    }
  }, []);

  useEffect(() => {
    fetchPlans();
  }, [fetchPlans]);

  // Chọn phương thức thanh toán khả dụng mặc định theo cấu hình quản trị
  useEffect(() => {
    const cfg = billingMe?.config;
    if (!cfg) return;
    if (cfg.vietqrEnabled) setSelectedProvider('VIETQR');
    else if (cfg.vnpayEnabled) setSelectedProvider('VNPAY');
    else if (cfg.momoEnabled) setSelectedProvider('MOMO');
  }, [billingMe?.config]);

  // Đếm ngược phiên thanh toán đang chờ
  useEffect(() => {
    if (!activeSession || activeSession.transaction.status !== 'PENDING') return;
    const expiresMs = new Date(activeSession.transaction.expiresAt).getTime();
    const updateRemaining = () => {
      const sec = Math.max(0, Math.floor((expiresMs - Date.now()) / 1000));
      setCountdownSec(sec);
    };
    updateRemaining();
    const id = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(id);
  }, [activeSession]);

  const checkTransactionStatus = useCallback(
    async (txCode: string, silent = false) => {
      if (!silent) setCheckingStatus(true);
      try {
        const res = await fetch(`/api/v1/billing/payments/${encodeURIComponent(txCode)}/status`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không kiểm tra được trạng thái giao dịch.');
        const updatedTx: PaymentTransactionItem = data.transaction;
        setActiveSession((prev) => (prev ? { ...prev, transaction: updatedTx } : prev));
        if (updatedTx.status === 'SUCCEEDED') {
          await onRefreshBilling();
          if (!silent) onNotify('Thanh toán đã được xác nhận và gói dịch vụ đã kích hoạt.', 'success');
        }
      } catch (err) {
        if (!silent) onNotify(err instanceof Error ? err.message : 'Không kiểm tra được giao dịch.', 'danger');
      } finally {
        if (!silent) setCheckingStatus(false);
      }
    },
    [onNotify, onRefreshBilling, token]
  );

  // Polling có giới hạn tối đa 6 lần (mỗi 5 giây) khi giao dịch đang PENDING
  useEffect(() => {
    if (!activeSession || activeSession.transaction.status !== 'PENDING') return;
    if (pollingCount >= 6) return;
    const timer = window.setTimeout(() => {
      setPollingCount((c) => c + 1);
      checkTransactionStatus(activeSession.transaction.transactionCode, true);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [activeSession, pollingCount, checkTransactionStatus]);

  const openCheckoutFlow = async (plan: ServicePlan) => {
    setCheckoutTarget({ plan, cycle: billingCycle });
    setAutoRenewConsent(false); // Luôn bắt đầu ở trạng thái chưa chọn
    setActiveSession(null);
    setPollingCount(0);
    setPreview(null);
    setPreviewLoading(true);
    try {
      const res = await fetch('/api/v1/billing/preview-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ planCode: plan.code, billingCycle }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không tính được chi tiết đơn hàng.');
      setPreview(data.preview);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi tính đơn hàng.', 'danger');
      setCheckoutTarget(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleConfirmCheckout = async () => {
    if (!checkoutTarget) return;
    setCreatingCheckout(true);
    try {
      const res = await fetch('/api/v1/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          planCode: checkoutTarget.plan.code,
          billingCycle: checkoutTarget.cycle,
          provider: selectedProvider,
          autoRenewConsent,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không tạo được phiên thanh toán.');
      setActiveSession({
        transaction: data.transaction,
        checkout: data.checkout,
        preview: data.preview,
      });
      setPollingCount(0);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không khởi tạo được thanh toán.', 'danger');
    } finally {
      setCreatingCheckout(false);
    }
  };

  const handleSimulateSandboxWebhook = async (outcome: 'SUCCEEDED' | 'FAILED' | 'CANCELLED') => {
    if (!activeSession) return;
    setSimulatingWebhook(true);
    try {
      const res = await fetch(
        `/api/v1/billing/payments/${encodeURIComponent(activeSession.transaction.transactionCode)}/simulate-webhook`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ outcome }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi mô phỏng xác nhận webhook.');
      await checkTransactionStatus(activeSession.transaction.transactionCode, true);
      await onRefreshBilling();
      if (outcome === 'SUCCEEDED') {
        onNotify('Đã xác nhận webhook mô phỏng thành công và kích hoạt gói dịch vụ.', 'success');
      } else {
        onNotify('Đã ghi nhận trạng thái thanh toán không thành công (mô phỏng).', 'warning');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi mô phỏng webhook.', 'danger');
    } finally {
      setSimulatingWebhook(false);
    }
  };

  const handleScheduleDowngrade = async () => {
    if (!downgradeTarget) return;
    setMutatingSub(true);
    try {
      const res = await fetch('/api/v1/billing/subscription/downgrade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ targetPlanCode: downgradeTarget, billingCycle: 'MONTHLY' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không đặt được lịch hạ gói.');
      onNotify(data.message || 'Đã đặt lịch hạ gói vào cuối chu kỳ hiện tại.', 'success');
      await onRefreshBilling();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi khi đặt lịch hạ gói.', 'danger');
    } finally {
      setMutatingSub(false);
      setDowngradeTarget(null);
    }
  };

  const handleToggleAutoRenew = async () => {
    if (confirmAutoRenewToggle === null) return;
    setMutatingSub(true);
    try {
      const res = await fetch('/api/v1/billing/subscription/auto-renew', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ autoRenew: confirmAutoRenewToggle }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không cập nhật được cài đặt gia hạn.');
      onNotify(data.message || 'Đã cập nhật cài đặt tự động gia hạn.', 'success');
      await onRefreshBilling();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi cập nhật tự động gia hạn.', 'danger');
    } finally {
      setMutatingSub(false);
      setConfirmAutoRenewToggle(null);
    }
  };

  const currentPlanCode: PlanCode = billingMe?.subscription.planCode || 'BASIC';
  const currentRank = PLAN_RANK[currentPlanCode];
  const cfg = billingMe?.config;
  const availableProviders: PaymentProviderCode[] = [];
  if (cfg?.vietqrEnabled ?? true) availableProviders.push('VIETQR');
  if (cfg?.vnpayEnabled ?? true) availableProviders.push('VNPAY');
  if (cfg?.momoEnabled ?? true) availableProviders.push('MOMO');

  const renderUsageBar = (label: string, used: number, limit: number, unit: string) => {
    const unlimited = limit < 0;
    const pct = unlimited ? 0 : limit === 0 ? 100 : Math.min(100, Math.round((used / limit) * 100));
    const toneClass =
      unlimited
        ? 'bg-primary'
        : pct >= 100
          ? 'bg-danger'
          : pct >= 80
            ? 'bg-warning'
            : 'bg-primary';
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="font-medium text-text-primary">{label}</span>
          <span className="font-mono tabular-nums text-xs sm:text-sm text-text-secondary">
            {unlimited
              ? `${used} ${unit} · Không giới hạn`
              : limit === 0
                ? 'Chưa bao gồm trong gói'
                : `${used} / ${limit} ${unit}`}
          </span>
        </div>
        {!unlimited && limit > 0 && (
          <div className="h-2 w-full rounded-full bg-surface-muted overflow-hidden border border-border">
            <div className={`h-full rounded-full transition-all ${toneClass}`} style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Gói dịch vụ và thuê bao"
        description="Chọn gói phù hợp nhu cầu tra cứu văn bản, tính thuế, phiếu hỗ trợ ưu tiên hoặc gọi trực tiếp chuyên gia."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={currentPlanCode === 'SPECIAL' ? 'accent' : currentPlanCode === 'ADVANCED' ? 'primary' : 'neutral'}>
              Đang dùng: {PLAN_CODE_LABELS[currentPlanCode]}
            </Badge>
            <Button
              variant="secondary"
              icon={<Phone className="w-4 h-4" />}
              onClick={() => {
                if (billingMe?.subscription.isInternalBypass || billingMe?.plan.hasDirectExpertCall) {
                  onOpenExpertCall();
                } else {
                  onRequireUpgrade(
                    'DIRECT_EXPERT_CALL',
                    'SPECIAL',
                    'Chức năng gọi trực tiếp chuyên gia thuế nằm trong Gói Đặc biệt. Bạn có thể xem chi tiết gói ngay bên dưới.'
                  );
                }
              }}
            >
              Gọi trực tiếp chuyên gia
            </Button>
          </div>
        }
      />

      <Tabs
        activeId={activeTab}
        onChange={setActiveTab}
        ariaLabel="Chuyển mục gói dịch vụ"
        items={[
          { id: 'PLANS', label: 'So sánh gói dịch vụ' },
          { id: 'SUBSCRIPTION', label: 'Thuê bao của tôi' },
        ]}
      />

      {activeTab === 'PLANS' && (
        <div className="space-y-6">
          {/* Thanh chọn chu kỳ tháng / năm */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-4 shadow-level-1">
            <div className="space-y-0.5">
              <h2 className="text-base font-bold text-text-primary">Chọn chu kỳ thanh toán</h2>
              <p className="text-sm text-text-secondary">
                Thanh toán theo năm giúp tiết kiệm chi phí so với đóng từng tháng (cấu hình bởi quản trị viên).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant={billingCycle === 'MONTHLY' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setBillingCycle('MONTHLY')}
              >
                Theo tháng
              </Button>
              <Button
                variant={billingCycle === 'YEARLY' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setBillingCycle('YEARLY')}
              >
                Theo năm (Tiết kiệm 2 tháng)
              </Button>
            </div>
          </div>

          {loadError && (
            <Alert variant="danger" title="Không tải được gói dịch vụ">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{loadError}</span>
                <Button variant="secondary" size="sm" onClick={fetchPlans}>
                  Thử lại
                </Button>
              </div>
            </Alert>
          )}

          {loadingPlans ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {[1, 2, 3].map((i) => (
                <Card key={i}>
                  <Skeleton lines={7} />
                </Card>
              ))}
            </div>
          ) : plans.length === 0 ? (
            <EmptyState
              title="Chưa có gói dịch vụ nào đang mở"
              description="Vui lòng thử lại sau hoặc liên hệ quản trị viên."
              actionLabel="Tải lại"
              onAction={fetchPlans}
            />
          ) : (
            <>
              {/* Lưới so sánh 3 cột */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
                {plans.map((plan) => {
                  const isCurrent = plan.code === currentPlanCode && !billingMe?.subscription.isInternalBypass;
                  const isHighlighted = highlightPlan ? plan.code === highlightPlan : plan.code === 'ADVANCED';
                  const displayPrice =
                    billingCycle === 'YEARLY' ? plan.yearlyPriceVnd : plan.monthlyPriceVnd;
                  const yearlySaving = Math.max(0, plan.monthlyPriceVnd * 12 - plan.yearlyPriceVnd);
                  const targetRank = PLAN_RANK[plan.code];

                  return (
                    <Card
                      key={plan.code}
                      className={`flex flex-col justify-between h-full transition-shadow ${
                        isHighlighted
                          ? 'border-primary ring-1 ring-primary/30 shadow-level-2'
                          : 'border-border'
                      }`}
                    >
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h3 className="text-lg font-bold text-text-primary font-display">
                              {plan.name}
                            </h3>
                            <p className="text-sm text-text-secondary mt-1">{plan.shortDescription}</p>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {plan.badgeLabel && (
                              <Badge tone={plan.code === 'SPECIAL' ? 'accent' : 'primary'} hideIcon>
                                {plan.badgeLabel}
                              </Badge>
                            )}
                            {isCurrent && <Badge tone="success">Đang dùng</Badge>}
                          </div>
                        </div>

                        <div className="rounded-md bg-surface-muted/70 border border-border p-3.5 space-y-1">
                          <div className="text-2xl font-bold font-mono tabular-nums text-text-primary">
                            {displayPrice === 0 ? 'Miễn phí' : formatVndCurrency(displayPrice)}
                            {displayPrice > 0 && (
                              <span className="text-sm font-sans font-normal text-text-secondary">
                                {' '}
                                / {billingCycle === 'YEARLY' ? 'năm' : 'tháng'}
                              </span>
                            )}
                          </div>
                          {billingCycle === 'YEARLY' && yearlySaving > 0 && (
                            <p className="text-xs font-semibold text-success-text">
                              Tiết kiệm {formatVndCurrency(yearlySaving)} so với đóng hàng tháng
                            </p>
                          )}
                          {displayPrice > 0 && cfg?.vatEnabled && (
                            <p className="text-xs text-text-secondary">
                              Chưa bao gồm thuế GTGT {cfg.vatRatePercent}% (hiển thị chi tiết ở bước xác nhận).
                            </p>
                          )}
                        </div>

                        <ul className="space-y-2 text-sm text-text-primary">
                          {plan.features.map((feat, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <CheckCircle2
                                className="w-4 h-4 text-success shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="pt-5 mt-5 border-t border-border space-y-2">
                        {billingMe?.subscription.isInternalBypass ? (
                          <Badge tone="neutral" className="w-full justify-center py-2">
                            Tài khoản nội bộ (không cần mua gói)
                          </Badge>
                        ) : isCurrent ? (
                          plan.code === 'BASIC' ? (
                            <Button variant="secondary" disabled className="w-full">
                              Gói mặc định đang sử dụng
                            </Button>
                          ) : (
                            <Button
                              variant="secondary"
                              className="w-full"
                              onClick={() => openCheckoutFlow(plan)}
                            >
                              Gia hạn thêm chu kỳ
                            </Button>
                          )
                        ) : targetRank > currentRank ? (
                          <Button
                            variant={isHighlighted ? 'primary' : 'secondary'}
                            className="w-full"
                            icon={<ArrowRight className="w-4 h-4" />}
                            onClick={() => openCheckoutFlow(plan)}
                          >
                            Nâng cấp lên {plan.name}
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            className="w-full"
                            onClick={() => setDowngradeTarget(plan.code)}
                          >
                            Đặt lịch chuyển về {plan.name}
                          </Button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>

              {/* Bảng đối chiếu quyền lợi chi tiết */}
              <Card>
                <div className="space-y-3">
                  <h2 className="text-base font-bold text-text-primary">
                    Bảng đối chiếu quyền lợi theo gói dịch vụ
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm border-collapse min-w-[600px]">
                      <thead>
                        <tr className="border-b border-border bg-surface-muted/70 text-left">
                          <th className="py-2.5 px-3 font-semibold text-text-primary">Quyền lợi</th>
                          {plans.map((p) => (
                            <th key={p.code} className="py-2.5 px-3 font-semibold text-text-primary">
                              {p.name}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        <tr>
                          <td className="py-2.5 px-3 text-text-secondary">Hỏi đáp thuế theo tháng</td>
                          {plans.map((p) => (
                            <td key={p.code} className="py-2.5 px-3 font-mono tabular-nums">
                              {formatLimitText(p.aiMonthlyLimit, 'lượt')}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-3 text-text-secondary">Lưu bảng tính thuế</td>
                          {plans.map((p) => (
                            <td key={p.code} className="py-2.5 px-3 font-mono tabular-nums">
                              {formatLimitText(p.savedCalcLimit, 'bảng')}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-3 text-text-secondary">Cẩm nang chuyên sâu & biểu mẫu</td>
                          {plans.map((p) => (
                            <td key={p.code} className="py-2.5 px-3">
                              {p.hasDeepContent ? 'Mở khóa đầy đủ' : 'Chỉ phần cơ bản'}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-3 text-text-secondary">In / xuất bảng tính nội bộ</td>
                          {plans.map((p) => (
                            <td key={p.code} className="py-2.5 px-3">
                              {p.hasExportPdf ? 'Có' : 'Chưa bao gồm'}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-3 text-text-secondary">Phiếu hỗ trợ ưu tiên / tháng</td>
                          {plans.map((p) => (
                            <td key={p.code} className="py-2.5 px-3 font-mono tabular-nums">
                              {formatLimitText(p.priorityTicketLimit, 'phiếu')}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-3 text-text-secondary">Gọi trực tiếp chuyên gia</td>
                          {plans.map((p) => (
                            <td key={p.code} className="py-2.5 px-3 font-mono tabular-nums">
                              {p.hasDirectExpertCall
                                ? formatLimitText(p.expertCallMinutesLimit, 'phút/tháng')
                                : 'Chưa bao gồm'}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-3 text-text-secondary">Hiển thị banner quảng cáo</td>
                          {plans.map((p) => (
                            <td key={p.code} className="py-2.5 px-3">
                              {p.hasAdsRemoved
                                ? 'Tắt hoàn toàn (0 quảng cáo)'
                                : p.code === 'ADVANCED'
                                  ? 'Tối đa 1 vị trí cố định/trang'
                                  : 'Theo cấu hình vị trí cố định'}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-3 text-text-secondary">Cam kết tiếp nhận hỗ trợ</td>
                          {plans.map((p) => (
                            <td key={p.code} className="py-2.5 px-3 text-xs text-text-secondary">
                              {p.slaText}
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </Card>
            </>
          )}
        </div>
      )}

      {/* TAB 2: THUÊ BAO CỦA TÔI */}
      {activeTab === 'SUBSCRIPTION' && (
        <div className="space-y-6">
          {!billingMe ? (
            <Card>
              <Skeleton lines={5} />
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <Card>
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
                          Gói hiện tại
                        </p>
                        <h2 className="text-xl font-bold text-text-primary font-display mt-0.5">
                          {billingMe.subscription.planName}
                        </h2>
                      </div>
                      <Badge
                        tone={
                          billingMe.subscription.status === 'ACTIVE'
                            ? 'success'
                            : billingMe.subscription.status === 'GRACE_PERIOD'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {SUBSCRIPTION_STATUS_LABELS[billingMe.subscription.status] ||
                          billingMe.subscription.status}
                      </Badge>
                    </div>

                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm border-y border-border py-3">
                      <div>
                        <dt className="text-text-secondary">Tài khoản</dt>
                        <dd className="font-semibold text-text-primary break-all">{user.email}</dd>
                      </div>
                      <div>
                        <dt className="text-text-secondary">Chu kỳ hiện tại</dt>
                        <dd className="font-semibold text-text-primary">
                          {BILLING_CYCLE_LABELS[billingMe.subscription.billingCycle]}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-text-secondary">Ngày hết hạn</dt>
                        <dd className="font-semibold font-mono tabular-nums text-text-primary">
                          {formatDateVi(billingMe.subscription.expiresAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-text-secondary">Tự động gia hạn</dt>
                        <dd className="font-semibold text-text-primary">
                          {billingMe.subscription.autoRenew ? 'Đang bật' : 'Đang tắt'}
                        </dd>
                      </div>
                    </dl>

                    {billingMe.subscription.pendingPlanCode && (
                      <Alert variant="info" title="Đã đặt lịch chuyển gói cuối chu kỳ">
                        Sau ngày {formatDateVi(billingMe.subscription.expiresAt)}, tài khoản sẽ tự động chuyển sang{' '}
                        <strong>{PLAN_CODE_LABELS[billingMe.subscription.pendingPlanCode]}</strong>. Trong thời gian còn lại bạn vẫn sử dụng đầy đủ quyền lợi hiện tại.
                      </Alert>
                    )}

                    {billingMe.subscription.status === 'GRACE_PERIOD' && (
                      <Alert variant="warning" title="Đang trong thời gian gia hạn thêm">
                        Gói dịch vụ của bạn đã qua ngày hết hạn và đang được giữ quyền lợi đến{' '}
                        <strong>{formatDateVi(billingMe.subscription.graceEndsAt)}</strong>. Sau mốc này tài khoản sẽ tự động chuyển về Gói Cơ bản (dữ liệu vẫn giữ nguyên).
                      </Alert>
                    )}

                    {!billingMe.subscription.isInternalBypass && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          icon={<Sparkles className="w-4 h-4" />}
                          onClick={() => setActiveTab('PLANS')}
                        >
                          Đổi hoặc nâng cấp gói
                        </Button>
                        {billingMe.subscription.planCode !== 'BASIC' && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setConfirmAutoRenewToggle(!billingMe.subscription.autoRenew)
                            }
                          >
                            {billingMe.subscription.autoRenew
                              ? 'Tắt tự động gia hạn'
                              : 'Bật tự động gia hạn'}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </Card>

                <Card>
                  <div className="space-y-4">
                    <div>
                      <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
                        Mức sử dụng tháng {billingMe.usage.yearMonth}
                      </p>
                      <h2 className="text-lg font-bold text-text-primary font-display mt-0.5">
                        Hạn mức quyền lợi thực tế
                      </h2>
                    </div>

                    <div className="space-y-3.5">
                      {renderUsageBar(
                        'Hỏi đáp thuế có đối chiếu văn bản',
                        billingMe.usage.aiQueriesUsed,
                        billingMe.usage.aiMonthlyLimit,
                        'lượt'
                      )}
                      {renderUsageBar(
                        'Bảng tính thuế đã lưu',
                        billingMe.usage.savedCalcsUsed,
                        billingMe.usage.savedCalcLimit,
                        'bảng'
                      )}
                      {renderUsageBar(
                        'Phút gọi trực tiếp chuyên gia',
                        billingMe.usage.expertCallMinutesUsed,
                        billingMe.usage.expertCallMinutesLimit,
                        'phút'
                      )}
                      {renderUsageBar(
                        'Phiếu hỗ trợ ưu tiên',
                        billingMe.usage.priorityTicketsUsed,
                        billingMe.usage.priorityTicketLimit,
                        'phiếu'
                      )}
                    </div>
                  </div>
                </Card>
              </div>

              {/* Lịch sử giao dịch & Biên lai */}
              <Card>
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-text-primary">Lịch sử giao dịch thanh toán</h2>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<RefreshCw className="w-4 h-4" />}
                      onClick={() => onRefreshBilling()}
                    >
                      Làm mới
                    </Button>
                  </div>

                  {billingMe.recentTransactions.length === 0 ? (
                    <EmptyState
                      title="Chưa có giao dịch thanh toán nào"
                      description="Khi bạn nâng cấp lên Gói Nâng cao hoặc Gói Đặc biệt, lịch sử giao dịch và biên lai sẽ hiển thị tại đây."
                    />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm border-collapse min-w-[680px]">
                        <thead>
                          <tr className="border-b border-border bg-surface-muted/70 text-left">
                            <th className="py-2.5 px-3 font-semibold">Mã giao dịch</th>
                            <th className="py-2.5 px-3 font-semibold">Gói & chu kỳ</th>
                            <th className="py-2.5 px-3 font-semibold">Phương thức</th>
                            <th className="py-2.5 px-3 font-semibold">Tổng tiền</th>
                            <th className="py-2.5 px-3 font-semibold">Trạng thái</th>
                            <th className="py-2.5 px-3 font-semibold">Thời gian</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Biên lai</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {billingMe.recentTransactions.map((tx) => (
                            <tr key={tx.transactionCode}>
                              <td className="py-2.5 px-3 font-mono text-xs font-semibold">
                                {tx.transactionCode}
                                {tx.isMock && (
                                  <span className="block text-[11px] font-sans text-warning-text">
                                    Mô phỏng (sandbox)
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                {PLAN_CODE_LABELS[tx.planCode]} · {BILLING_CYCLE_LABELS[tx.billingCycle]}
                              </td>
                              <td className="py-2.5 px-3">
                                {PAYMENT_PROVIDER_LABELS[tx.provider] || tx.provider}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums font-semibold">
                                {formatVndCurrency(tx.totalAmountVnd)}
                              </td>
                              <td className="py-2.5 px-3">
                                <Badge
                                  tone={
                                    tx.status === 'SUCCEEDED'
                                      ? 'success'
                                      : tx.status === 'PENDING'
                                        ? 'warning'
                                        : 'danger'
                                  }
                                >
                                  {PAYMENT_STATUS_LABELS[tx.status] || tx.status}
                                </Badge>
                              </td>
                              <td className="py-2.5 px-3 text-xs text-text-secondary">
                                {formatDateTimeVi(tx.paidAt || tx.createdAt)}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  icon={<Printer className="w-3.5 h-3.5" />}
                                  onClick={() => setReceiptTx(tx)}
                                >
                                  Xem biên lai
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </Card>
            </>
          )}
        </div>
      )}

      {/* HỘP THOẠI THANH TOÁN & XÁC NHẬN ĐƠN HÀNG (B2–B3) */}
      <Modal
        open={Boolean(checkoutTarget)}
        onClose={() => {
          setCheckoutTarget(null);
          setActiveSession(null);
        }}
        title={
          activeSession
            ? activeSession.transaction.status === 'SUCCEEDED'
              ? 'Thanh toán thành công'
              : activeSession.transaction.status === 'FAILED' ||
                  activeSession.transaction.status === 'CANCELLED' ||
                  activeSession.transaction.status === 'EXPIRED'
                ? 'Giao dịch chưa hoàn tất'
                : 'Tiến hành thanh toán đơn hàng'
            : 'Xác nhận đơn hàng nâng cấp gói'
        }
        description={
          checkoutTarget
            ? `${checkoutTarget.plan.name} · ${BILLING_CYCLE_LABELS[checkoutTarget.cycle]}`
            : undefined
        }
        size="lg"
      >
        {previewLoading ? (
          <Skeleton lines={6} />
        ) : !activeSession && preview ? (
          <div className="space-y-4">
            {/* Bảng chi tiết tiền + khấu trừ theo ngày + VAT */}
            <div className="rounded-md border border-border bg-surface-muted/50 p-4 space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-text-secondary">Gói dịch vụ</span>
                <span className="font-semibold text-text-primary">
                  {preview.targetPlan.name} ({BILLING_CYCLE_LABELS[preview.billingCycle]})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-text-secondary">Giá gói cơ bản</span>
                <span className="font-mono tabular-nums">{formatVndCurrency(preview.baseAmountVnd)}</span>
              </div>
              {preview.prorationCreditVnd > 0 && (
                <div className="flex justify-between gap-2 text-success-text">
                  <span>Khấu trừ theo ngày gói đang dùng</span>
                  <span className="font-mono tabular-nums">
                    -{formatVndCurrency(preview.prorationCreditVnd)}
                  </span>
                </div>
              )}
              {preview.vatEnabled && (
                <div className="flex justify-between gap-2">
                  <span className="text-text-secondary">Thuế GTGT ({preview.vatRatePercent}%)</span>
                  <span className="font-mono tabular-nums">{formatVndCurrency(preview.vatAmountVnd)}</span>
                </div>
              )}
              <div className="flex justify-between gap-2 pt-2 border-t border-border text-base font-bold text-text-primary">
                <span>Tổng cần thanh toán</span>
                <span className="font-mono tabular-nums text-primary-text">
                  {formatVndCurrency(preview.totalAmountVnd)}
                </span>
              </div>
              <div className="flex justify-between gap-2 text-xs text-text-secondary pt-1">
                <span>Hiệu lực dự kiến sau thanh toán</span>
                <span className="font-mono">{formatDateVi(preview.newExpiresAt)}</span>
              </div>
              {preview.prorationNote && (
                <p className="text-xs text-success-text pt-1">{preview.prorationNote}</p>
              )}
            </div>

            {/* Chọn phương thức thanh toán */}
            <div className="space-y-2">
              <span className="block text-sm font-semibold text-text-primary">
                Chọn phương thức thanh toán
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {availableProviders.map((prov) => {
                  const isMockProv = cfg?.gatewayModes?.[prov]?.isMock ?? true;
                  const active = selectedProvider === prov;
                  return (
                    <Button
                      key={prov}
                      variant={active ? 'primary' : 'secondary'}
                      onClick={() => setSelectedProvider(prov)}
                      className="justify-start h-auto py-3 px-3 text-left"
                      icon={prov === 'VIETQR' ? <QrCode className="w-4 h-4" /> : <CreditCard className="w-4 h-4" />}
                    >
                      <span className="flex flex-col items-start">
                        <span className="text-sm font-semibold">{PAYMENT_PROVIDER_LABELS[prov]}</span>
                        <span className={`text-[11px] ${active ? 'text-white/85' : 'text-text-secondary'}`}>
                          {isMockProv ? 'Chế độ mô phỏng' : 'Đã kết nối cổng thật'}
                        </span>
                      </span>
                    </Button>
                  );
                })}
              </div>
            </div>

            {(cfg?.gatewayModes?.[selectedProvider]?.isMock ?? true) && (
              <Alert variant="warning" title="Cổng thanh toán đang ở chế độ mô phỏng (chưa kết nối thật)">
                Môi trường hiện tại chưa cấu hình khóa kết nối chính thức cho {PAYMENT_PROVIDER_LABELS[selectedProvider]}. Đơn hàng sẽ chạy đầy đủ luồng tạo mã giao dịch và xác thực chữ ký webhook mô phỏng, không thu tiền thật và không cộng vào báo cáo doanh thu thật.
              </Alert>
            )}

            {/* Checkbox tự động gia hạn rõ ràng — KHÔNG đánh dấu sẵn */}
            <div className="rounded-md border border-border p-3 bg-surface">
              <Checkbox
                id="checkout-auto-renew-consent"
                checked={autoRenewConsent}
                onChange={(e) => setAutoRenewConsent(e.target.checked)}
                label="Tôi đồng ý bật tự động gia hạn cho chu kỳ tiếp theo (có thể tắt bất cứ lúc nào tại mục Thuê bao của tôi)."
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-success" aria-hidden="true" />
                Hệ thống không thu thập hay lưu số thẻ ngân hàng và mã bảo mật CVV.
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setCheckoutTarget(null)}>
                  Hủy
                </Button>
                <Button
                  variant="primary"
                  loading={creatingCheckout}
                  onClick={handleConfirmCheckout}
                >
                  Tạo mã thanh toán
                </Button>
              </div>
            </div>
          </div>
        ) : activeSession ? (
          <div className="space-y-4">
            {/* Kết quả thành công */}
            {activeSession.transaction.status === 'SUCCEEDED' ? (
              <div className="space-y-4">
                <Alert variant="success" title="Đã kích hoạt gói dịch vụ thành công">
                  Mã giao dịch <strong className="font-mono">{activeSession.transaction.transactionCode}</strong> đã được xác thực webhook. Gói{' '}
                  <strong>{PLAN_CODE_LABELS[activeSession.transaction.planCode]}</strong> đã có hiệu lực ngay lập tức trên tài khoản của bạn.
                </Alert>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="secondary"
                    icon={<Printer className="w-4 h-4" />}
                    onClick={() => {
                      setReceiptTx(activeSession.transaction);
                      setCheckoutTarget(null);
                      setActiveSession(null);
                    }}
                  >
                    Xem biên lai giao dịch
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => {
                      setCheckoutTarget(null);
                      setActiveSession(null);
                      setActiveTab('SUBSCRIPTION');
                    }}
                  >
                    Đi tới Thuê bao của tôi
                  </Button>
                </div>
              </div>
            ) : activeSession.transaction.status !== 'PENDING' ? (
              <div className="space-y-4">
                <Alert variant="danger" title="Thanh toán chưa hoàn tất">
                  Giao dịch <strong className="font-mono">{activeSession.transaction.transactionCode}</strong> đang ở trạng thái{' '}
                  <strong>{PAYMENT_STATUS_LABELS[activeSession.transaction.status]}</strong>. Quyền lợi gói hiện tại của bạn không bị ảnh hưởng.
                </Alert>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="secondary" onClick={() => setActiveSession(null)}>
                    Thử lại với phương thức khác
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => {
                      setCheckoutTarget(null);
                      setActiveSession(null);
                    }}
                  >
                    Đóng
                  </Button>
                </div>
              </div>
            ) : (
              /* Đang chờ thanh toán */
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-muted/60 px-4 py-3 text-sm">
                  <div>
                    <span className="text-text-secondary">Mã giao dịch: </span>
                    <strong className="font-mono">{activeSession.transaction.transactionCode}</strong>
                  </div>
                  <div className="inline-flex items-center gap-1.5 font-mono tabular-nums text-warning-text font-semibold">
                    <CalendarClock className="w-4 h-4" aria-hidden="true" />
                    Còn {Math.floor(countdownSec / 60)}:{String(countdownSec % 60).padStart(2, '0')}
                  </div>
                </div>

                {activeSession.checkout.bankTransferInfo && (
                  <div className="rounded-md border border-border p-4 space-y-2 text-sm bg-surface">
                    <p className="font-bold text-text-primary">
                      Thông tin chuyển khoản VietQR {activeSession.checkout.isMock ? '(Mô phỏng)' : ''}
                    </p>
                    <p>Ngân hàng: <strong>{activeSession.checkout.bankTransferInfo.bankName}</strong></p>
                    <p>Số tài khoản: <strong className="font-mono">{activeSession.checkout.bankTransferInfo.accountNo}</strong></p>
                    <p>Chủ tài khoản: <strong>{activeSession.checkout.bankTransferInfo.accountName}</strong></p>
                    <p>Số tiền: <strong className="font-mono text-primary-text">{formatVndCurrency(activeSession.checkout.bankTransferInfo.amountVnd)}</strong></p>
                    <p>Nội dung chuyển khoản: <strong className="font-mono">{activeSession.checkout.bankTransferInfo.transferContent}</strong></p>
                  </div>
                )}

                {activeSession.checkout.paymentUrl && (
                  <Alert variant="info" title="Chuyển tới cổng thanh toán">
                    <a
                      href={activeSession.checkout.paymentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline font-semibold text-primary-text"
                    >
                      Mở trang thanh toán {PAYMENT_PROVIDER_LABELS[activeSession.checkout.provider]}
                    </a>
                  </Alert>
                )}

                {activeSession.checkout.isMock && (
                  <div className="rounded-md border border-warning-border bg-warning-soft/50 p-4 space-y-3">
                    <p className="text-sm font-semibold text-warning-text">
                      Kiểm thử xác thực webhook (Chế độ mô phỏng — chưa kết nối cổng thật)
                    </p>
                    <p className="text-xs text-text-secondary">
                      Nút bên dưới gửi tín hiệu webhook có ký xác thực HMAC phía máy chủ tới cùng quy trình xử lý webhook thật. Trình duyệt không tự nâng gói trực tiếp.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        loading={simulatingWebhook}
                        onClick={() => handleSimulateSandboxWebhook('SUCCEEDED')}
                      >
                        Mô phỏng thanh toán thành công
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={simulatingWebhook}
                        onClick={() => handleSimulateSandboxWebhook('FAILED')}
                      >
                        Mô phỏng thất bại
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={simulatingWebhook}
                        onClick={() => handleSimulateSandboxWebhook('CANCELLED')}
                      >
                        Hủy giao dịch
                      </Button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
                  <span className="text-xs text-text-secondary">
                    Hệ thống tự kiểm tra tối đa 6 lần. Bạn có thể bấm Kiểm tra lại bất cứ lúc nào.
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={checkingStatus}
                      icon={<RefreshCw className="w-4 h-4" />}
                      onClick={() => checkTransactionStatus(activeSession.transaction.transactionCode)}
                    >
                      Kiểm tra lại
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setCheckoutTarget(null);
                        setActiveSession(null);
                      }}
                    >
                      Đóng
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* HỘP THOẠI BIÊN LAI GIAO DỊCH (CÓ THỂ IN) */}
      <Modal
        open={Boolean(receiptTx)}
        onClose={() => setReceiptTx(null)}
        title="Biên lai xác nhận thanh toán"
        description={receiptTx ? `Mã giao dịch: ${receiptTx.transactionCode}` : undefined}
        size="md"
      >
        {receiptTx && (
          <div className="space-y-4">
            <div className="rounded-md border border-border p-4 space-y-2 text-sm bg-surface">
              <div className="flex justify-between">
                <span className="text-text-secondary">Đơn vị cung cấp</span>
                <span className="font-semibold">Cẩm nang thực hành & tư vấn thuế Hiển Vinh</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Khách hàng</span>
                <span className="font-semibold">{user.fullName} ({user.email})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Gói dịch vụ</span>
                <span className="font-semibold">
                  {PLAN_CODE_LABELS[receiptTx.planCode]} · {BILLING_CYCLE_LABELS[receiptTx.billingCycle]}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Phương thức</span>
                <span>
                  {PAYMENT_PROVIDER_LABELS[receiptTx.provider]}
                  {receiptTx.isMock ? ' (Mô phỏng)' : ''}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Giá gói cơ bản</span>
                <span className="font-mono tabular-nums">{formatVndCurrency(receiptTx.baseAmountVnd)}</span>
              </div>
              {receiptTx.prorationCreditVnd > 0 && (
                <div className="flex justify-between text-success-text">
                  <span>Khấu trừ theo ngày</span>
                  <span className="font-mono tabular-nums">-{formatVndCurrency(receiptTx.prorationCreditVnd)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-text-secondary">Thuế GTGT</span>
                <span className="font-mono tabular-nums">{formatVndCurrency(receiptTx.vatAmountVnd)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-border font-bold text-base">
                <span>Tổng cộng</span>
                <span className="font-mono tabular-nums text-primary-text">
                  {formatVndCurrency(receiptTx.totalAmountVnd)}
                </span>
              </div>
              <div className="flex justify-between text-xs text-text-secondary pt-1">
                <span>Trạng thái</span>
                <span>{PAYMENT_STATUS_LABELS[receiptTx.status]} · {formatDateTimeVi(receiptTx.paidAt || receiptTx.createdAt)}</span>
              </div>
            </div>

            <Alert variant="info" title="Lưu ý về hóa đơn điện tử">
              Đây là biên lai xác nhận giao dịch trên hệ thống, chưa phải hóa đơn điện tử GTGT phát hành qua nhà cung cấp hóa đơn điện tử.
            </Alert>

            <div className="flex justify-end gap-2 no-print">
              <Button variant="secondary" onClick={() => setReceiptTx(null)}>
                Đóng
              </Button>
              <Button variant="primary" icon={<Printer className="w-4 h-4" />} onClick={() => window.print()}>
                In biên lai
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* XÁC NHẬN ĐẶT LỊCH HẠ GÓI */}
      <ConfirmDialog
        open={Boolean(downgradeTarget)}
        title="Xác nhận đặt lịch chuyển gói vào cuối chu kỳ"
        description={
          downgradeTarget
            ? `Bạn muốn chuyển sang ${PLAN_CODE_LABELS[downgradeTarget]} sau khi chu kỳ hiện tại kết thúc? Quyền lợi gói đang dùng vẫn giữ nguyên cho đến hết ngày hết hạn, không bị mất ngay lập tức.`
            : ''
        }
        confirmLabel="Xác nhận đặt lịch"
        cancelLabel="Hủy"
        loading={mutatingSub}
        onCancel={() => setDowngradeTarget(null)}
        onConfirm={handleScheduleDowngrade}
      />

      {/* XÁC NHẬN BẬT / TẮT TỰ ĐỘNG GIA HẠN */}
      <ConfirmDialog
        open={confirmAutoRenewToggle !== null}
        title={confirmAutoRenewToggle ? 'Bật tự động gia hạn gói?' : 'Tắt tự động gia hạn gói?'}
        description={
          confirmAutoRenewToggle
            ? 'Khi bật tự động gia hạn, hệ thống sẽ nhắc trước hạn 7 ngày và 1 ngày trước khi gia hạn chu kỳ tiếp theo.'
            : 'Khi tắt tự động gia hạn, bạn vẫn tiếp tục sử dụng đầy đủ quyền lợi của gói hiện tại cho đến hết ngày hết hạn.'
        }
        confirmLabel={confirmAutoRenewToggle ? 'Bật tự động gia hạn' : 'Tắt tự động gia hạn'}
        cancelLabel="Quay lại"
        loading={mutatingSub}
        onCancel={() => setConfirmAutoRenewToggle(null)}
        onConfirm={handleToggleAutoRenew}
      />
    </div>
  );
};
