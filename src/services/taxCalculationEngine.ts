// src/services/taxCalculationEngine.ts
/**
 * DETERMINISTIC TAX CALCULATION ENGINE
 * NGUYÊN TẮC TUYỆT ĐỐI: LLM KHÔNG ĐƯỢC TỰ THỰC HIỆN PHÉP TÍNH TIỀN THUẾ.
 * Hỗ trợ 3 nhóm đối tượng:
 * - SME: Doanh nghiệp vừa và nhỏ
 * - HKD: Hộ kinh doanh
 * - INDIVIDUAL: Cá nhân (Thuế thu nhập cá nhân - TNCN)
 */

export type TaxCalculationCategory =
  | 'SME_VAT_CIT'
  | 'HKD_TT40'
  | 'LATE_PAYMENT_PIT'
  | 'FCT_SCT';

export interface TaxCalculationInput {
  category: TaxCalculationCategory;
  audience: 'SME' | 'HKD' | 'INDIVIDUAL';
  transactionDate: string; // YYYY-MM-DD

  // 1. SME_VAT_CIT parameters (Doanh nghiệp vừa và nhỏ)
  smeRevenueExclVat?: number;
  smeInputVatDeductible?: number;
  smeEligibleFor8PercentVat?: boolean;
  smeDeductibleExpenses?: number;
  smeNonDeductibleExpenses?: number;
  smePreferentialCitRate?: number;

  // 2. HKD_TT40 parameters (Hộ kinh doanh - Thông tư 40/2021/TT-BTC)
  hkdAnnualRevenue?: number;
  hkdBusinessSector?:
    | 'DISTRIBUTION_GOODS'
    | 'SERVICES_NO_MATERIAL'
    | 'PRODUCTION_TRANSPORT'
    | 'OTHER_ACTIVITIES';

  // 3. LATE_PAYMENT_PIT parameters (Cá nhân - Thuế TNCN lũy tiến, Vãng lai 10%, Chuyển nhượng BĐS 2% & Tiền chậm nộp)
  overdueTaxAmount?: number;
  overdueDays?: number;
  pitGrossMonthlyIncome?: number; // Thu nhập chịu thuế TNCN từ tiền lương, tiền công/tháng (VND)
  pitMandatoryInsurance?: number; // Bảo hiểm bắt buộc/tháng (VND)
  pitDependentsCount?: number; // Số người phụ thuộc
  pitFreelanceIncome?: number; // Thu nhập vãng lai / hợp đồng dịch vụ không ký HĐLĐ ≥ 3 tháng (Khấu trừ 10% nếu ≥ 2 triệu)
  pitRealEstateTransferValue?: number; // Giá trị chuyển nhượng bất động sản (Thuế TNCN 2%)

  // 4. FCT_SCT parameters (Thuế Nhà thầu FCT & Thuế Tiêu thụ đặc biệt)
  fctContractValue?: number;
  fctContractType?: 'NET' | 'GROSS';
  fctActivityType?:
    | 'SERVICES_SOFTWARE'
    | 'MACHINERY_WITH_SERVICES'
    | 'ROYALTIES_INTEREST'
    | 'GOODS_SUPPLY';
  sctSellingPriceExclVat?: number;
  sctTaxRatePercent?: number;
}

export interface TaxStepBreakdown {
  stepNumber: number;
  label: string;
  formula: string;
  amountVnd: number;
  note?: string;
}

export interface TaxCalculationOutput {
  category: TaxCalculationCategory;
  audienceVerified: 'SME' | 'HKD' | 'INDIVIDUAL';
  transactionDate: string;
  ruleCodeUsed: string;
  ruleVersionUsed: string;
  legalBasis: string[];
  totalTaxPayableVnd: number;
  breakdownSteps: TaxStepBreakdown[];
  warnings: string[];
  deterministicChecksum: string;
}

function roundVnd(val: number): number {
  return Math.round(Number(val) || 0);
}

export function isVat8PercentPeriodActive(transactionDate: string): {
  active: boolean;
  decreeRef: string;
} {
  if (transactionDate >= '2022-02-01' && transactionDate <= '2026-12-31') {
    if (transactionDate >= '2025-01-01') {
      return {
        active: true,
        decreeRef:
          'Nghị quyết Quốc hội & Nghị định Chính phủ về giảm 2% thuế suất thuế GTGT (áp dụng mức 8%) giai đoạn 2025-2026',
      };
    }
    if (transactionDate >= '2024-07-01') {
      return {
        active: true,
        decreeRef: 'Nghị định 72/2024/NĐ-CP ngày 30/06/2024 quy định chính sách giảm thuế GTGT xuống 8%',
      };
    }
    return {
      active: true,
      decreeRef: 'Nghị định 15/2022/NĐ-CP / Nghị định 44/2023/NĐ-CP / Nghị định 94/2023/NĐ-CP về giảm thuế GTGT xuống 8%',
    };
  }
  return {
    active: false,
    decreeRef: 'Luật Thuế GTGT số 13/2008/QH12 (áp dụng thuế suất tiêu chuẩn 10%)',
  };
}

export function getTodayHoChiMinhDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function executeDeterministicTaxCalculation(input: TaxCalculationInput): TaxCalculationOutput {
  const txDate = input.transactionDate || getTodayHoChiMinhDate();
  const steps: TaxStepBreakdown[] = [];
  const warnings: string[] = [];

  // ============================================================================
  // 1. THUẾ GTGT & THUẾ TNDN CHO DOANH NGHIỆP VỪA VÀ NHỎ (SME_VAT_CIT)
  // ============================================================================
  if (input.category === 'SME_VAT_CIT') {
    if (input.audience !== 'SME') {
      warnings.push(
        'Cảnh báo cách ly ngữ cảnh: Công thức Thuế TNDN & GTGT Khấu trừ chỉ áp dụng cho Doanh nghiệp vừa và nhỏ, không áp dụng cho Hộ kinh doanh hoặc Cá nhân.'
      );
    }

    const rev = roundVnd(input.smeRevenueExclVat ?? 0);
    const inputVat = roundVnd(input.smeInputVatDeductible ?? 0);
    const deductibleExp = roundVnd(input.smeDeductibleExpenses ?? 0);
    const nonDeductibleExp = roundVnd(input.smeNonDeductibleExpenses ?? 0);
    const citRate = input.smePreferentialCitRate ?? 20;

    const vatPeriod = isVat8PercentPeriodActive(txDate);
    const apply8Percent = Boolean(input.smeEligibleFor8PercentVat && vatPeriod.active);
    const appliedVatRate = apply8Percent ? 8 : 10;

    if (input.smeEligibleFor8PercentVat && !vatPeriod.active) {
      warnings.push(
        `Tại thời điểm giao dịch ${txDate}, chính sách giảm thuế GTGT 8% không có hiệu lực. Hệ thống tự động áp dụng mức thuế suất chuẩn 10%.`
      );
    }

    const outputVat = roundVnd((rev * appliedVatRate) / 100);
    const vatPayable = Math.max(0, outputVat - inputVat);

    steps.push({
      stepNumber: 1,
      label: `Thuế GTGT đầu ra (${appliedVatRate}%)`,
      formula: `${rev.toLocaleString('vi-VN')} × ${appliedVatRate}%`,
      amountVnd: outputVat,
      note: vatPeriod.decreeRef,
    });

    steps.push({
      stepNumber: 2,
      label: 'Thuế GTGT phải nộp kỳ này (Khấu trừ)',
      formula: `Max(0, ${outputVat.toLocaleString('vi-VN')} - ${inputVat.toLocaleString('vi-VN')})`,
      amountVnd: vatPayable,
      note:
        outputVat < inputVat
          ? `Còn được khấu trừ chuyển kỳ sau: ${(inputVat - outputVat).toLocaleString('vi-VN')} đ`
          : 'Phát sinh thuế GTGT phải nộp',
    });

    const accountingProfit = rev - deductibleExp - nonDeductibleExp;
    const taxableIncomeCit = Math.max(0, rev - deductibleExp);
    const citPayable = roundVnd((taxableIncomeCit * citRate) / 100);

    steps.push({
      stepNumber: 3,
      label: 'Lợi nhuận kế toán trước thuế của Doanh nghiệp vừa và nhỏ',
      formula: `${rev.toLocaleString('vi-VN')} - ${deductibleExp.toLocaleString('vi-VN')} - ${nonDeductibleExp.toLocaleString('vi-VN')}`,
      amountVnd: accountingProfit,
    });

    steps.push({
      stepNumber: 4,
      label: 'Thu nhập tính thuế TNDN (sau khi loại chi phí không hợp lệ)',
      formula: `Max(0, ${rev.toLocaleString('vi-VN')} - ${deductibleExp.toLocaleString('vi-VN')})`,
      amountVnd: taxableIncomeCit,
      note:
        nonDeductibleExp > 0
          ? `Đã loại trừ ${nonDeductibleExp.toLocaleString('vi-VN')} đ chi phí không được trừ theo Điều 6 TT 78/2014/TT-BTC (sửa đổi bởi TT 96/2015/TT-BTC)`
          : 'Toàn bộ chi phí đủ điều kiện được trừ',
    });

    steps.push({
      stepNumber: 5,
      label: `Thuế TNDN phải nộp (Thuế suất ${citRate}%)`,
      formula: `${taxableIncomeCit.toLocaleString('vi-VN')} × ${citRate}%`,
      amountVnd: citPayable,
    });

    const totalTax = vatPayable + citPayable;

    return {
      category: 'SME_VAT_CIT',
      audienceVerified: 'SME',
      transactionDate: txDate,
      ruleCodeUsed: 'RULE_SME_VAT_CIT_2025_V3',
      ruleVersionUsed: 'v3.2-2026',
      legalBasis: [
        'Luật Thuế TNDN số 14/2008/QH12 & Luật sửa đổi số 32/2013/QH13',
        'Thông tư 78/2014/TT-BTC & Thông tư 96/2015/TT-BTC (Điều 4, Điều 6)',
        'Thông tư 219/2013/TT-BTC về Thuế GTGT',
        vatPeriod.decreeRef,
      ],
      totalTaxPayableVnd: totalTax,
      breakdownSteps: steps,
      warnings,
      deterministicChecksum: `SME-${txDate}-${rev}-${vatPayable}-${citPayable}`,
    };
  }

  // ============================================================================
  // 2. THUẾ HỘ KINH DOANH THEO THÔNG TƯ 40/2021/TT-BTC (HKD_TT40)
  // ============================================================================
  if (input.category === 'HKD_TT40') {
    if (input.audience !== 'HKD') {
      warnings.push(
        'Cảnh báo cách ly ngữ cảnh: Quy tắc tính thuế theo tỷ lệ % doanh thu Thông tư 40/2021/TT-BTC chỉ áp dụng cho Hộ kinh doanh.'
      );
    }

    const annualRev = roundVnd(input.hkdAnnualRevenue ?? 0);
    const sector = input.hkdBusinessSector || 'DISTRIBUTION_GOODS';
    const thresholdVnd = 100_000_000;

    const sectorRates: Record<string, { name: string; vatRate: number; pitRate: number }> = {
      DISTRIBUTION_GOODS: {
        name: 'Phân phối, cung cấp hàng hóa (Bán buôn, bán lẻ)',
        vatRate: 1.0,
        pitRate: 0.5,
      },
      SERVICES_NO_MATERIAL: {
        name: 'Dịch vụ, xây dựng không bao thầu nguyên vật liệu',
        vatRate: 5.0,
        pitRate: 2.0,
      },
      PRODUCTION_TRANSPORT: {
        name: 'Sản xuất, vận tải, dịch vụ có gắn với hàng hóa, xây dựng có bao thầu NVL',
        vatRate: 3.0,
        pitRate: 1.5,
      },
      OTHER_ACTIVITIES: {
        name: 'Hoạt động kinh doanh khác',
        vatRate: 2.0,
        pitRate: 1.0,
      },
    };

    const chosen = sectorRates[sector] || sectorRates.DISTRIBUTION_GOODS;

    if (annualRev <= thresholdVnd) {
      steps.push({
        stepNumber: 1,
        label: 'Kiểm tra ngưỡng doanh thu chịu thuế Hộ kinh doanh',
        formula: `${annualRev.toLocaleString('vi-VN')} đ ≤ 100.000.000 đ/năm`,
        amountVnd: 0,
        note: 'Thuộc diện KHÔNG PHẢI NỘP thuế GTGT và thuế TNCN theo Khoản 2 Điều 4 Thông tư 40/2021/TT-BTC',
      });

      return {
        category: 'HKD_TT40',
        audienceVerified: 'HKD',
        transactionDate: txDate,
        ruleCodeUsed: 'RULE_HKD_TT40_EXEMPT_V2',
        ruleVersionUsed: 'v2.1-TT40',
        legalBasis: [
          'Thông tư 40/2021/TT-BTC ngày 01/06/2021 (Khoản 2 Điều 4 & Phụ lục I)',
          'Thông tư 88/2021/TT-BTC về Chế độ kế toán hộ kinh doanh',
        ],
        totalTaxPayableVnd: 0,
        breakdownSteps: steps,
        warnings,
        deterministicChecksum: `HKD-EXEMPT-${txDate}-${annualRev}`,
      };
    }

    const vatAmount = roundVnd((annualRev * chosen.vatRate) / 100);
    const pitAmount = roundVnd((annualRev * chosen.pitRate) / 100);
    const totalHkdTax = vatAmount + pitAmount;

    steps.push({
      stepNumber: 1,
      label: `Doanh thu tính thuế HKD (${chosen.name})`,
      formula: `${annualRev.toLocaleString('vi-VN')} đ > 100.000.000 đ/năm`,
      amountVnd: annualRev,
      note: 'Tính thuế trên toàn bộ doanh thu phát sinh theo Điều 10 Thông tư 40/2021/TT-BTC',
    });

    steps.push({
      stepNumber: 2,
      label: `Thuế GTGT Hộ kinh doanh (Tỷ lệ ${chosen.vatRate}%)`,
      formula: `${annualRev.toLocaleString('vi-VN')} × ${chosen.vatRate}%`,
      amountVnd: vatAmount,
    });

    steps.push({
      stepNumber: 3,
      label: `Thuế TNCN Hộ kinh doanh (Tỷ lệ ${chosen.pitRate}%)`,
      formula: `${annualRev.toLocaleString('vi-VN')} × ${chosen.pitRate}%`,
      amountVnd: pitAmount,
    });

    steps.push({
      stepNumber: 4,
      label: `Tổng thuế GTGT + TNCN phải nộp (${chosen.vatRate + chosen.pitRate}%)`,
      formula: `${vatAmount.toLocaleString('vi-VN')} + ${pitAmount.toLocaleString('vi-VN')}`,
      amountVnd: totalHkdTax,
    });

    return {
      category: 'HKD_TT40',
      audienceVerified: 'HKD',
      transactionDate: txDate,
      ruleCodeUsed: 'RULE_HKD_TT40_APPENDIX1_V2',
      ruleVersionUsed: 'v2.1-TT40',
      legalBasis: [
        'Thông tư 40/2021/TT-BTC ngày 01/06/2021 (Điều 10 & Phụ lục I - Danh mục ngành nghề tính thuế GTGT, TNCN)',
        'Luật Quản lý thuế số 38/2019/QH14 (Điều 44 - Thời hạn nộp hồ sơ khai thuế)',
      ],
      totalTaxPayableVnd: totalHkdTax,
      breakdownSteps: steps,
      warnings,
      deterministicChecksum: `HKD-${txDate}-${sector}-${annualRev}-${totalHkdTax}`,
    };
  }

  // ============================================================================
  // 3. THUẾ THU NHẬP CÁ NHÂN (LŨY TIẾN 7 BẬC, VÃNG LAI 10%, BĐS 2%) & TIỀN CHẬM NỘP
  // ============================================================================
  if (input.category === 'LATE_PAYMENT_PIT') {
    const overdueAmt = roundVnd(input.overdueTaxAmount ?? 0);
    const overdueDays = Math.max(0, Math.floor(input.overdueDays ?? 0));
    const grossSalary = roundVnd(input.pitGrossMonthlyIncome ?? 0);
    const insurance = roundVnd(input.pitMandatoryInsurance ?? 0);
    const dependents = Math.max(0, Math.floor(input.pitDependentsCount ?? 0));
    const freelanceInc = roundVnd(input.pitFreelanceIncome ?? 0);
    const realEstateVal = roundVnd(input.pitRealEstateTransferValue ?? 0);

    // A. Tiền chậm nộp thuế: 0.03% / ngày
    const lateInterestVnd = roundVnd((overdueAmt * 3 * overdueDays) / 10000);

    steps.push({
      stepNumber: 1,
      label: `Tiền chậm nộp thuế (0.03%/ngày × ${overdueDays} ngày)`,
      formula: `${overdueAmt.toLocaleString('vi-VN')} × 0.03% × ${overdueDays} ngày`,
      amountVnd: lateInterestVnd,
      note: 'Khoản 2 Điều 59 Luật Quản lý thuế số 38/2019/QH14 (tính liên tục kể cả ngày nghỉ, ngày lễ)',
    });

    // B. Thuế TNCN từ tiền lương, tiền công theo Biểu lũy tiến từng phần 7 bậc
    const personalDeduction = 11_000_000;
    const dependentDeduction = dependents * 4_400_000;
    const totalDeductions = personalDeduction + dependentDeduction + insurance;
    const assessableIncome = Math.max(0, grossSalary - totalDeductions);

    steps.push({
      stepNumber: 2,
      label: `Tổng các khoản giảm trừ gia cảnh & bảo hiểm của Cá nhân (Bản thân + ${dependents} NPT + BH)`,
      formula: `11.000.000 + (${dependents} × 4.400.000) + ${insurance.toLocaleString('vi-VN')}`,
      amountVnd: totalDeductions,
      note: 'Nghị quyết 954/2020/UBTVQH14 về mức giảm trừ gia cảnh thuế TNCN',
    });

    steps.push({
      stepNumber: 3,
      label: 'Thu nhập tính thuế TNCN hàng tháng từ tiền lương, tiền công',
      formula: `Max(0, ${grossSalary.toLocaleString('vi-VN')} - ${totalDeductions.toLocaleString('vi-VN')})`,
      amountVnd: assessableIncome,
    });

    const brackets = [
      { max: 5_000_000, rate: 5 },
      { max: 10_000_000, rate: 10 },
      { max: 18_000_000, rate: 15 },
      { max: 32_000_000, rate: 20 },
      { max: 52_000_000, rate: 25 },
      { max: 80_000_000, rate: 30 },
      { max: Infinity, rate: 35 },
    ];

    let remaining = assessableIncome;
    let prevLimit = 0;
    let pitPayable = 0;
    const bracketNotes: string[] = [];

    for (let i = 0; i < brackets.length; i++) {
      if (remaining <= 0) break;
      const b = brackets[i];
      const sliceCapacity = b.max === Infinity ? remaining : b.max - prevLimit;
      const taxableSlice = Math.min(remaining, sliceCapacity);
      const taxForBracket = roundVnd((taxableSlice * b.rate) / 100);
      pitPayable += taxForBracket;
      bracketNotes.push(`Bậc ${i + 1} (${b.rate}%): ${taxForBracket.toLocaleString('vi-VN')} đ`);
      remaining -= taxableSlice;
      prevLimit = b.max;
    }

    steps.push({
      stepNumber: 4,
      label: 'Thuế TNCN lũy tiến từng phần (Tiền lương, tiền công)',
      formula: bracketNotes.length > 0 ? bracketNotes.join(' + ') : '0 đ (Chưa đến mức nộp thuế)',
      amountVnd: pitPayable,
      note: 'Điều 7 & Phụ lục 01/PL-TNCN Thông tư 111/2013/TT-BTC',
    });

    // C. Thuế TNCN khấu trừ tại nguồn 10% đối với thu nhập vãng lai ≥ 2.000.000 đ/lần
    let freelanceTaxVnd = 0;
    if (freelanceInc > 0) {
      freelanceTaxVnd = freelanceInc >= 2_000_000 ? roundVnd((freelanceInc * 10) / 100) : 0;
      steps.push({
        stepNumber: 5,
        label: 'Thuế TNCN khấu trừ 10% đối với thu nhập vãng lai / hợp đồng dịch vụ (< 3 tháng)',
        formula:
          freelanceInc >= 2_000_000
            ? `${freelanceInc.toLocaleString('vi-VN')} × 10%`
            : `${freelanceInc.toLocaleString('vi-VN')} < 2.000.000 đ/lần (Không khấu trừ 10%)`,
        amountVnd: freelanceTaxVnd,
        note: 'Điểm i Khoản 1 Điều 25 Thông tư 111/2013/TT-BTC',
      });
    }

    // D. Thuế TNCN chuyển nhượng bất động sản (2% trên giá chuyển nhượng)
    let realEstateTaxVnd = 0;
    if (realEstateVal > 0) {
      realEstateTaxVnd = roundVnd((realEstateVal * 2) / 100);
      steps.push({
        stepNumber: steps.length + 1,
        label: 'Thuế TNCN chuyển nhượng bất động sản (Thuế suất 2%)',
        formula: `${realEstateVal.toLocaleString('vi-VN')} × 2%`,
        amountVnd: realEstateTaxVnd,
        note: 'Điều 12 Thông tư 111/2013/TT-BTC (sửa đổi bởi Điều 17 Thông tư 92/2015/TT-BTC)',
      });
    }

    const totalCombined = lateInterestVnd + pitPayable + freelanceTaxVnd + realEstateTaxVnd;

    return {
      category: 'LATE_PAYMENT_PIT',
      audienceVerified: input.audience === 'INDIVIDUAL' ? 'INDIVIDUAL' : input.audience,
      transactionDate: txDate,
      ruleCodeUsed: 'RULE_LATE_003_PIT_954_V1',
      ruleVersionUsed: 'v1.5-TNCN-LQLT38',
      legalBasis: [
        'Thông tư 111/2013/TT-BTC (Điều 7 - Lũy tiến 7 bậc; Điều 25 - Khấu trừ 10% thu nhập vãng lai ≥ 2 triệu đồng)',
        'Nghị quyết 954/2020/UBTVQH14 ngày 02/06/2020 về mức giảm trừ gia cảnh thuế TNCN (11tr/tháng & 4.4tr/NPT)',
        'Luật Quản lý thuế số 38/2019/QH14 (Khoản 2 Điều 59 - Mức tính tiền chậm nộp 0.03%/ngày)',
      ],
      totalTaxPayableVnd: totalCombined,
      breakdownSteps: steps,
      warnings,
      deterministicChecksum: `LATE-PIT-${txDate}-${lateInterestVnd}-${pitPayable}-${freelanceTaxVnd}-${realEstateTaxVnd}`,
    };
  }

  // ============================================================================
  // 4. THUẾ NHÀ THẦU NƯỚC NGOÀI (FCT) & THUẾ TIÊU THỤ ĐẶC BIỆT (SCT)
  // ============================================================================
  const contractVal = roundVnd(input.fctContractValue ?? 0);
  const contractType = input.fctContractType || 'NET';
  const activity = input.fctActivityType || 'SERVICES_SOFTWARE';
  const sctPriceExclVat = roundVnd(input.sctSellingPriceExclVat ?? 0);
  const sctRate = input.sctTaxRatePercent ?? 35;

  const fctRates: Record<string, { label: string; vatRate: number; citRate: number }> = {
    SERVICES_SOFTWARE: { label: 'Dịch vụ chung, quản lý, quảng cáo trực tuyến', vatRate: 5, citRate: 5 },
    MACHINERY_WITH_SERVICES: { label: 'Cung cấp máy móc thiết bị kèm dịch vụ lắp đặt', vatRate: 3, citRate: 2 },
    ROYALTIES_INTEREST: { label: 'Bản quyền phần mềm, chuyển giao công nghệ, lãi vay', vatRate: 0, citRate: 10 },
    GOODS_SUPPLY: { label: 'Cung cấp hàng hóa tại Việt Nam theo điều kiện Incoterms', vatRate: 0, citRate: 1 },
  };

  const chosenFct = fctRates[activity] || fctRates.SERVICES_SOFTWARE;
  let citTaxableRevenue = 0;
  let fctCitAmount = 0;
  let vatTaxableRevenue = 0;
  let fctVatAmount = 0;

  if (contractVal > 0) {
    if (contractType === 'GROSS') {
      vatTaxableRevenue = contractVal;
      fctVatAmount = roundVnd((vatTaxableRevenue * chosenFct.vatRate) / 100);
      citTaxableRevenue = contractVal - fctVatAmount;
      fctCitAmount = roundVnd((citTaxableRevenue * chosenFct.citRate) / 100);
    } else {
      citTaxableRevenue = roundVnd(contractVal / (1 - chosenFct.citRate / 100));
      fctCitAmount = roundVnd((citTaxableRevenue * chosenFct.citRate) / 100);
      vatTaxableRevenue = roundVnd((contractVal + fctCitAmount) / (1 - chosenFct.vatRate / 100));
      fctVatAmount = roundVnd((vatTaxableRevenue * chosenFct.vatRate) / 100);
    }

    steps.push({
      stepNumber: 1,
      label: `Thuế TNDN Nhà thầu nước ngoài (${chosenFct.citRate}% - Hợp đồng ${contractType})`,
      formula: `Doanh thu tính thuế TNDN ${citTaxableRevenue.toLocaleString('vi-VN')} × ${chosenFct.citRate}%`,
      amountVnd: fctCitAmount,
      note: `${chosenFct.label} - Điều 13 Thông tư 103/2014/TT-BTC`,
    });

    steps.push({
      stepNumber: 2,
      label: `Thuế GTGT Nhà thầu nước ngoài (${chosenFct.vatRate}% - Hợp đồng ${contractType})`,
      formula: `Doanh thu tính thuế GTGT ${vatTaxableRevenue.toLocaleString('vi-VN')} × ${chosenFct.vatRate}%`,
      amountVnd: fctVatAmount,
      note: 'Điều 12 Thông tư 103/2014/TT-BTC',
    });
  }

  let sctAmount = 0;
  if (sctPriceExclVat > 0) {
    const sctTaxableBase = roundVnd(sctPriceExclVat / (1 + sctRate / 100));
    sctAmount = roundVnd((sctTaxableBase * sctRate) / 100);

    steps.push({
      stepNumber: 3,
      label: `Thuế Tiêu thụ đặc biệt (Thuế suất ${sctRate}%)`,
      formula: `[${sctPriceExclVat.toLocaleString('vi-VN')} / (1 + ${sctRate}%)] × ${sctRate}%`,
      amountVnd: sctAmount,
      note: `Giá tính thuế TTĐB = ${sctTaxableBase.toLocaleString('vi-VN')} đ theo Luật Thuế TTĐB`,
    });
  }

  const totalFctSct = fctCitAmount + fctVatAmount + sctAmount;

  return {
    category: 'FCT_SCT',
    audienceVerified: 'SME',
    transactionDate: txDate,
    ruleCodeUsed: 'RULE_FCT_TT103_SCT_V1',
    ruleVersionUsed: 'v1.2-TT103',
    legalBasis: [
      'Thông tư 103/2014/TT-BTC ngày 06/08/2014 hướng dẫn thực hiện nghĩa vụ thuế áp dụng đối với tổ chức, cá nhân nước ngoài kinh doanh tại Việt Nam (Điều 12, Điều 13)',
      'Luật Thuế Tiêu thụ đặc biệt số 27/2008/QH12 & Luật sửa đổi số 70/2014/QH13 (Điều 6, Điều 7)',
    ],
    totalTaxPayableVnd: totalFctSct,
    breakdownSteps: steps,
    warnings,
    deterministicChecksum: `FCT-SCT-${txDate}-${fctCitAmount}-${fctVatAmount}-${sctAmount}`,
  };
}

export function runTaxEngineUnitTests() {
  const testCases = [
    {
      id: 'UT-01',
      name: 'Doanh nghiệp vừa và nhỏ - Tính thuế GTGT 8% (trong kỳ giảm thuế) & TNDN 20% có loại trừ chi phí không hợp lệ',
      input: {
        category: 'SME_VAT_CIT' as const,
        audience: 'SME' as const,
        transactionDate: '2026-06-15',
        smeRevenueExclVat: 500_000_000,
        smeInputVatDeductible: 25_000_000,
        smeEligibleFor8PercentVat: true,
        smeDeductibleExpenses: 350_000_000,
        smeNonDeductibleExpenses: 30_000_000,
        smePreferentialCitRate: 20,
      },
      expectedTotalVnd: 45_000_000,
    },
    {
      id: 'UT-02',
      name: 'Doanh nghiệp vừa và nhỏ - Kiểm tra hồi tố giao dịch năm 2021 (trước kỳ giảm thuế GTGT 8% → bắt buộc áp 10%)',
      input: {
        category: 'SME_VAT_CIT' as const,
        audience: 'SME' as const,
        transactionDate: '2021-10-10',
        smeRevenueExclVat: 200_000_000,
        smeInputVatDeductible: 10_000_000,
        smeEligibleFor8PercentVat: true,
        smeDeductibleExpenses: 150_000_000,
        smeNonDeductibleExpenses: 0,
        smePreferentialCitRate: 20,
      },
      expectedTotalVnd: 20_000_000,
    },
    {
      id: 'UT-03',
      name: 'Hộ kinh doanh - Kiểm thử biên (Boundary Test) Doanh thu đúng bằng 100.000.000 đ/năm (Miễn thuế TT40)',
      input: {
        category: 'HKD_TT40' as const,
        audience: 'HKD' as const,
        transactionDate: '2026-08-01',
        hkdAnnualRevenue: 100_000_000,
        hkdBusinessSector: 'DISTRIBUTION_GOODS' as const,
      },
      expectedTotalVnd: 0,
    },
    {
      id: 'UT-04',
      name: 'Hộ kinh doanh - Doanh thu Dịch vụ 300.000.000 đ/năm (5% GTGT + 2% TNCN = 7%)',
      input: {
        category: 'HKD_TT40' as const,
        audience: 'HKD' as const,
        transactionDate: '2026-08-01',
        hkdAnnualRevenue: 300_000_000,
        hkdBusinessSector: 'SERVICES_NO_MATERIAL' as const,
      },
      expectedTotalVnd: 21_000_000,
    },
    {
      id: 'UT-05',
      name: 'Cá nhân (Thuế TNCN) - Lương 30 triệu (1 người phụ thuộc, BH 2.6tr) + Thu nhập vãng lai 20 triệu (10%)',
      input: {
        category: 'LATE_PAYMENT_PIT' as const,
        audience: 'INDIVIDUAL' as const,
        transactionDate: '2026-09-01',
        overdueTaxAmount: 0,
        overdueDays: 0,
        pitGrossMonthlyIncome: 30_000_000,
        pitMandatoryInsurance: 2_600_000,
        pitDependentsCount: 1,
        pitFreelanceIncome: 20_000_000,
      },
      // TNCN lương: 1.050.000 đ + TNCN vãng lai 10% của 20tr = 2.000.000 đ -> Tổng = 3.050.000 đ
      expectedTotalVnd: 3_050_000,
    },
    {
      id: 'UT-06',
      name: 'Doanh nghiệp vừa và nhỏ - Thuế Nhà thầu (FCT Gross - Dịch vụ 5% GTGT, 5% TNDN trên hợp đồng 100 triệu)',
      input: {
        category: 'FCT_SCT' as const,
        audience: 'SME' as const,
        transactionDate: '2026-10-01',
        fctContractValue: 100_000_000,
        fctContractType: 'GROSS' as const,
        fctActivityType: 'SERVICES_SOFTWARE' as const,
        sctSellingPriceExclVat: 0,
      },
      expectedTotalVnd: 9_750_000,
    },
  ];

  const results = testCases.map((tc) => {
    const out = executeDeterministicTaxCalculation(tc.input);
    const passed = out.totalTaxPayableVnd === tc.expectedTotalVnd;
    return {
      testId: tc.id,
      name: tc.name,
      expectedVnd: tc.expectedTotalVnd,
      actualVnd: out.totalTaxPayableVnd,
      passed,
      ruleVersion: out.ruleVersionUsed,
      checksum: out.deterministicChecksum,
    };
  });

  return {
    totalTests: results.length,
    passedCount: results.filter((r) => r.passed).length,
    allPassed: results.every((r) => r.passed),
    executedAt: new Date().toISOString(),
    results,
  };
}
