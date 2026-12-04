// src/components/AdminMonetizationTabs.tsx
// 3 phân hệ quản trị mới dành riêng cho vai trò ADMIN trong AdminCmsView:
// 1. Gói dịch vụ & Báo cáo doanh thu (tách biệt tuyệt đối doanh thu thật vs mô phỏng)
// 2. Giao dịch thanh toán (lọc, đối soát, xuất CSV)
// 3. Quảng cáo (CRUD banner, kiểm tra ảnh <=200KB & URL, xem trước đúng kích thước, duyệt, thống kê CTR)

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  Textarea,
} from './ui/index.ts';
import type {
  AdSlotCode,
  BillingConfigInfo,
  PaymentTransactionItem,
  PlanCode,
  ServicePlan,
} from '../types.ts';
import {
  AD_SLOT_LABELS,
  AD_STATUS_LABELS,
  BILLING_CYCLE_LABELS,
  formatVndCurrency,
  PAYMENT_PROVIDER_LABELS,
  PAYMENT_STATUS_LABELS,
  PLAN_CODE_LABELS,
} from '../billingLabels.ts';

export type AdminMonetizationSection = 'PLANS_AND_REVENUE' | 'TRANSACTIONS' | 'ADS_MANAGER';

interface AdminMonetizationTabsProps {
  token: string;
  section: AdminMonetizationSection;
  onNotify: (message: string, tone?: 'success' | 'warning' | 'danger' | 'info') => void;
}

interface AdminOverviewData {
  plans: ServicePlan[];
  config: BillingConfigInfo;
  history: Array<{
    id: number;
    planCode: string;
    changedByName: string;
    reason: string;
    createdAt: string;
  }>;
  subscriptions: Array<{
    userId: number;
    email: string;
    fullName: string;
    role: string;
    organizationName: string;
    planCode: PlanCode;
    billingCycle: 'MONTHLY' | 'YEARLY';
    status: string;
    pendingPlanCode: string | null;
    autoRenew: boolean;
    expiresAt: string | null;
  }>;
  revenueReport: {
    real: {
      totalVnd: number;
      count: number;
      byPlan: Record<string, number>;
      byProvider: Record<string, number>;
      byMonth: Record<string, number>;
    };
    mockSandbox: {
      totalVnd: number;
      count: number;
      byPlan: Record<string, number>;
      byProvider: Record<string, number>;
      byMonth: Record<string, number>;
    };
    activeByPlan: Record<string, number>;
    expiringIn7Days: number;
    expiringIn30Days: number;
    totalCustomers: number;
    upgradeRatePercent: number;
  };
}

interface AdminAdBannerRow {
  id: number;
  bannerCode: string;
  internalTitle: string;
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  imageSizeBytes: number;
  targetUrl: string;
  altText: string;
  slotCode: AdSlotCode;
  targetPlans: string[];
  targetAudiences: string[];
  targetScreens: string[];
  startAt: string;
  endAt: string;
  priorityWeight: number;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'ACTIVE' | 'PAUSED' | 'ENDED';
  isHouseAd: boolean;
  impressions: number;
  clicks: number;
  ctrPercent: number;
}

const ALL_SLOTS: AdSlotCode[] = [
  'LOGIN_SIDE',
  'SIDEBAR_BOTTOM',
  'HOME_TOP',
  'KNOWLEDGE_INLINE',
  'TAX_RESULT_BOTTOM',
  'TICKET_SIDE',
];

const MAX_BANNER_BYTES = 200 * 1024;

export const AdminMonetizationTabs: React.FC<AdminMonetizationTabsProps> = ({
  token,
  section,
  onNotify,
}) => {
  // -------- PLANS & REVENUE STATE --------
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [editingPlan, setEditingPlan] = useState<ServicePlan | null>(null);
  const [planFeaturesText, setPlanFeaturesText] = useState('');
  const [planChangeReason, setPlanChangeReason] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  const [configDraft, setConfigDraft] = useState<BillingConfigInfo | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  const [adjustingSub, setAdjustingSub] = useState<AdminOverviewData['subscriptions'][number] | null>(null);
  const [adjustPlanCode, setAdjustPlanCode] = useState<PlanCode>('ADVANCED');
  const [adjustDays, setAdjustDays] = useState('30');
  const [adjustReason, setAdjustReason] = useState('');
  const [savingAdjust, setSavingAdjust] = useState(false);

  // -------- TRANSACTIONS STATE --------
  const [transactions, setTransactions] = useState<PaymentTransactionItem[]>([]);
  const [loadingTx, setLoadingTx] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [txFilterQ, setTxFilterQ] = useState('');
  const [txFilterStatus, setTxFilterStatus] = useState('ALL');
  const [txFilterProvider, setTxFilterProvider] = useState('ALL');
  const [txFilterMode, setTxFilterMode] = useState('ALL');

  // -------- ADS STATE --------
  const [banners, setBanners] = useState<AdminAdBannerRow[]>([]);
  const [loadingAds, setLoadingAds] = useState(false);
  const [adsError, setAdsError] = useState<string | null>(null);
  const [adModalOpen, setAdModalOpen] = useState(false);
  const [editingBannerCode, setEditingBannerCode] = useState<string | null>(null);
  const [adForm, setAdForm] = useState({
    internalTitle: '',
    imageUrl: '/assets/banners/house_advanced_banner.png',
    imageWidth: 960,
    imageHeight: 140,
    imageSizeBytes: 6000,
    targetUrl: '/goi-dich-vu?highlight=ADVANCED',
    altText: '',
    slotCode: 'HOME_TOP' as AdSlotCode,
    targetPlans: ['BASIC'] as string[],
    targetAudiences: ['SME', 'HKD', 'INDIVIDUAL'] as string[],
    startAt: new Date().toISOString().slice(0, 10),
    endAt: `${new Date().getFullYear() + 1}-12-31`,
    priorityWeight: 10,
    isHouseAd: false,
    status: 'PENDING_APPROVAL',
  });
  const [savingAd, setSavingAd] = useState(false);
  const [confirmDeleteBanner, setConfirmDeleteBanner] = useState<AdminAdBannerRow | null>(null);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const res = await fetch('/api/v1/admin/billing/overview', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không tải được dữ liệu quản trị gói.');
      setOverview(data);
      setConfigDraft(data.config);
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Lỗi tải quản trị gói.');
    } finally {
      setLoadingOverview(false);
    }
  }, [token]);

  const loadTransactions = useCallback(async () => {
    setLoadingTx(true);
    setTxError(null);
    try {
      const params = new URLSearchParams({
        q: txFilterQ,
        status: txFilterStatus,
        provider: txFilterProvider,
        mode: txFilterMode,
      });
      const res = await fetch(`/api/v1/admin/billing/transactions?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không tải được danh sách giao dịch.');
      setTransactions(data.transactions || []);
    } catch (err) {
      setTxError(err instanceof Error ? err.message : 'Lỗi tải danh sách giao dịch.');
    } finally {
      setLoadingTx(false);
    }
  }, [txFilterQ, txFilterStatus, txFilterProvider, txFilterMode, token]);

  const loadBanners = useCallback(async () => {
    setLoadingAds(true);
    setAdsError(null);
    try {
      const res = await fetch('/api/v1/admin/ads/banners', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không tải được danh sách quảng cáo.');
      setBanners(data.banners || []);
    } catch (err) {
      setAdsError(err instanceof Error ? err.message : 'Lỗi tải danh sách quảng cáo.');
    } finally {
      setLoadingAds(false);
    }
  }, [token]);

  useEffect(() => {
    if (section === 'PLANS_AND_REVENUE') loadOverview();
    if (section === 'TRANSACTIONS') loadTransactions();
    if (section === 'ADS_MANAGER') {
      loadOverview();
      loadBanners();
    }
  }, [section, loadOverview, loadTransactions, loadBanners]);

  const handleSavePlan = async () => {
    if (!editingPlan) return;
    if (!planChangeReason.trim()) {
      onNotify('Vui lòng nhập lý do thay đổi cấu hình gói.', 'warning');
      return;
    }
    setSavingPlan(true);
    try {
      const res = await fetch(`/api/v1/admin/billing/plans/${editingPlan.code}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          ...editingPlan,
          features: planFeaturesText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          reason: planChangeReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không lưu được cấu hình gói.');
      onNotify(`Đã cập nhật cấu hình ${editingPlan.name} và ghi nhật ký kiểm toán.`, 'success');
      setEditingPlan(null);
      setPlanChangeReason('');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi lưu gói dịch vụ.', 'danger');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleSaveConfig = async () => {
    if (!configDraft) return;
    setSavingConfig(true);
    try {
      const res = await fetch('/api/v1/admin/billing/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(configDraft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không lưu được cấu hình hệ thống.');
      onNotify('Đã lưu cấu hình thu phí, cuộc gọi và vị trí quảng cáo.', 'success');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi lưu cấu hình.', 'danger');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAdjustSubscription = async () => {
    if (!adjustingSub) return;
    if (!adjustReason.trim()) {
      onNotify('Vui lòng nhập lý do điều chỉnh thuê bao.', 'warning');
      return;
    }
    setSavingAdjust(true);
    try {
      const res = await fetch(`/api/v1/admin/billing/subscriptions/${adjustingSub.userId}/adjust`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          planCode: adjustPlanCode,
          billingCycle: 'MONTHLY',
          extendDays: Number(adjustDays || 30),
          reason: adjustReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không điều chỉnh được thuê bao.');
      onNotify(`Đã cập nhật thuê bao cho ${adjustingSub.email}.`, 'success');
      setAdjustingSub(null);
      setAdjustReason('');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi điều chỉnh thuê bao.', 'danger');
    } finally {
      setSavingAdjust(false);
    }
  };

  const handleReconcileTx = async (txCode: string) => {
    try {
      const res = await fetch(`/api/v1/admin/billing/transactions/${encodeURIComponent(txCode)}/reconcile`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không đối soát được giao dịch.');
      onNotify(`Đối soát ${txCode}: ${PAYMENT_STATUS_LABELS[data.status] || data.status}.`, 'info');
      await loadTransactions();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi đối soát giao dịch.', 'danger');
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await fetch('/api/v1/admin/billing/transactions/export.csv', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Không xuất được tệp CSV.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'giao-dich-hien-vinh.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi xuất CSV.', 'danger');
    }
  };

  const handleBannerFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowedTypes = ['image/webp', 'image/png', 'image/jpeg'];
    if (!allowedTypes.includes(file.type)) {
      onNotify('Chỉ chấp nhận định dạng ảnh WebP, PNG hoặc JPG.', 'danger');
      return;
    }
    if (file.size > MAX_BANNER_BYTES) {
      onNotify(`Ảnh vượt quá dung lượng tối đa 200 KB (${Math.round(file.size / 1024)} KB).`, 'danger');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        setAdForm((prev) => ({
          ...prev,
          imageUrl: dataUrl,
          imageWidth: img.naturalWidth || prev.imageWidth,
          imageHeight: img.naturalHeight || prev.imageHeight,
          imageSizeBytes: file.size,
        }));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleSaveBanner = async () => {
    setSavingAd(true);
    try {
      const url = editingBannerCode
        ? `/api/v1/admin/ads/banners/${encodeURIComponent(editingBannerCode)}`
        : '/api/v1/admin/ads/banners';
      const method = editingBannerCode ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(adForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không lưu được banner quảng cáo.');
      onNotify(editingBannerCode ? 'Đã cập nhật banner quảng cáo.' : 'Đã tạo banner quảng cáo mới.', 'success');
      setAdModalOpen(false);
      setEditingBannerCode(null);
      await loadBanners();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi lưu banner.', 'danger');
    } finally {
      setSavingAd(false);
    }
  };

  const handleBannerStatus = async (bannerCode: string, status: string) => {
    try {
      const res = await fetch(`/api/v1/admin/ads/banners/${encodeURIComponent(bannerCode)}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không đổi được trạng thái banner.');
      onNotify(`Đã chuyển trạng thái banner ${bannerCode} sang ${AD_STATUS_LABELS[status] || status}.`, 'success');
      await loadBanners();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái banner.', 'danger');
    }
  };

  const handleDeleteBanner = async () => {
    if (!confirmDeleteBanner) return;
    try {
      const res = await fetch(
        `/api/v1/admin/ads/banners/${encodeURIComponent(confirmDeleteBanner.bannerCode)}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không xóa được banner.');
      onNotify(`Đã xóa banner ${confirmDeleteBanner.bannerCode}.`, 'success');
      setConfirmDeleteBanner(null);
      await loadBanners();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi xóa banner.', 'danger');
    }
  };

  // =========================================================================
  // PHẦN 1: QUẢN TRỊ GÓI DỊCH VỤ, THUÊ BAO & BÁO CÁO DOANH THU
  // =========================================================================
  if (section === 'PLANS_AND_REVENUE') {
    if (loadingOverview && !overview) return <Skeleton lines={8} />;
    if (overviewError) {
      return (
        <Alert variant="danger" title="Không tải được dữ liệu quản trị gói dịch vụ">
          <div className="flex items-center justify-between gap-2">
            <span>{overviewError}</span>
            <Button size="sm" variant="secondary" onClick={loadOverview}>
              Thử lại
            </Button>
          </div>
        </Alert>
      );
    }
    if (!overview || !configDraft) return null;

    const rev = overview.revenueReport;

    return (
      <div className="space-y-6">
        <Alert variant="info" title="Lưu ý về mức giá và hạn mức khởi tạo">
          Các mức giá và hạn mức hiện hiển thị là <strong>giá trị cấu hình ban đầu (mẫu)</strong> để quản trị viên điều chỉnh trực tiếp theo chính sách của Hiển Vinh, không phải giá bán đã chốt cứng trong mã nguồn. Mọi thay đổi đều lưu lịch sử và nhật ký kiểm toán.
        </Alert>

        {/* Báo cáo doanh thu & thuê bao (E2) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <Card>
            <p className="text-xs font-semibold text-text-secondary uppercase">
              Doanh thu thật (đã xác thực webhook)
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums text-success-text mt-1">
              {formatVndCurrency(rev.real.totalVnd)}
            </p>
            <p className="text-xs text-text-secondary mt-1">
              {rev.real.count} giao dịch cổng thật thành công
            </p>
          </Card>

          <Card>
            <p className="text-xs font-semibold text-text-secondary uppercase">
              Giao dịch mô phỏng (Sandbox — tách riêng)
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums text-warning-text mt-1">
              {formatVndCurrency(rev.mockSandbox.totalVnd)}
            </p>
            <p className="text-xs text-text-secondary mt-1">
              {rev.mockSandbox.count} giao dịch thử nghiệm (không tính vào doanh thu thật)
            </p>
          </Card>

          <Card>
            <p className="text-xs font-semibold text-text-secondary uppercase">
              Phân bổ thuê bao khách hàng
            </p>
            <p className="text-lg font-bold font-mono tabular-nums text-text-primary mt-1">
              CB: {rev.activeByPlan.BASIC || 0} · NC: {rev.activeByPlan.ADVANCED || 0} · ĐB:{' '}
              {rev.activeByPlan.SPECIAL || 0}
            </p>
            <p className="text-xs text-text-secondary mt-1">
              Tỷ lệ nâng cấp trả phí: <strong>{rev.upgradeRatePercent}%</strong> ({rev.totalCustomers} khách hàng)
            </p>
          </Card>

          <Card>
            <p className="text-xs font-semibold text-text-secondary uppercase">
              Thuê bao sắp hết hạn
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums text-text-primary mt-1">
              {rev.expiringIn7Days} <span className="text-sm font-sans font-normal text-text-secondary">(7 ngày)</span>
            </p>
            <p className="text-xs text-text-secondary mt-1">
              Trong 30 ngày tới: <strong>{rev.expiringIn30Days}</strong> thuê bao trả phí
            </p>
          </Card>
        </div>

        {/* Quản trị cấu hình 3 gói */}
        <Card>
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-text-primary">Cấu hình 3 mức gói dịch vụ</h2>
              <Button variant="ghost" size="sm" icon={<RefreshCw className="w-4 h-4" />} onClick={loadOverview}>
                Làm mới
              </Button>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {overview.plans.map((p) => (
                <div key={p.code} className="rounded-md border border-border p-4 space-y-2.5 bg-surface-muted/30">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-text-primary">{p.name}</span>
                    <Badge tone={p.isActive ? 'success' : 'neutral'}>
                      {p.isActive ? 'Đang mở' : 'Đang ẩn'}
                    </Badge>
                  </div>
                  <div className="text-sm font-mono tabular-nums">
                    Tháng: <strong>{formatVndCurrency(p.monthlyPriceVnd)}</strong> · Năm:{' '}
                    <strong>{formatVndCurrency(p.yearlyPriceVnd)}</strong>
                  </div>
                  <div className="text-xs text-text-secondary space-y-1">
                    <p>Hỏi đáp/tháng: {p.aiMonthlyLimit < 0 ? 'Không giới hạn' : p.aiMonthlyLimit}</p>
                    <p>Lưu bảng tính: {p.savedCalcLimit < 0 ? 'Không giới hạn' : p.savedCalcLimit}</p>
                    <p>Phút gọi chuyên gia/tháng: {p.expertCallMinutesLimit}</p>
                    <p>Tắt quảng cáo: {p.hasAdsRemoved ? 'Có' : 'Không'}</p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Edit3 className="w-3.5 h-3.5" />}
                    onClick={() => {
                      setEditingPlan({ ...p });
                      setPlanFeaturesText(p.features.join('\n'));
                      setPlanChangeReason('');
                    }}
                  >
                    Chỉnh sửa giá & hạn mức
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </Card>

        {/* Cấu hình cổng thanh toán, VAT & gọi chuyên gia */}
        <Card>
          <div className="space-y-4">
            <h2 className="text-base font-bold text-text-primary">
              Cấu hình cổng thanh toán, VAT và cuộc gọi chuyên gia
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2 rounded-md border border-border p-3.5">
                <p className="text-sm font-semibold">Phương thức thanh toán</p>
                <Checkbox
                  id="cfg-vnpay"
                  checked={configDraft.vnpayEnabled}
                  onChange={(e) => setConfigDraft({ ...configDraft, vnpayEnabled: e.target.checked })}
                  label={`VNPay (${configDraft.gatewayModes.VNPAY.configured ? 'Đã kết nối thật' : 'Chưa kết nối thật — mô phỏng'})`}
                />
                <Checkbox
                  id="cfg-momo"
                  checked={configDraft.momoEnabled}
                  onChange={(e) => setConfigDraft({ ...configDraft, momoEnabled: e.target.checked })}
                  label={`MoMo (${configDraft.gatewayModes.MOMO.configured ? 'Đã kết nối thật' : 'Chưa kết nối thật — mô phỏng'})`}
                />
                <Checkbox
                  id="cfg-vietqr"
                  checked={configDraft.vietqrEnabled}
                  onChange={(e) => setConfigDraft({ ...configDraft, vietqrEnabled: e.target.checked })}
                  label={`VietQR (${configDraft.gatewayModes.VIETQR.configured ? 'Đã kết nối thật' : 'Chưa kết nối thật — mô phỏng'})`}
                />
              </div>

              <div className="space-y-3 rounded-md border border-border p-3.5">
                <p className="text-sm font-semibold">Thuế GTGT & thời gian gia hạn</p>
                <Checkbox
                  id="cfg-vat"
                  checked={configDraft.vatEnabled}
                  onChange={(e) => setConfigDraft({ ...configDraft, vatEnabled: e.target.checked })}
                  label="Áp dụng cộng thuế GTGT (VAT) khi thanh toán"
                />
                <Input
                  id="cfg-vat-rate"
                  label="Thuế suất GTGT (%)"
                  type="number"
                  value={String(configDraft.vatRatePercent)}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, vatRatePercent: Number(e.target.value || 0) })
                  }
                />
                <Input
                  id="cfg-grace-days"
                  label="Số ngày gia hạn thêm sau hết hạn"
                  type="number"
                  value={String(configDraft.gracePeriodDays)}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, gracePeriodDays: Number(e.target.value || 0) })
                  }
                />
              </div>

              <div className="space-y-2 rounded-md border border-border p-3.5">
                <p className="text-sm font-semibold">Gọi trực tiếp chuyên gia (Gói Đặc biệt)</p>
                <Checkbox
                  id="cfg-call-now"
                  checked={configDraft.callNowEnabled}
                  onChange={(e) => setConfigDraft({ ...configDraft, callNowEnabled: e.target.checked })}
                  label="Bật chế độ Gọi ngay khi có chuyên gia trực"
                />
                <Checkbox
                  id="cfg-call-schedule"
                  checked={configDraft.callScheduleEnabled}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, callScheduleEnabled: e.target.checked })
                  }
                  label="Bật chế độ Đặt lịch gọi theo khung giờ"
                />
                <p className="text-xs text-text-secondary pt-1">
                  Trạng thái tổng đài thoại:{' '}
                  <strong>
                    {configDraft.voipConfigured
                      ? 'Đã cấu hình kết nối VoIP thật'
                      : 'Đang chạy chế độ mô phỏng trên trình duyệt'}
                  </strong>
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <Button variant="primary" loading={savingConfig} onClick={handleSaveConfig}>
                Lưu cấu hình hệ thống
              </Button>
            </div>
          </div>
        </Card>

        {/* Danh sách thuê bao khách hàng & điều chỉnh thủ công */}
        <Card>
          <div className="space-y-3">
            <h2 className="text-base font-bold text-text-primary">
              Danh sách thuê bao khách hàng ({overview.subscriptions.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[700px]">
                <thead>
                  <tr className="border-b border-border bg-surface-muted/70 text-left">
                    <th className="py-2 px-3">Khách hàng</th>
                    <th className="py-2 px-3">Gói hiện tại</th>
                    <th className="py-2 px-3">Hết hạn</th>
                    <th className="py-2 px-3">Tự động gia hạn</th>
                    <th className="py-2 px-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {overview.subscriptions.map((s) => (
                    <tr key={s.userId}>
                      <td className="py-2 px-3">
                        <div className="font-semibold text-text-primary">{s.fullName}</div>
                        <div className="text-xs text-text-secondary">{s.email}</div>
                      </td>
                      <td className="py-2 px-3">
                        <Badge tone={s.planCode === 'SPECIAL' ? 'accent' : s.planCode === 'ADVANCED' ? 'primary' : 'neutral'}>
                          {PLAN_CODE_LABELS[s.planCode]}
                        </Badge>
                      </td>
                      <td className="py-2 px-3 font-mono text-xs">
                        {s.expiresAt ? new Date(s.expiresAt).toLocaleDateString('vi-VN') : 'Không giới hạn'}
                      </td>
                      <td className="py-2 px-3 text-xs">{s.autoRenew ? 'Đang bật' : 'Tắt'}</td>
                      <td className="py-2 px-3 text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setAdjustingSub(s);
                            setAdjustPlanCode(s.planCode);
                            setAdjustDays('30');
                            setAdjustReason('');
                          }}
                        >
                          Điều chỉnh / Gia hạn
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Card>

        {/* Lịch sử thay đổi cấu hình giá/gói */}
        {overview.history.length > 0 && (
          <Card>
            <div className="space-y-3">
              <h2 className="text-base font-bold text-text-primary">Lịch sử thay đổi giá & hạn mức gói</h2>
              <div className="space-y-2 text-sm">
                {overview.history.map((h) => (
                  <div key={h.id} className="rounded-md border border-border p-3 flex flex-wrap justify-between gap-2">
                    <div>
                      <strong>{PLAN_CODE_LABELS[h.planCode] || h.planCode}</strong> — {h.reason}
                      <span className="block text-xs text-text-secondary">
                        Người sửa: {h.changedByName}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-text-secondary">
                      {new Date(h.createdAt).toLocaleString('vi-VN')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        )}

        {/* Modal sửa cấu hình gói */}
        <Modal
          open={Boolean(editingPlan)}
          onClose={() => setEditingPlan(null)}
          title={editingPlan ? `Chỉnh sửa ${editingPlan.name}` : ''}
          size="lg"
        >
          {editingPlan && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  id="edit-plan-name"
                  label="Tên hiển thị gói"
                  value={editingPlan.name}
                  onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                />
                <Input
                  id="edit-plan-badge"
                  label="Nhãn nổi bật (ví dụ: Phổ biến nhất)"
                  value={editingPlan.badgeLabel || ''}
                  onChange={(e) => setEditingPlan({ ...editingPlan, badgeLabel: e.target.value })}
                />
                <Input
                  id="edit-plan-monthly"
                  label="Giá tháng (VNĐ)"
                  type="number"
                  value={String(editingPlan.monthlyPriceVnd)}
                  onChange={(e) =>
                    setEditingPlan({ ...editingPlan, monthlyPriceVnd: Number(e.target.value || 0) })
                  }
                />
                <Input
                  id="edit-plan-yearly"
                  label="Giá năm (VNĐ)"
                  type="number"
                  value={String(editingPlan.yearlyPriceVnd)}
                  onChange={(e) =>
                    setEditingPlan({ ...editingPlan, yearlyPriceVnd: Number(e.target.value || 0) })
                  }
                />
                <Input
                  id="edit-plan-ai"
                  label="Lượt hỏi đáp/tháng (-1 = không giới hạn)"
                  type="number"
                  value={String(editingPlan.aiMonthlyLimit)}
                  onChange={(e) =>
                    setEditingPlan({ ...editingPlan, aiMonthlyLimit: Number(e.target.value || 0) })
                  }
                />
                <Input
                  id="edit-plan-calc"
                  label="Số bảng tính lưu (-1 = không giới hạn)"
                  type="number"
                  value={String(editingPlan.savedCalcLimit)}
                  onChange={(e) =>
                    setEditingPlan({ ...editingPlan, savedCalcLimit: Number(e.target.value || 0) })
                  }
                />
                <Input
                  id="edit-plan-call-min"
                  label="Phút gọi chuyên gia/tháng"
                  type="number"
                  value={String(editingPlan.expertCallMinutesLimit)}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      expertCallMinutesLimit: Number(e.target.value || 0),
                    })
                  }
                />
                <Input
                  id="edit-plan-priority"
                  label="Phiếu hỗ trợ ưu tiên/tháng (-1 = không giới hạn)"
                  type="number"
                  value={String(editingPlan.priorityTicketLimit)}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      priorityTicketLimit: Number(e.target.value || 0),
                    })
                  }
                />
              </div>

              <Input
                id="edit-plan-sla"
                label="Cam kết phản hồi phiếu (SLA)"
                value={editingPlan.slaText}
                onChange={(e) => setEditingPlan({ ...editingPlan, slaText: e.target.value })}
              />

              <Textarea
                id="edit-plan-features"
                label="Danh sách quyền lợi hiển thị (mỗi dòng 1 mục)"
                rows={4}
                value={planFeaturesText}
                onChange={(e) => setPlanFeaturesText(e.target.value)}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Checkbox
                  id="edit-plan-deep"
                  checked={editingPlan.hasDeepContent}
                  onChange={(e) => setEditingPlan({ ...editingPlan, hasDeepContent: e.target.checked })}
                  label="Mở khóa cẩm nang chuyên sâu"
                />
                <Checkbox
                  id="edit-plan-export"
                  checked={editingPlan.hasExportPdf}
                  onChange={(e) => setEditingPlan({ ...editingPlan, hasExportPdf: e.target.checked })}
                  label="Cho phép in / xuất bảng tính"
                />
                <Checkbox
                  id="edit-plan-call"
                  checked={editingPlan.hasDirectExpertCall}
                  onChange={(e) =>
                    setEditingPlan({ ...editingPlan, hasDirectExpertCall: e.target.checked })
                  }
                  label="Cho phép gọi trực tiếp chuyên gia"
                />
                <Checkbox
                  id="edit-plan-noads"
                  checked={editingPlan.hasAdsRemoved}
                  onChange={(e) => setEditingPlan({ ...editingPlan, hasAdsRemoved: e.target.checked })}
                  label="Tắt hoàn toàn quảng cáo"
                />
                <Checkbox
                  id="edit-plan-active"
                  checked={editingPlan.isActive}
                  onChange={(e) => setEditingPlan({ ...editingPlan, isActive: e.target.checked })}
                  label="Hiển thị gói cho khách hàng đăng ký"
                />
              </div>

              <Input
                id="edit-plan-reason"
                label="Lý do thay đổi (bắt buộc để ghi lịch sử kiểm toán)"
                value={planChangeReason}
                onChange={(e) => setPlanChangeReason(e.target.value)}
                placeholder="Ví dụ: Điều chỉnh bảng giá quý 3 theo quyết định ban giám đốc..."
              />

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button variant="secondary" onClick={() => setEditingPlan(null)}>
                  Hủy
                </Button>
                <Button variant="primary" loading={savingPlan} onClick={handleSavePlan}>
                  Lưu thay đổi gói
                </Button>
              </div>
            </div>
          )}
        </Modal>

        {/* Modal điều chỉnh thuê bao thủ công */}
        <Modal
          open={Boolean(adjustingSub)}
          onClose={() => setAdjustingSub(null)}
          title="Điều chỉnh thuê bao thủ công"
          description={adjustingSub ? `${adjustingSub.fullName} (${adjustingSub.email})` : undefined}
          size="md"
        >
          {adjustingSub && (
            <div className="space-y-4">
              <Select
                id="adjust-plan-code"
                label="Gói dịch vụ mới"
                value={adjustPlanCode}
                onChange={(e) => setAdjustPlanCode(e.target.value as PlanCode)}
                options={[
                  { value: 'BASIC', label: 'Gói Cơ bản' },
                  { value: 'ADVANCED', label: 'Gói Nâng cao' },
                  { value: 'SPECIAL', label: 'Gói Đặc biệt' },
                ]}
              />
              {adjustPlanCode !== 'BASIC' && (
                <Input
                  id="adjust-days"
                  label="Số ngày hiệu lực kể từ hôm nay"
                  type="number"
                  value={adjustDays}
                  onChange={(e) => setAdjustDays(e.target.value)}
                />
              )}
              <Textarea
                id="adjust-reason"
                label="Lý do điều chỉnh (bắt buộc)"
                rows={3}
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="Ghi rõ căn cứ gia hạn, tặng gói hoặc hủy gói..."
              />
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setAdjustingSub(null)}>
                  Hủy
                </Button>
                <Button variant="primary" loading={savingAdjust} onClick={handleAdjustSubscription}>
                  Xác nhận điều chỉnh
                </Button>
              </div>
            </div>
          )}
        </Modal>
      </div>
    );
  }

  // =========================================================================
  // PHẦN 2: QUẢN LÝ GIAO DỊCH & XUẤT CSV
  // =========================================================================
  if (section === 'TRANSACTIONS') {
    return (
      <div className="space-y-4">
        <Card>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <Input
              id="tx-filter-q"
              label="Tìm mã giao dịch hoặc email"
              value={txFilterQ}
              onChange={(e) => setTxFilterQ(e.target.value)}
              placeholder="HV... hoặc email..."
            />
            <Select
              id="tx-filter-status"
              label="Trạng thái"
              value={txFilterStatus}
              onChange={(e) => setTxFilterStatus(e.target.value)}
              options={[
                { value: 'ALL', label: 'Tất cả trạng thái' },
                { value: 'SUCCEEDED', label: 'Thành công' },
                { value: 'PENDING', label: 'Đang chờ xác nhận' },
                { value: 'FAILED', label: 'Thất bại' },
                { value: 'EXPIRED', label: 'Hết hạn thanh toán' },
                { value: 'CANCELLED', label: 'Đã hủy' },
              ]}
            />
            <Select
              id="tx-filter-provider"
              label="Phương thức"
              value={txFilterProvider}
              onChange={(e) => setTxFilterProvider(e.target.value)}
              options={[
                { value: 'ALL', label: 'Tất cả cổng' },
                { value: 'VIETQR', label: 'Chuyển khoản VietQR' },
                { value: 'VNPAY', label: 'VNPay' },
                { value: 'MOMO', label: 'MoMo' },
              ]}
            />
            <Select
              id="tx-filter-mode"
              label="Nguồn giao dịch"
              value={txFilterMode}
              onChange={(e) => setTxFilterMode(e.target.value)}
              options={[
                { value: 'ALL', label: 'Tất cả' },
                { value: 'REAL', label: 'Chỉ giao dịch thật' },
                { value: 'MOCK', label: 'Chỉ mô phỏng (Sandbox)' },
              ]}
            />
            <div className="flex gap-2">
              <Button variant="primary" size="sm" onClick={loadTransactions}>
                Lọc
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={<Download className="w-4 h-4" />}
                onClick={handleExportCsv}
              >
                Xuất CSV
              </Button>
            </div>
          </div>
        </Card>

        {txError && (
          <Alert variant="danger" title="Không tải được danh sách giao dịch">
            <div className="flex items-center justify-between gap-2">
              <span>{txError}</span>
              <Button size="sm" variant="secondary" onClick={loadTransactions}>
                Thử lại
              </Button>
            </div>
          </Alert>
        )}

        <Card>
          {loadingTx ? (
            <Skeleton lines={6} />
          ) : transactions.length === 0 ? (
            <EmptyState
              title="Chưa có giao dịch phù hợp bộ lọc"
              description="Thử thay đổi bộ lọc hoặc tạo giao dịch nâng cấp gói từ tài khoản khách hàng."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-border bg-surface-muted/70 text-left">
                    <th className="py-2 px-3">Mã giao dịch</th>
                    <th className="py-2 px-3">Người dùng</th>
                    <th className="py-2 px-3">Gói</th>
                    <th className="py-2 px-3">Cổng / Chế độ</th>
                    <th className="py-2 px-3">Số tiền</th>
                    <th className="py-2 px-3">Trạng thái</th>
                    <th className="py-2 px-3 text-right">Đối soát</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {transactions.map((t) => (
                    <tr key={t.transactionCode}>
                      <td className="py-2.5 px-3 font-mono text-xs font-semibold">{t.transactionCode}</td>
                      <td className="py-2.5 px-3 text-xs">{t.userEmail}</td>
                      <td className="py-2.5 px-3 text-xs">
                        {PLAN_CODE_LABELS[t.planCode]} · {BILLING_CYCLE_LABELS[t.billingCycle]}
                      </td>
                      <td className="py-2.5 px-3 text-xs">
                        {PAYMENT_PROVIDER_LABELS[t.provider]}{' '}
                        <Badge tone={t.isMock ? 'warning' : 'success'} hideIcon className="ml-1">
                          {t.isMock ? 'Mô phỏng' : 'Cổng thật'}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums font-semibold">
                        {formatVndCurrency(t.totalAmountVnd)}
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge
                          tone={
                            t.status === 'SUCCEEDED'
                              ? 'success'
                              : t.status === 'PENDING'
                                ? 'warning'
                                : 'danger'
                          }
                        >
                          {PAYMENT_STATUS_LABELS[t.status] || t.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleReconcileTx(t.transactionCode)}
                        >
                          Đối soát
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    );
  }

  // =========================================================================
  // PHẦN 3: QUẢN TRỊ BANNER QUẢNG CÁO & BÁO CÁO CTR (D3–D5)
  // =========================================================================
  return (
    <div className="space-y-6">
      {/* Cấu hình vị trí quảng cáo toàn hệ thống */}
      {configDraft && (
        <Card>
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-text-primary">
                  Bật/tắt vị trí hiển thị quảng cáo và giới hạn tần suất
                </h2>
                <p className="text-xs text-text-secondary">
                  Gói Đặc biệt và vai trò nội bộ luôn mặc định 0 quảng cáo (kể cả banner nội bộ).
                </p>
              </div>
              <Button variant="primary" size="sm" loading={savingConfig} onClick={handleSaveConfig}>
                Lưu cấu hình vị trí
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {ALL_SLOTS.map((slot) => (
                <Checkbox
                  key={slot}
                  id={`slot-toggle-${slot}`}
                  checked={configDraft.adSlotsConfig.enabledSlots[slot]}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      adSlotsConfig: {
                        ...configDraft.adSlotsConfig,
                        enabledSlots: {
                          ...configDraft.adSlotsConfig.enabledSlots,
                          [slot]: e.target.checked,
                        },
                      },
                    })
                  }
                  label={AD_SLOT_LABELS[slot]}
                />
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-border">
              <Select
                id="cfg-adv-slot"
                label="Vị trí duy nhất hiển thị cho Gói Nâng cao"
                value={configDraft.adSlotsConfig.advancedAllowedSlot}
                onChange={(e) =>
                  setConfigDraft({
                    ...configDraft,
                    adSlotsConfig: {
                      ...configDraft.adSlotsConfig,
                      advancedAllowedSlot: e.target.value as AdSlotCode,
                    },
                  })
                }
                options={ALL_SLOTS.map((s) => ({ value: s, label: AD_SLOT_LABELS[s] }))}
              />
              <Select
                id="cfg-login-mode"
                label="Cột bên màn hình đăng nhập"
                value={configDraft.adSlotsConfig.loginSideMode}
                onChange={(e) =>
                  setConfigDraft({
                    ...configDraft,
                    adSlotsConfig: {
                      ...configDraft.adSlotsConfig,
                      loginSideMode: e.target.value as 'BRAND' | 'AD',
                    },
                  })
                }
                options={[
                  { value: 'BRAND', label: 'Ảnh giới thiệu thương hiệu mặc định' },
                  { value: 'AD', label: 'Hiển thị banner quảng cáo đã duyệt' },
                ]}
              />
              <Input
                id="cfg-freq-cap"
                label="Số lần hiển thị tối đa / người / ngày"
                type="number"
                value={String(configDraft.adSlotsConfig.frequencyCapPerDay)}
                onChange={(e) =>
                  setConfigDraft({
                    ...configDraft,
                    adSlotsConfig: {
                      ...configDraft.adSlotsConfig,
                      frequencyCapPerDay: Number(e.target.value || 3),
                    },
                  })
                }
              />
            </div>
          </div>
        </Card>
      )}

      {/* Danh sách banner & báo cáo CTR */}
      <Card>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-text-primary">
              Danh sách banner quảng cáo & thống kê hiển thị / nhấp ({banners.length})
            </h2>
            <Button
              variant="primary"
              size="sm"
              icon={<Plus className="w-4 h-4" />}
              onClick={() => {
                setEditingBannerCode(null);
                setAdForm({
                  internalTitle: '',
                  imageUrl: '/assets/banners/house_advanced_banner.png',
                  imageWidth: 960,
                  imageHeight: 140,
                  imageSizeBytes: 6000,
                  targetUrl: 'https://',
                  altText: '',
                  slotCode: 'HOME_TOP',
                  targetPlans: ['BASIC'],
                  targetAudiences: ['SME', 'HKD', 'INDIVIDUAL'],
                  startAt: new Date().toISOString().slice(0, 10),
                  endAt: `${new Date().getFullYear() + 1}-12-31`,
                  priorityWeight: 10,
                  isHouseAd: false,
                  status: 'PENDING_APPROVAL',
                });
                setAdModalOpen(true);
              }}
            >
              Tạo banner mới
            </Button>
          </div>

          {adsError && (
            <Alert variant="danger" title="Không tải được danh sách quảng cáo">
              <Button size="sm" variant="secondary" onClick={loadBanners}>
                Thử lại
              </Button>
            </Alert>
          )}

          {loadingAds ? (
            <Skeleton lines={5} />
          ) : banners.length === 0 ? (
            <EmptyState title="Chưa có banner quảng cáo nào" description="Bấm Tạo banner mới để thêm chiến dịch." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[820px]">
                <thead>
                  <tr className="border-b border-border bg-surface-muted/70 text-left">
                    <th className="py-2 px-3">Banner</th>
                    <th className="py-2 px-3">Vị trí</th>
                    <th className="py-2 px-3">Thời hạn</th>
                    <th className="py-2 px-3">Hiển thị / Nhấp / CTR</th>
                    <th className="py-2 px-3">Trạng thái</th>
                    <th className="py-2 px-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {banners.map((b) => (
                    <tr key={b.bannerCode}>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-text-primary">{b.internalTitle}</div>
                        <div className="text-xs text-text-secondary">
                          {b.bannerCode} {b.isHouseAd ? '· Banner nội bộ' : '· Quảng cáo đối tác'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-xs">{AD_SLOT_LABELS[b.slotCode] || b.slotCode}</td>
                      <td className="py-2.5 px-3 font-mono text-xs">
                        {b.startAt} → {b.endAt}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-xs">
                        {b.impressions} / {b.clicks} / <strong>{b.ctrPercent}%</strong>
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge
                          tone={
                            b.status === 'ACTIVE'
                              ? 'success'
                              : b.status === 'PENDING_APPROVAL'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {AD_STATUS_LABELS[b.status] || b.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1">
                          {b.status !== 'ACTIVE' ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Duyệt và bật banner ${b.internalTitle}`}
                              icon={<PlayCircle className="w-4 h-4 text-success" />}
                              onClick={() => handleBannerStatus(b.bannerCode, 'ACTIVE')}
                            >
                              Bật
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Tạm dừng banner ${b.internalTitle}`}
                              icon={<PauseCircle className="w-4 h-4 text-warning" />}
                              onClick={() => handleBannerStatus(b.bannerCode, 'PAUSED')}
                            >
                              Tạm dừng
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Sửa banner ${b.internalTitle}`}
                            icon={<Edit3 className="w-4 h-4" />}
                            onClick={() => {
                              setEditingBannerCode(b.bannerCode);
                              setAdForm({
                                internalTitle: b.internalTitle,
                                imageUrl: b.imageUrl,
                                imageWidth: b.imageWidth,
                                imageHeight: b.imageHeight,
                                imageSizeBytes: b.imageSizeBytes,
                                targetUrl: b.targetUrl,
                                altText: b.altText,
                                slotCode: b.slotCode,
                                targetPlans: b.targetPlans,
                                targetAudiences: b.targetAudiences,
                                startAt: b.startAt,
                                endAt: b.endAt,
                                priorityWeight: b.priorityWeight,
                                isHouseAd: b.isHouseAd,
                                status: b.status,
                              });
                              setAdModalOpen(true);
                            }}
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Xóa banner ${b.internalTitle}`}
                            icon={<Trash2 className="w-4 h-4 text-danger" />}
                            onClick={() => setConfirmDeleteBanner(b)}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      {/* Modal tạo / sửa banner kèm xem trước đúng kích thước */}
      <Modal
        open={adModalOpen}
        onClose={() => setAdModalOpen(false)}
        title={editingBannerCode ? `Chỉnh sửa banner ${editingBannerCode}` : 'Tạo banner quảng cáo mới'}
        size="lg"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              id="ad-title"
              label="Tiêu đề nội bộ"
              value={adForm.internalTitle}
              onChange={(e) => setAdForm({ ...adForm, internalTitle: e.target.value })}
              placeholder="Ví dụ: Chiến dịch phần mềm hóa đơn điện tử Q3"
            />
            <Select
              id="ad-slot"
              label="Vị trí hiển thị"
              value={adForm.slotCode}
              onChange={(e) => setAdForm({ ...adForm, slotCode: e.target.value as AdSlotCode })}
              options={ALL_SLOTS.map((s) => ({ value: s, label: AD_SLOT_LABELS[s] }))}
            />
            <Input
              id="ad-target-url"
              label="Đường dẫn đích (https:// hoặc đường dẫn nội bộ /goi-dich-vu)"
              value={adForm.targetUrl}
              onChange={(e) => setAdForm({ ...adForm, targetUrl: e.target.value })}
            />
            <Input
              id="ad-priority"
              label="Trọng số ưu tiên hiển thị (1–100)"
              type="number"
              value={String(adForm.priorityWeight)}
              onChange={(e) => setAdForm({ ...adForm, priorityWeight: Number(e.target.value || 10) })}
            />
            <Input
              id="ad-start"
              label="Ngày bắt đầu"
              type="date"
              value={adForm.startAt}
              onChange={(e) => setAdForm({ ...adForm, startAt: e.target.value })}
            />
            <Input
              id="ad-end"
              label="Ngày kết thúc"
              type="date"
              value={adForm.endAt}
              onChange={(e) => setAdForm({ ...adForm, endAt: e.target.value })}
            />
          </div>

          <Input
            id="ad-alt"
            label="Mô tả ảnh thay thế và thông điệp hiển thị (tiếng Việt)"
            value={adForm.altText}
            onChange={(e) => setAdForm({ ...adForm, altText: e.target.value })}
            placeholder="Thông điệp ngắn gọn, rõ ràng cho người đọc..."
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <Input
              id="ad-image-url"
              label="URL ảnh banner (WebP/PNG/JPG <= 200 KB)"
              value={adForm.imageUrl}
              onChange={(e) => setAdForm({ ...adForm, imageUrl: e.target.value })}
            />
            <Input
              id="ad-image-upload"
              label="Hoặc tải tệp ảnh từ máy (tối đa 200 KB)"
              type="file"
              accept="image/webp,image/png,image/jpeg"
              onChange={handleBannerFileChange}
            />
          </div>

          <div className="flex flex-wrap gap-4">
            <Checkbox
              id="ad-plan-basic"
              checked={adForm.targetPlans.includes('BASIC')}
              onChange={(e) => {
                const next = e.target.checked
                  ? Array.from(new Set([...adForm.targetPlans, 'BASIC']))
                  : adForm.targetPlans.filter((x) => x !== 'BASIC');
                setAdForm({ ...adForm, targetPlans: next });
              }}
              label="Hiển thị với Gói Cơ bản"
            />
            <Checkbox
              id="ad-plan-adv"
              checked={adForm.targetPlans.includes('ADVANCED')}
              onChange={(e) => {
                const next = e.target.checked
                  ? Array.from(new Set([...adForm.targetPlans, 'ADVANCED']))
                  : adForm.targetPlans.filter((x) => x !== 'ADVANCED');
                setAdForm({ ...adForm, targetPlans: next });
              }}
              label="Hiển thị với Gói Nâng cao"
            />
            <Checkbox
              id="ad-house-flag"
              checked={adForm.isHouseAd}
              onChange={(e) => setAdForm({ ...adForm, isHouseAd: e.target.checked })}
              label="Đánh dấu là banner nội bộ (giới thiệu gói Hiển Vinh)"
            />
          </div>

          {/* Xem trước đúng khung hiển thị trước khi duyệt */}
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-secondary">
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              Xem trước đúng khung hiển thị ({adForm.imageWidth}×{adForm.imageHeight}px · ~{Math.round(adForm.imageSizeBytes / 1024)} KB)
            </span>
            <div className="rounded-md border border-border overflow-hidden bg-surface">
              <div className="px-3 py-1 bg-surface-muted/70 border-b border-border text-xs font-semibold text-text-secondary">
                Quảng cáo{adForm.isHouseAd ? ' · Giới thiệu gói' : ''}
              </div>
              <div className="relative aspect-[16/3] max-h-[120px] w-full bg-surface-muted overflow-hidden">
                <img
                  src={adForm.imageUrl}
                  alt={adForm.altText || 'Xem trước banner'}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-text-primary/80 via-text-primary/55 to-transparent flex items-center p-3">
                  <p className="text-sm font-bold text-white line-clamp-2">
                    {adForm.altText || 'Nhập thông điệp hiển thị để xem trước tại đây'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button variant="secondary" onClick={() => setAdModalOpen(false)}>
              Hủy
            </Button>
            <Button
              variant="primary"
              loading={savingAd}
              icon={<CheckCircle2 className="w-4 h-4" />}
              onClick={handleSaveBanner}
            >
              {editingBannerCode ? 'Lưu cập nhật' : 'Tạo banner'}
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDeleteBanner)}
        title="Xóa banner quảng cáo?"
        description={
          confirmDeleteBanner
            ? `Bạn chắc chắn muốn xóa banner "${confirmDeleteBanner.internalTitle}" (${confirmDeleteBanner.bannerCode})? Thao tác này không thể hoàn tác.`
            : ''
        }
        confirmLabel="Xóa banner"
        cancelLabel="Hủy"
        variant="danger"
        onCancel={() => setConfirmDeleteBanner(null)}
        onConfirm={handleDeleteBanner}
      />
    </div>
  );
};
