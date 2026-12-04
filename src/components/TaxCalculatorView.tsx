// src/components/TaxCalculatorView.tsx
import React, { useState, useEffect } from 'react';
import {
  Calculator,
  FileCheck2,
  ChevronDown,
  Printer,
  Sparkles,
  RotateCcw,
  Bookmark,
  Trash2,
  History,
  ArrowDown,
} from 'lucide-react';
import { PlanCode, SessionUser } from '../types.ts';
import { formatAudienceLabel } from '../labels.ts';
import {
  Button,
  Input,
  Checkbox,
  MoneyInput,
  formatQuickVietnameseMoney,
  Select,
  Card,
  Alert,
  Tabs,
  Badge,
  EmptyState,
  PageHeader,
  Toast,
} from './ui/index.ts';
import { AdBannerSlot } from './AdBannerSlot.tsx';

export interface TaxCalculatorViewProps {
  token: string;
  user: SessionUser;
  transactionDate: string;
  activeAudience: 'SME' | 'HKD' | 'INDIVIDUAL';
  planCode?: PlanCode;
  onRequireUpgrade?: (featureKey: string, requiredPlanCode: PlanCode, customMessage?: string) => void;
  onNavigateInternal?: (path: string) => void;
  onUsageChanged?: () => void;
}

type CalcCategory = 'SME_VAT_CIT' | 'HKD_TT40' | 'LATE_PAYMENT_PIT' | 'FCT_SCT';

interface SavedTaxCalculation {
  id: string;
  savedAt: string;
  label: string;
  category: CalcCategory;
  audience: 'SME' | 'HKD' | 'INDIVIDUAL';
  transactionDate: string;
  totalTaxPayableVnd: number;
  inputs: {
    smeRev: string;
    smeInputVat: string;
    smeDeductibleExp: string;
    smeVat8: boolean;
    smeNonDeductibleExp: string;
    hkdRev: string;
    hkdSector:
      | 'DISTRIBUTION_GOODS'
      | 'SERVICES_NO_MATERIAL'
      | 'PRODUCTION_TRANSPORT'
      | 'OTHER_ACTIVITIES';
    pitSalary: string;
    pitInsurance: string;
    pitDependents: string;
    pitFreelance: string;
    pitRealEstate: string;
    overdueTax: string;
    overdueDays: string;
    fctVal: string;
    fctType: 'NET' | 'GROSS';
    fctActivity:
      | 'SERVICES_SOFTWARE'
      | 'MACHINERY_WITH_SERVICES'
      | 'ROYALTIES_INTEREST'
      | 'GOODS_SUPPLY';
    sctPrice: string;
    sctRate: string;
  };
  result: any;
}

function getCategoryForAudience(audience: 'SME' | 'HKD' | 'INDIVIDUAL'): CalcCategory {
  if (audience === 'HKD') return 'HKD_TT40';
  if (audience === 'INDIVIDUAL') return 'LATE_PAYMENT_PIT';
  return 'SME_VAT_CIT';
}

const CATEGORY_TITLES: Record<CalcCategory, string> = {
  SME_VAT_CIT: 'Thuế GTGT và TNDN doanh nghiệp nhỏ',
  HKD_TT40: 'Thuế hộ kinh doanh',
  LATE_PAYMENT_PIT: 'Thuế thu nhập cá nhân',
  FCT_SCT: 'Thuế nhà thầu và tiêu thụ đặc biệt',
};

export const TaxCalculatorView: React.FC<TaxCalculatorViewProps> = ({
  token,
  user,
  transactionDate,
  activeAudience,
  planCode,
  onRequireUpgrade,
  onNavigateInternal,
  onUsageChanged,
}) => {
  const isInternalStaff = ['AGENT', 'EDITOR', 'EXPERT', 'ADMIN'].includes(user.role);
  const storageKey = `hv_saved_tax_calcs_v1_${user.uid || user.email}`;

  const [selectedCategory, setSelectedCategory] = useState<CalcCategory>(() =>
    getCategoryForAudience(activeAudience)
  );

  // 1. Doanh nghiệp vừa và nhỏ
  const [smeRev, setSmeRev] = useState<string>('');
  const [smeInputVat, setSmeInputVat] = useState<string>('');
  const [smeDeductibleExp, setSmeDeductibleExp] = useState<string>('');
  const [smeVat8, setSmeVat8] = useState<boolean>(true);
  const [smeNonDeductibleExp, setSmeNonDeductibleExp] = useState<string>('');

  // 2. Hộ kinh doanh
  const [hkdRev, setHkdRev] = useState<string>('');
  const [hkdSector, setHkdSector] = useState<
    'DISTRIBUTION_GOODS' | 'SERVICES_NO_MATERIAL' | 'PRODUCTION_TRANSPORT' | 'OTHER_ACTIVITIES'
  >('DISTRIBUTION_GOODS');

  // 3. Cá nhân
  const [pitSalary, setPitSalary] = useState<string>('');
  const [pitInsurance, setPitInsurance] = useState<string>('');
  const [pitDependents, setPitDependents] = useState<string>('');
  const [pitFreelance, setPitFreelance] = useState<string>('');
  const [pitRealEstate, setPitRealEstate] = useState<string>('');
  const [overdueTax, setOverdueTax] = useState<string>('');
  const [overdueDays, setOverdueDays] = useState<string>('');

  // 4. Thuế nhà thầu & tiêu thụ đặc biệt
  const [fctVal, setFctVal] = useState<string>('');
  const [fctType, setFctType] = useState<'NET' | 'GROSS'>('NET');
  const [fctActivity, setFctActivity] = useState<
    'SERVICES_SOFTWARE' | 'MACHINERY_WITH_SERVICES' | 'ROYALTIES_INTEREST' | 'GOODS_SUPPLY'
  >('SERVICES_SOFTWARE');
  const [sctPrice, setSctPrice] = useState<string>('');
  const [sctRate, setSctRate] = useState<string>('');

  const [isOtherFieldsOpen, setIsOtherFieldsOpen] = useState<boolean>(false);
  const [isBreakdownOpen, setIsBreakdownOpen] = useState<boolean>(true);

  const [calcResult, setCalcResult] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Yêu cầu D3: Danh sách phép tính đã lưu (lưu cục bộ theo tài khoản)
  const [savedCalculations, setSavedCalculations] = useState<SavedTaxCalculation[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/tax/saved', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.items) return;
        const mapped: SavedTaxCalculation[] = data.items.map((item: any) => ({
          id: item.calcCode,
          savedAt: new Date(item.createdAt).toLocaleString('vi-VN', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          }),
          label: item.label,
          category: item.category as CalcCategory,
          audience: item.audience as 'SME' | 'HKD' | 'INDIVIDUAL',
          transactionDate: item.transactionDate,
          totalTaxPayableVnd: item.totalTaxPayableVnd,
          inputs: item.payload?.inputs || {},
          result: item.payload?.result || null,
        }));
        setSavedCalculations(mapped);
      })
      .catch(() => {
        // Fallback giữ danh sách cục bộ nếu lỗi mạng tạm thời
      });
    return () => {
      cancelled = true;
    };
  }, [token, storageKey]);

  const persistSavedCalculations = (items: SavedTaxCalculation[]) => {
    setSavedCalculations(items);
    try {
      localStorage.setItem(storageKey, JSON.stringify(items));
    } catch {
      // Bỏ qua lỗi tràn bộ nhớ trình duyệt
    }
  };

  const clearOldResult = () => {
    if (calcResult !== null) setCalcResult(null);
    if (errorMsg !== null) setErrorMsg(null);
  };

  useEffect(() => {
    setSelectedCategory(getCategoryForAudience(activeAudience));
    setCalcResult(null);
    setErrorMsg(null);
    setIsOtherFieldsOpen(false);
  }, [activeAudience, transactionDate]);

  const handleFillExample = () => {
    clearOldResult();
    if (selectedCategory === 'SME_VAT_CIT') {
      setSmeRev('500000000');
      setSmeDeductibleExp('350000000');
      setSmeInputVat('25000000');
      setSmeVat8(true);
      setSmeNonDeductibleExp('30000000');
    } else if (selectedCategory === 'HKD_TT40') {
      setHkdRev('480000000');
      setHkdSector('DISTRIBUTION_GOODS');
    } else if (selectedCategory === 'LATE_PAYMENT_PIT') {
      setPitSalary('30000000');
      setPitInsurance('2600000');
      setPitDependents('1');
      setPitFreelance('20000000');
      setPitRealEstate('');
      setOverdueTax('');
      setOverdueDays('');
    } else if (selectedCategory === 'FCT_SCT') {
      setFctVal('100000000');
      setFctType('NET');
      setFctActivity('SERVICES_SOFTWARE');
      setSctPrice('');
      setSctRate('35');
    }
  };

  const handleClearInputs = () => {
    clearOldResult();
    if (selectedCategory === 'SME_VAT_CIT') {
      setSmeRev('');
      setSmeDeductibleExp('');
      setSmeInputVat('');
      setSmeNonDeductibleExp('');
    } else if (selectedCategory === 'HKD_TT40') {
      setHkdRev('');
    } else if (selectedCategory === 'LATE_PAYMENT_PIT') {
      setPitSalary('');
      setPitInsurance('');
      setPitDependents('');
      setPitFreelance('');
      setPitRealEstate('');
      setOverdueTax('');
      setOverdueDays('');
    } else if (selectedCategory === 'FCT_SCT') {
      setFctVal('');
      setSctPrice('');
      setSctRate('');
    }
  };

  const parseNonNegativeNumber = (raw: string): number => {
    if (!raw || raw.trim() === '') return 0;
    const num = Number(raw.replace(/[^\d]/g, ''));
    return Number.isNaN(num) || num < 0 ? 0 : num;
  };

  const handleCalculate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (
      selectedCategory === 'SME_VAT_CIT' &&
      smeRev.trim() === '' &&
      smeDeductibleExp.trim() === ''
    ) {
      setErrorMsg('Vui lòng nhập số liệu doanh thu hoặc bấm "Dùng ví dụ" trước khi tính thuế.');
      return;
    }
    if (selectedCategory === 'HKD_TT40' && hkdRev.trim() === '') {
      setErrorMsg('Vui lòng nhập doanh thu năm hoặc bấm "Dùng ví dụ" trước khi tính thuế.');
      return;
    }
    if (
      selectedCategory === 'LATE_PAYMENT_PIT' &&
      pitSalary.trim() === '' &&
      pitFreelance.trim() === '' &&
      pitRealEstate.trim() === '' &&
      overdueTax.trim() === ''
    ) {
      setErrorMsg(
        'Vui lòng nhập ít nhất một khoản thu nhập hoặc bấm "Dùng ví dụ" trước khi tính thuế.'
      );
      return;
    }
    if (selectedCategory === 'FCT_SCT' && fctVal.trim() === '' && sctPrice.trim() === '') {
      setErrorMsg('Vui lòng nhập giá trị hợp đồng hoặc bấm "Dùng ví dụ" trước khi tính thuế.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/v1/tax/calculate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          category: selectedCategory,
          audience: activeAudience,
          transactionDate,
          smeRevenueExclVat: parseNonNegativeNumber(smeRev),
          smeInputVatDeductible: parseNonNegativeNumber(smeInputVat),
          smeEligibleFor8PercentVat: smeVat8,
          smeDeductibleExpenses: parseNonNegativeNumber(smeDeductibleExp),
          smeNonDeductibleExpenses: parseNonNegativeNumber(smeNonDeductibleExp),
          smePreferentialCitRate: 20,
          hkdAnnualRevenue: parseNonNegativeNumber(hkdRev),
          hkdBusinessSector: hkdSector,
          overdueTaxAmount: parseNonNegativeNumber(overdueTax),
          overdueDays: parseNonNegativeNumber(overdueDays),
          pitGrossMonthlyIncome: parseNonNegativeNumber(pitSalary),
          pitMandatoryInsurance: parseNonNegativeNumber(pitInsurance),
          pitDependentsCount: parseNonNegativeNumber(pitDependents),
          pitFreelanceIncome: parseNonNegativeNumber(pitFreelance),
          pitRealEstateTransferValue: parseNonNegativeNumber(pitRealEstate),
          fctContractValue: parseNonNegativeNumber(fctVal),
          fctContractType: fctType,
          fctActivityType: fctActivity,
          sctSellingPriceExclVat: parseNonNegativeNumber(sctPrice),
          sctTaxRatePercent: sctRate.trim() === '' ? 35 : parseNonNegativeNumber(sctRate),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setErrorMsg(data.error || 'Không thể thực hiện tính thuế.');
      } else {
        setCalcResult(data.calculation);
        setIsBreakdownOpen(true);
      }
    } catch {
      setErrorMsg('Không thể kết nối tới máy chủ tính thuế.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveCalculation = async () => {
    if (!calcResult) return;
    const nowLabel = new Date().toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    const inputsSnapshot = {
      smeRev,
      smeInputVat,
      smeDeductibleExp,
      smeVat8,
      smeNonDeductibleExp,
      hkdRev,
      hkdSector,
      pitSalary,
      pitInsurance,
      pitDependents,
      pitFreelance,
      pitRealEstate,
      overdueTax,
      overdueDays,
      fctVal,
      fctType,
      fctActivity,
      sctPrice,
      sctRate,
    };
    const label = `${CATEGORY_TITLES[selectedCategory]} (${transactionDate})`;

    try {
      const res = await fetch('/api/v1/tax/saved', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          label,
          category: selectedCategory,
          audience: activeAudience,
          transactionDate,
          totalTaxPayableVnd: calcResult.totalTaxPayableVnd,
          payload: { inputs: inputsSnapshot, result: calcResult },
        }),
      });
      const data = await res.json();
      if (res.status === 403 && data?.code === 'ENTITLEMENT_REQUIRED') {
        onRequireUpgrade?.(
          data.featureKey || 'SAVED_CALC_QUOTA',
          (data.requiredPlanCode as PlanCode) || 'ADVANCED',
          data.error
        );
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'Không lưu được phép tính thuế.');
        return;
      }
      const entry: SavedTaxCalculation = {
        id: data.item?.calcCode || `calc-${Date.now()}`,
        savedAt: nowLabel,
        label,
        category: selectedCategory,
        audience: activeAudience,
        transactionDate,
        totalTaxPayableVnd: calcResult.totalTaxPayableVnd,
        inputs: inputsSnapshot,
        result: calcResult,
      };
      persistSavedCalculations([entry, ...savedCalculations]);
      onUsageChanged?.();
      setToastMsg('Đã lưu bảng tính thuế vào tài khoản của bạn.');
    } catch {
      setErrorMsg('Không thể kết nối máy chủ để lưu bảng tính thuế.');
    }
  };

  const handlePrintExport = async () => {
    try {
      const res = await fetch('/api/v1/tax/export-check', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.status === 403 && data?.code === 'ENTITLEMENT_REQUIRED') {
        onRequireUpgrade?.(
          data.featureKey || 'EXPORT_PDF',
          (data.requiredPlanCode as PlanCode) || 'ADVANCED',
          data.error
        );
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể xuất bảng tính lúc này.');
        return;
      }
      window.print();
    } catch {
      setErrorMsg('Không kiểm tra được quyền xuất bảng tính.');
    }
  };

  const handleRestoreCalculation = (entry: SavedTaxCalculation) => {
    setSelectedCategory(entry.category);
    setSmeRev(entry.inputs.smeRev);
    setSmeInputVat(entry.inputs.smeInputVat);
    setSmeDeductibleExp(entry.inputs.smeDeductibleExp);
    setSmeVat8(entry.inputs.smeVat8);
    setSmeNonDeductibleExp(entry.inputs.smeNonDeductibleExp);
    setHkdRev(entry.inputs.hkdRev);
    setHkdSector(entry.inputs.hkdSector);
    setPitSalary(entry.inputs.pitSalary);
    setPitInsurance(entry.inputs.pitInsurance);
    setPitDependents(entry.inputs.pitDependents);
    setPitFreelance(entry.inputs.pitFreelance);
    setPitRealEstate(entry.inputs.pitRealEstate);
    setOverdueTax(entry.inputs.overdueTax);
    setOverdueDays(entry.inputs.overdueDays);
    setFctVal(entry.inputs.fctVal);
    setFctType(entry.inputs.fctType);
    setFctActivity(entry.inputs.fctActivity);
    setSctPrice(entry.inputs.sctPrice);
    setSctRate(entry.inputs.sctRate);
    setCalcResult(entry.result);
    setErrorMsg(null);
    setIsBreakdownOpen(true);
    if (
      entry.inputs.smeNonDeductibleExp ||
      entry.inputs.pitFreelance ||
      entry.inputs.pitRealEstate ||
      entry.inputs.overdueTax ||
      entry.inputs.sctPrice
    ) {
      setIsOtherFieldsOpen(true);
    }
    setToastMsg(`Đã khôi phục thông số phép tính "${entry.label}".`);
    document.getElementById('muc-thong-so')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleDeleteSavedCalculation = async (id: string) => {
    persistSavedCalculations(savedCalculations.filter((item) => item.id !== id));
    await fetch(`/api/v1/tax/saved/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
    onUsageChanged?.();
  };

  const scrollToSection = (sectionId: string) => {
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const visibleSaved = isInternalStaff
    ? savedCalculations
    : savedCalculations.filter((c) => c.category === selectedCategory);

  return (
    <div
      className={`max-w-6xl mx-auto space-y-[var(--density-section-gap)] ${
        calcResult ? 'pb-20 lg:pb-0' : ''
      }`}
    >
      <Toast message={toastMsg} variant="success" onClose={() => setToastMsg(null)} />

      <PageHeader
        title="Tính thuế"
        description={`Ước tính số thuế phải nộp theo ngày giao dịch ${transactionDate} cho đối tượng ${formatAudienceLabel(
          activeAudience
        )}.`}
        action={
          <div className="flex flex-wrap items-center gap-2 no-print">
            <Button
              variant="outline"
              onClick={handleFillExample}
              icon={<Sparkles className="w-4 h-4" />}
            >
              Dùng ví dụ
            </Button>
            <Button
              variant="ghost"
              onClick={handleClearInputs}
              icon={<RotateCcw className="w-4 h-4" />}
            >
              Xóa số liệu
            </Button>
          </div>
        }
      />

      <Alert variant="warning">
        <span className="font-semibold">
          Quy tắc đang được cập nhật, kết quả chỉ để tham khảo
        </span>
      </Alert>

      {/* Yêu cầu D3: Neo cuộn theo 4 nhóm thuế (mỗi nhóm có ID neo độc lập) và các phần của biểu mẫu */}
      <nav
        aria-label="Mục lục nhanh công cụ tính thuế"
        className="space-y-2 text-sm no-print"
      >
        {isInternalStaff && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-text-secondary font-medium mr-1">Nhóm thuế:</span>
            {(
              [
                {
                  id: 'SME_VAT_CIT',
                  anchorId: 'nhom-thue-doanh-nghiep',
                  label: '1. Doanh nghiệp nhỏ',
                },
                {
                  id: 'HKD_TT40',
                  anchorId: 'nhom-thue-ho-kinh-doanh',
                  label: '2. Hộ kinh doanh',
                },
                {
                  id: 'LATE_PAYMENT_PIT',
                  anchorId: 'nhom-thue-tncn',
                  label: '3. Thuế TNCN',
                },
                {
                  id: 'FCT_SCT',
                  anchorId: 'nhom-thue-nha-thau-ttdb',
                  label: '4. Nhà thầu & TTĐB',
                },
              ] as Array<{ id: CalcCategory; anchorId: string; label: string }>
            ).map((grp) => (
              <Button
                key={grp.id}
                variant={selectedCategory === grp.id ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => {
                  setSelectedCategory(grp.id);
                  setCalcResult(null);
                  setErrorMsg(null);
                  setIsOtherFieldsOpen(false);
                  window.requestAnimationFrame(() => scrollToSection(grp.anchorId));
                }}
              >
                {grp.label}
              </Button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-text-secondary font-medium mr-1">Chuyển nhanh:</span>
          <Button variant="ghost" size="sm" onClick={() => scrollToSection('muc-thong-so')}>
            Thông số chính
          </Button>
          {selectedCategory !== 'HKD_TT40' && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setIsOtherFieldsOpen(true);
                window.setTimeout(() => scrollToSection('muc-khoan-khac'), 40);
              }}
            >
              Khoản khác
            </Button>
          )}
          {calcResult && (
            <Button variant="ghost" size="sm" onClick={() => scrollToSection('muc-ket-qua')}>
              Kết quả chi tiết
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => scrollToSection('muc-da-luu')}>
            Phép tính đã lưu ({visibleSaved.length})
          </Button>
        </div>
      </nav>

      {/* Bố cục 2 cột trên desktop: trái nhập liệu + bảng chi tiết, phải thẻ tóm tắt kết quả sticky */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6 min-w-0">
          <Card
            id="muc-thong-so"
            className="scroll-mt-24"
            title={
              isInternalStaff
                ? 'Chọn nhóm thuế và nhập số liệu'
                : `${CATEGORY_TITLES[selectedCategory]} — ${formatAudienceLabel(activeAudience)}`
            }
          >
            <div className="space-y-6">
              {isInternalStaff && (
                <Tabs<CalcCategory>
                  activeId={selectedCategory}
                  ariaLabel="Chọn một trong bốn nhóm thuế"
                  onChange={(nextCat) => {
                    setSelectedCategory(nextCat);
                    setCalcResult(null);
                    setErrorMsg(null);
                    setIsOtherFieldsOpen(false);
                  }}
                  items={[
                    { id: 'SME_VAT_CIT', label: '1. Doanh nghiệp nhỏ' },
                    { id: 'HKD_TT40', label: '2. Hộ kinh doanh' },
                    { id: 'LATE_PAYMENT_PIT', label: '3. Thuế TNCN' },
                    { id: 'FCT_SCT', label: '4. Nhà thầu & TTĐB' },
                  ]}
                />
              )}

              <form onSubmit={handleCalculate} className="space-y-6">
                {/* 1. DOANH NGHIỆP VỪA VÀ NHỎ */}
                {selectedCategory === 'SME_VAT_CIT' && (
                  <div id="nhom-thue-doanh-nghiep" className="space-y-5 scroll-mt-24">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <MoneyInput
                        label="Doanh thu chưa thuế GTGT"
                        value={smeRev}
                        onChange={(raw) => {
                          setSmeRev(raw);
                          clearOldResult();
                        }}
                        hint="Tổng doanh thu bán hàng hóa, dịch vụ trong kỳ chưa gồm thuế GTGT."
                      />
                      <MoneyInput
                        label="Chi phí được trừ"
                        value={smeDeductibleExp}
                        onChange={(raw) => {
                          setSmeDeductibleExp(raw);
                          clearOldResult();
                        }}
                        hint="Chi phí hợp lý có đủ hóa đơn, chứng từ hợp pháp phục vụ kinh doanh."
                      />
                      <MoneyInput
                        label="Thuế GTGT đầu vào"
                        value={smeInputVat}
                        onChange={(raw) => {
                          setSmeInputVat(raw);
                          clearOldResult();
                        }}
                        hint="Thuế GTGT đầu vào được khấu trừ (hóa đơn từ 20 triệu phải chuyển khoản)."
                      />
                      <div className="flex flex-col justify-center">
                        <Checkbox
                          id="vat8check"
                          checked={smeVat8}
                          onChange={(e) => {
                            setSmeVat8(e.target.checked);
                            clearOldResult();
                          }}
                          label="Áp dụng thuế suất GTGT 8% (giảm 2%)"
                          description={`Dành cho hàng hóa, dịch vụ thuộc diện giảm thuế GTGT tại ngày ${transactionDate}.`}
                        />
                      </div>
                    </div>

                    <div
                      id="muc-khoan-khac"
                      className="border border-border rounded-md overflow-hidden bg-surface-muted/40"
                    >
                      <Button
                        variant="ghost"
                        fullWidth
                        onClick={() => setIsOtherFieldsOpen((prev) => !prev)}
                        aria-expanded={isOtherFieldsOpen}
                        className="!justify-between !rounded-none !px-4 !py-3 text-text-primary"
                        iconRight={
                          <ChevronDown
                            className={`w-4 h-4 text-text-secondary transition-transform duration-150 ${
                              isOtherFieldsOpen ? 'rotate-180' : ''
                            }`}
                          />
                        }
                      >
                        Khoản khác (chi phí không được trừ)
                      </Button>
                      {isOtherFieldsOpen && (
                        <div className="p-4 border-t border-border bg-surface">
                          <MoneyInput
                            label="Chi phí không được trừ"
                            value={smeNonDeductibleExp}
                            onChange={(raw) => {
                              setSmeNonDeductibleExp(raw);
                              clearOldResult();
                            }}
                            hint="Khoản chi trả tiền mặt từ 20 triệu đồng hoặc thiếu hóa đơn hợp lệ (bị loại khi tính thuế TNDN)."
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 2. HỘ KINH DOANH */}
                {selectedCategory === 'HKD_TT40' && (
                  <div id="nhom-thue-ho-kinh-doanh" className="grid grid-cols-1 md:grid-cols-2 gap-5 scroll-mt-24">
                    <MoneyInput
                      label="Doanh thu năm"
                      value={hkdRev}
                      onChange={(raw) => {
                        setHkdRev(raw);
                        clearOldResult();
                      }}
                      hint="Tổng doanh thu bán hàng hóa, dịch vụ trong năm dương lịch của hộ kinh doanh."
                    />
                    <Select
                      label="Ngành nghề kinh doanh"
                      value={hkdSector}
                      onChange={(e) => {
                        setHkdSector(e.target.value as any);
                        clearOldResult();
                      }}
                      hint="Tỷ lệ thuế GTGT và TNCN được xác định theo nhóm ngành nghề."
                      options={[
                        {
                          value: 'DISTRIBUTION_GOODS',
                          label: 'Phân phối, cung cấp hàng hóa (1,5%)',
                        },
                        {
                          value: 'SERVICES_NO_MATERIAL',
                          label: 'Dịch vụ, xây dựng không bao thầu nguyên vật liệu (7%)',
                        },
                        {
                          value: 'PRODUCTION_TRANSPORT',
                          label: 'Sản xuất, vận tải, dịch vụ gắn với hàng hóa (4,5%)',
                        },
                        {
                          value: 'OTHER_ACTIVITIES',
                          label: 'Hoạt động kinh doanh khác (3%)',
                        },
                      ]}
                    />
                  </div>
                )}

                {/* 3. CÁ NHÂN */}
                {selectedCategory === 'LATE_PAYMENT_PIT' && (
                  <div id="nhom-thue-tncn" className="space-y-5 scroll-mt-24">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                      <MoneyInput
                        label="Lương tháng"
                        value={pitSalary}
                        onChange={(raw) => {
                          setPitSalary(raw);
                          clearOldResult();
                        }}
                        hint="Tổng thu nhập tiền lương, tiền công trong tháng trước khi trừ bảo hiểm."
                      />
                      <MoneyInput
                        label="Bảo hiểm bắt buộc"
                        value={pitInsurance}
                        onChange={(raw) => {
                          setPitInsurance(raw);
                          clearOldResult();
                        }}
                        hint="Khoản bảo hiểm xã hội, y tế, thất nghiệp trừ vào lương tháng."
                      />
                      <Input
                        label="Số người phụ thuộc"
                        type="text"
                        inputMode="numeric"
                        monoCode
                        value={pitDependents}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/[^\d]/g, '');
                          setPitDependents(digits);
                          clearOldResult();
                        }}
                        placeholder="0"
                        hint="Số người phụ thuộc đã đăng ký giảm trừ gia cảnh hợp lệ."
                      />
                    </div>

                    <div
                      id="muc-khoan-khac"
                      className="border border-border rounded-md overflow-hidden bg-surface-muted/40"
                    >
                      <Button
                        variant="ghost"
                        fullWidth
                        onClick={() => setIsOtherFieldsOpen((prev) => !prev)}
                        aria-expanded={isOtherFieldsOpen}
                        className="!justify-between !rounded-none !px-4 !py-3 text-text-primary"
                        iconRight={
                          <ChevronDown
                            className={`w-4 h-4 text-text-secondary transition-transform duration-150 ${
                              isOtherFieldsOpen ? 'rotate-180' : ''
                            }`}
                          />
                        }
                      >
                        Khoản khác (thu nhập vãng lai, bất động sản, chậm nộp)
                      </Button>
                      {isOtherFieldsOpen && (
                        <div className="p-4 border-t border-border bg-surface grid grid-cols-1 md:grid-cols-2 gap-5">
                          <MoneyInput
                            label="Thu nhập vãng lai"
                            value={pitFreelance}
                            onChange={(raw) => {
                              setPitFreelance(raw);
                              clearOldResult();
                            }}
                            hint="Hợp đồng dịch vụ dưới 3 tháng (khấu trừ 10% nếu từ 2 triệu đồng/lần)."
                          />
                          <MoneyInput
                            label="Chuyển nhượng bất động sản"
                            value={pitRealEstate}
                            onChange={(raw) => {
                              setPitRealEstate(raw);
                              clearOldResult();
                            }}
                            hint="Giá trị chuyển nhượng nhà, đất ghi trên hợp đồng (thuế suất 2%)."
                          />
                          <MoneyInput
                            label="Tiền thuế chậm nộp"
                            value={overdueTax}
                            onChange={(raw) => {
                              setOverdueTax(raw);
                              clearOldResult();
                            }}
                            hint="Số tiền thuế quá hạn chưa nộp (nếu có)."
                          />
                          <Input
                            label="Số ngày chậm nộp"
                            type="text"
                            inputMode="numeric"
                            monoCode
                            value={overdueDays}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/[^\d]/g, '');
                              setOverdueDays(digits);
                              clearOldResult();
                            }}
                            placeholder="0"
                            hint="Số ngày quá hạn tính từ sau hạn nộp thuế (0,03%/ngày)."
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 4. THUẾ NHÀ THẦU & TIÊU THỤ ĐẶC BIỆT */}
                {selectedCategory === 'FCT_SCT' && (
                  <div id="nhom-thue-nha-thau-ttdb" className="space-y-5 scroll-mt-24">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                      <MoneyInput
                        label="Giá trị hợp đồng nhà thầu"
                        value={fctVal}
                        onChange={(raw) => {
                          setFctVal(raw);
                          clearOldResult();
                        }}
                        hint="Số tiền thanh toán cho tổ chức, cá nhân nước ngoài."
                      />
                      <Select
                        label="Loại giá hợp đồng"
                        value={fctType}
                        onChange={(e) => {
                          setFctType(e.target.value as any);
                          clearOldResult();
                        }}
                        hint="Xác định bên Việt Nam nộp thay hay khấu trừ tại nguồn."
                        options={[
                          { value: 'NET', label: 'Giá chưa gồm thuế (Bên Việt Nam nộp thay)' },
                          { value: 'GROSS', label: 'Giá đã gồm thuế (Nhà thầu chịu thuế)' },
                        ]}
                      />
                      <Select
                        label="Lĩnh vực nhà thầu"
                        value={fctActivity}
                        onChange={(e) => {
                          setFctActivity(e.target.value as any);
                          clearOldResult();
                        }}
                        hint="Tỷ lệ thuế GTGT và TNDN áp dụng theo ngành dịch vụ."
                        options={[
                          {
                            value: 'SERVICES_SOFTWARE',
                            label: 'Dịch vụ quản lý, quảng cáo trực tuyến (5% GTGT, 5% TNDN)',
                          },
                          {
                            value: 'ROYALTIES_INTEREST',
                            label: 'Bản quyền phần mềm, chuyển giao công nghệ (0% GTGT, 10% TNDN)',
                          },
                          {
                            value: 'MACHINERY_WITH_SERVICES',
                            label: 'Máy móc thiết bị kèm lắp đặt (3% GTGT, 2% TNDN)',
                          },
                          {
                            value: 'GOODS_SUPPLY',
                            label: 'Cung cấp hàng hóa tại Việt Nam (0% GTGT, 1% TNDN)',
                          },
                        ]}
                      />
                    </div>

                    <div
                      id="muc-khoan-khac"
                      className="border border-border rounded-md overflow-hidden bg-surface-muted/40"
                    >
                      <Button
                        variant="ghost"
                        fullWidth
                        onClick={() => setIsOtherFieldsOpen((prev) => !prev)}
                        aria-expanded={isOtherFieldsOpen}
                        className="!justify-between !rounded-none !px-4 !py-3 text-text-primary"
                        iconRight={
                          <ChevronDown
                            className={`w-4 h-4 text-text-secondary transition-transform duration-150 ${
                              isOtherFieldsOpen ? 'rotate-180' : ''
                            }`}
                          />
                        }
                      >
                        Khoản khác (thuế tiêu thụ đặc biệt)
                      </Button>
                      {isOtherFieldsOpen && (
                        <div className="p-4 border-t border-border bg-surface grid grid-cols-1 md:grid-cols-2 gap-5">
                          <MoneyInput
                            label="Giá bán hàng chịu thuế TTĐB"
                            value={sctPrice}
                            onChange={(raw) => {
                              setSctPrice(raw);
                              clearOldResult();
                            }}
                            hint="Giá bán chưa gồm thuế GTGT của hàng hóa, dịch vụ chịu thuế tiêu thụ đặc biệt."
                          />
                          <Input
                            label="Thuế suất TTĐB (%)"
                            type="text"
                            inputMode="numeric"
                            monoCode
                            value={sctRate}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/[^\d]/g, '');
                              setSctRate(digits);
                              clearOldResult();
                            }}
                            placeholder="35"
                            hint="Tỷ lệ phần trăm thuế tiêu thụ đặc biệt theo biểu thuế."
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="pt-4 border-t border-border flex justify-end no-print">
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={loading}
                    icon={<Calculator className="w-4 h-4" />}
                  >
                    {loading ? 'Đang tính thuế...' : 'Tính thuế'}
                  </Button>
                </div>
              </form>

              {errorMsg && (
                <Alert
                  variant="danger"
                  action={
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={loading}
                      onClick={() => {
                        const fakeEvent = { preventDefault: () => {} } as React.FormEvent;
                        handleCalculate(fakeEvent);
                      }}
                      icon={<RotateCcw className="w-4 h-4" />}
                    >
                      Thử lại
                    </Button>
                  }
                >
                  {errorMsg}
                </Alert>
              )}
            </div>
          </Card>

          {/* Kết quả chi tiết */}
          {calcResult && (
            <Card id="muc-ket-qua">
              <div className="space-y-5">
                <div className="p-5 rounded-lg bg-primary-soft border border-primary-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-text-secondary">
                      Tổng tiền thuế phải nộp ({formatAudienceLabel(calcResult.audienceVerified)})
                    </div>
                    <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-primary-text">
                      {calcResult.totalTaxPayableVnd.toLocaleString('vi-VN')} đồng
                    </div>
                    {calcResult.totalTaxPayableVnd > 0 && (
                      <div className="text-sm font-medium text-primary-text">
                        Đọc nhanh: {formatQuickVietnameseMoney(calcResult.totalTaxPayableVnd)}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
                    <Button
                      variant="accent"
                      onClick={handleSaveCalculation}
                      icon={<Bookmark className="w-4 h-4" />}
                    >
                      Lưu phép tính
                    </Button>
                    <Button
                      variant="outline"
                      onClick={handlePrintExport}
                      icon={<Printer className="w-4 h-4" />}
                    >
                      In / Lưu PDF
                    </Button>
                  </div>
                </div>

                {calcResult.warnings && calcResult.warnings.length > 0 && (
                  <Alert variant="warning" title="Lưu ý khi áp dụng kết quả">
                    <ul className="list-disc pl-5 space-y-1">
                      {calcResult.warnings.map((w: string, i: number) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </Alert>
                )}

                <div className="border border-border rounded-md overflow-hidden bg-surface-muted/40">
                  <Button
                    variant="ghost"
                    fullWidth
                    onClick={() => setIsBreakdownOpen((prev) => !prev)}
                    aria-expanded={isBreakdownOpen}
                    className="!justify-between !rounded-none !px-4 !py-3.5 text-base text-text-primary"
                    iconRight={
                      <ChevronDown
                        className={`w-4 h-4 text-text-secondary transition-transform duration-150 ${
                          isBreakdownOpen ? 'rotate-180' : ''
                        }`}
                      />
                    }
                  >
                    Bảng cách tính chi tiết ({calcResult.breakdownSteps?.length || 0} bước)
                  </Button>

                  {isBreakdownOpen && (
                    <div className="p-4 border-t border-border bg-surface space-y-5">
                      {/* Máy tính (>=768px): Dạng bảng với hàng tiêu đề cố định */}
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-border text-sm font-semibold text-text-secondary bg-surface-muted">
                              <th className="py-[var(--density-table-py)] px-3">Bước</th>
                              <th className="py-[var(--density-table-py)] px-3">Chỉ tiêu</th>
                              <th className="py-[var(--density-table-py)] px-3">Công thức</th>
                              <th className="py-[var(--density-table-py)] px-3 text-right">
                                Kết quả (VNĐ)
                              </th>
                              <th className="py-[var(--density-table-py)] px-3">Ghi chú</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border text-sm">
                            {calcResult.breakdownSteps.map((s: any) => (
                              <tr key={s.stepNumber} className="hover:bg-surface-hover">
                                <td className="py-[var(--density-table-py)] px-3 tabular-nums text-text-secondary whitespace-nowrap">
                                  Bước {s.stepNumber}
                                </td>
                                <td className="py-[var(--density-table-py)] px-3 font-semibold text-text-primary">
                                  {s.label}
                                </td>
                                <td className="py-[var(--density-table-py)] px-3 font-mono tabular-nums text-text-secondary">
                                  {s.formula}
                                </td>
                                <td className="py-[var(--density-table-py)] px-3 font-mono font-semibold text-right text-text-primary tabular-nums whitespace-nowrap">
                                  {s.amountVnd.toLocaleString('vi-VN')}
                                </td>
                                <td className="py-[var(--density-table-py)] px-3 text-text-secondary">
                                  {s.note || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Điện thoại (<768px): Chuyển bảng thành danh sách thẻ */}
                      <div className="md:hidden space-y-3">
                        {calcResult.breakdownSteps.map((s: any) => (
                          <div
                            key={s.stepNumber}
                            className="p-3.5 rounded-md border border-border bg-surface-muted/50 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-text-secondary">
                                Bước {s.stepNumber}
                              </span>
                              <span className="text-base font-mono font-bold text-primary-text tabular-nums">
                                {s.amountVnd.toLocaleString('vi-VN')} đồng
                              </span>
                            </div>
                            <div className="text-base font-bold text-text-primary">{s.label}</div>
                            <div className="text-sm font-mono text-text-secondary tabular-nums">
                              Công thức: {s.formula}
                            </div>
                            {s.note && <div className="text-sm text-text-secondary">{s.note}</div>}
                          </div>
                        ))}
                      </div>

                      <div className="pt-4 border-t border-border space-y-2">
                        <div className="text-sm font-semibold text-text-primary">
                          Căn cứ pháp lý áp dụng (ngày giao dịch {calcResult.transactionDate}):
                        </div>
                        <ul className="space-y-1.5 text-sm text-text-secondary">
                          {calcResult.legalBasis.map((b: string, idx: number) => (
                            <li key={idx} className="flex items-start gap-2">
                              <FileCheck2
                                className="w-4 h-4 text-primary shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                              <span>{b}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </Card>
          )}

          {/* Danh sách phép tính đã lưu (lưu cục bộ trên trình duyệt theo tài khoản) */}
          <Card
            id="muc-da-luu"
            title={`Phép tính đã lưu (${visibleSaved.length})`}
            subtitle="Lưu trên thiết bị này theo tài khoản của bạn để mở lại và đối chiếu nhanh"
            className="no-print"
          >
            {visibleSaved.length === 0 ? (
              <EmptyState
                icon={<History className="w-6 h-6" />}
                title="Chưa có phép tính nào được lưu"
                description='Sau khi bấm "Tính thuế", bạn có thể bấm "Lưu phép tính" để lưu lại toàn bộ số liệu đầu vào và kết quả tại đây.'
              />
            ) : (
              <div className="divide-y divide-border">
                {visibleSaved.map((item) => (
                  <div
                    key={item.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="text-base font-bold text-text-primary truncate">
                        {item.label}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-sm text-text-secondary">
                        <span>Lưu lúc {item.savedAt}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono font-semibold text-primary-text tabular-nums">
                          {item.totalTaxPayableVnd.toLocaleString('vi-VN')} đồng
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleRestoreCalculation(item)}
                      >
                        Mở lại
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Xóa phép tính ${item.label}`}
                        onClick={() => handleDeleteSavedCalculation(item.id)}
                        icon={<Trash2 className="w-4 h-4 text-danger" />}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Cột phải trên desktop: Thẻ tóm tắt kết quả dạng sticky (D3) */}
        <aside
          aria-label="Tóm tắt kết quả tính thuế"
          className="hidden lg:block lg:col-span-4 lg:sticky lg:top-20 self-start space-y-4 no-print"
        >
          <Card elevated>
            {calcResult ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-text-secondary">
                    Tóm tắt kết quả
                  </span>
                  <Badge tone="accent">Đã tính xong</Badge>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-text-secondary">Tổng tiền thuế phải nộp</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-primary-text">
                    {calcResult.totalTaxPayableVnd.toLocaleString('vi-VN')} đồng
                  </div>
                  {calcResult.totalTaxPayableVnd > 0 && (
                    <div className="text-sm font-medium text-primary-text">
                      {formatQuickVietnameseMoney(calcResult.totalTaxPayableVnd)}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-border space-y-2 text-sm text-text-secondary">
                  <div>
                    Đối tượng:{' '}
                    <strong className="text-text-primary">
                      {formatAudienceLabel(calcResult.audienceVerified)}
                    </strong>
                  </div>
                  <div className="tabular-nums">
                    Ngày giao dịch:{' '}
                    <strong className="text-text-primary">{calcResult.transactionDate}</strong>
                  </div>
                  <div className="tabular-nums">
                    Số bước tính:{' '}
                    <strong className="text-text-primary">
                      {calcResult.breakdownSteps?.length || 0} bước
                    </strong>
                  </div>
                </div>

                <div className="space-y-2 pt-2">
                  <Button
                    variant="outline"
                    fullWidth
                    onClick={() => scrollToSection('muc-ket-qua')}
                    icon={<ArrowDown className="w-4 h-4" />}
                  >
                    Xem bảng chi tiết
                  </Button>
                  <Button
                    variant="accent"
                    fullWidth
                    onClick={handleSaveCalculation}
                    icon={<Bookmark className="w-4 h-4" />}
                  >
                    Lưu phép tính
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-base font-bold text-text-primary">Tóm tắt kết quả</div>
                <p className="text-sm text-text-secondary leading-relaxed">
                  Nhập số liệu ở cột bên trái hoặc bấm &ldquo;Dùng ví dụ&rdquo;, sau đó bấm
                  &ldquo;Tính thuế&rdquo; để xem tổng số tiền phải nộp ngay tại đây.
                </p>
                <div className="pt-2 border-t border-border text-sm text-text-secondary">
                  Đang chọn:{' '}
                  <strong className="text-text-primary">{CATEGORY_TITLES[selectedCategory]}</strong>
                </div>
              </div>
            )}
          </Card>
        </aside>
      </div>

      {/* Vị trí quảng cáo TAX_RESULT_BOTTOM: đặt hoàn toàn bên dưới khung kết quả tính thuế và ẩn khi in */}
      {calcResult && (
        <AdBannerSlot
          slot="TAX_RESULT_BOTTOM"
          screen="CALC_TAX"
          authToken={token}
          userRole={user.role}
          planCode={planCode}
          onNavigateInternal={onNavigateInternal}
        />
      )}

      {/* Thanh đáy sticky trên di động (<1024px) khi đã có kết quả (D3) */}
      {calcResult && (
        <div className="lg:hidden fixed bottom-[64px] md:bottom-0 inset-x-0 z-30 bg-surface border-t border-border shadow-level-2 px-4 py-2.5 no-print">
          <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs text-text-secondary">Tổng thuế phải nộp</div>
              <div className="text-base font-bold font-mono tabular-nums text-primary-text truncate">
                {calcResult.totalTaxPayableVnd.toLocaleString('vi-VN')} đồng
              </div>
            </div>
            <Button
              variant="accent"
              size="sm"
              onClick={() => scrollToSection('muc-ket-qua')}
              icon={<ArrowDown className="w-4 h-4" />}
            >
              Xem chi tiết
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default TaxCalculatorView;
