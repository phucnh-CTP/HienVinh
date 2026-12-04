// src/services/piiMasker.ts
/**
 * PII Masking Service (Regex + Vietnamese Entity Recognition)
 * Ưu tiên nhãn đứng trước (SĐT, điện thoại, MST, mã số thuế) khi phân loại dãy 10 số.
 * Hỗ trợ mã số thuế bắt đầu bằng 03 (ví dụ MST tại TP.HCM) mà không bị nhận nhầm thành số điện thoại.
 */

export interface PiiMaskResult {
  maskedText: string;
  entitiesDetected: Array<{
    type: 'MST' | 'PHONE' | 'EMAIL' | 'BANK_ACCOUNT' | 'COMPANY_NAME';
    original: string;
    token: string;
  }>;
  maskedCount: number;
}

export function maskVietnamesePii(inputText: string): PiiMaskResult {
  if (!inputText) {
    return { maskedText: '', entitiesDetected: [], maskedCount: 0 };
  }

  let maskedText = inputText;
  const entitiesDetected: PiiMaskResult['entitiesDetected'] = [];
  let counter = 1;

  // 1. Mask Email addresses
  const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
  maskedText = maskedText.replace(emailRegex, (match) => {
    const token = `[EMAIL_DA_CHE_${counter++}]`;
    entitiesDetected.push({ type: 'EMAIL', original: match, token });
    return token;
  });

  // 2. Mask Bank Account Numbers (STK / Số tài khoản / Tài khoản ngân hàng đứng trước 8-16 chữ số)
  const bankRegex = /(?:STK|Số\s+tài\s+khoản|Tài\s+khoản\s+ngân\s+hàng)[\s:.-]*(\d{8,16})\b/gi;
  maskedText = maskedText.replace(bankRegex, (fullMatch, accDigits) => {
    const token = `[STK_DA_CHE_${counter++}]`;
    entitiesDetected.push({ type: 'BANK_ACCOUNT', original: accDigits, token });
    return fullMatch.replace(accDigits, token);
  });

  // 3. Ưu tiên nhãn Số điện thoại đứng trước (SĐT, số điện thoại, điện thoại, ĐT, hotline)
  const labeledPhoneRegex =
    /(?:SĐT|Số\s+điện\s+thoại|Điện\s+thoại|ĐT|Hotline)(?:\s+liên\s+hệ)?[\s:.-]*((?:\+84|0)\d{9})\b/gi;
  maskedText = maskedText.replace(labeledPhoneRegex, (fullMatch, phoneDigits) => {
    const token = `[SDT_DA_CHE_${counter++}]`;
    entitiesDetected.push({ type: 'PHONE', original: phoneDigits, token });
    return fullMatch.replace(phoneDigits, token);
  });

  // 4. Ưu tiên nhãn Mã số thuế đứng trước (MST, mã số thuế - kể cả bắt đầu bằng 03, 05, 07, 08, 09)
  const labeledMstRegex =
    /(?:MST|Mã\s+số\s+thuế)(?:\s+(?:cá\s+nhân|doanh\s+nghiệp|hộ\s+kinh\s+doanh|đơn\s+vị))?[\s:.-]*(\d{10}(?:-\d{3})?)\b/gi;
  maskedText = maskedText.replace(labeledMstRegex, (fullMatch, mstDigits) => {
    const token = `[MST_DA_CHE_${counter++}]`;
    entitiesDetected.push({ type: 'MST', original: mstDigits, token });
    return fullMatch.replace(mstDigits, token);
  });

  // 5. Mã số thuế chi nhánh / hộ kinh doanh 13 số có gạch ngang (10 số - 3 số) không có nhãn
  const branchMstRegex = /\b(\d{10}-\d{3})\b/g;
  maskedText = maskedText.replace(branchMstRegex, (match) => {
    const token = `[MST_DA_CHE_${counter++}]`;
    entitiesDetected.push({ type: 'MST', original: match, token });
    return token;
  });

  // 6. Số điện thoại Việt Nam không có nhãn đứng trước (+84 hoặc 03, 05, 07, 08, 09)
  const unlabeledPhoneRegex = /\b(?:\+84|0)(?:3|5|7|8|9)\d{8}\b/g;
  maskedText = maskedText.replace(unlabeledPhoneRegex, (match) => {
    const token = `[SDT_DA_CHE_${counter++}]`;
    entitiesDetected.push({ type: 'PHONE', original: match, token });
    return token;
  });

  // 7. Mã số thuế 10 chữ số còn lại không có nhãn đứng trước (ví dụ 010..., 020..., 040..., 845...)
  const unlabeledMstRegex = /\b(\d{10})\b/g;
  maskedText = maskedText.replace(unlabeledMstRegex, (match) => {
    const token = `[MST_DA_CHE_${counter++}]`;
    entitiesDetected.push({ type: 'MST', original: match, token });
    return token;
  });

  // 8. Tên đơn vị (Công ty TNHH ..., Công ty Cổ phần ..., Hộ kinh doanh ...)
  const companyRegex =
    /(?:Công ty\s+(?:TNHH|Cổ phần|CP|Tập đoàn)|Hộ kinh doanh)\s+[A-ZÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ][A-Za-zÀ-ỹ0-9\s]{2,35}/g;
  maskedText = maskedText.replace(companyRegex, (match) => {
    const trimmed = match.trim();
    const token = `[DON_VI_DA_CHE_${counter++}]`;
    entitiesDetected.push({ type: 'COMPANY_NAME', original: trimmed, token });
    return token;
  });

  return {
    maskedText,
    entitiesDetected,
    maskedCount: entitiesDetected.length,
  };
}

export interface PiiMaskerUnitTestCaseResult {
  testId: string;
  name: string;
  input: string;
  passed: boolean;
  detectedTypes: Array<{ type: string; original: string }>;
}

/**
 * Bộ kiểm thử đơn vị cho 2 loại dữ liệu 10 số: Mã số thuế (MST, bao gồm đầu 03) và Số điện thoại (PHONE)
 */
export function runPiiMaskerUnitTests(): {
  totalTests: number;
  passedCount: number;
  allPassed: boolean;
  results: PiiMaskerUnitTestCaseResult[];
} {
  const cases = [
    {
      testId: 'PII-UT-01',
      name: 'Phân loại chính xác Mã số thuế bắt đầu bằng 03 khi có nhãn MST hoặc mã số thuế',
      input: 'Doanh nghiệp tại TP.HCM có MST 0312345678 và mã số thuế: 0309876543 cần hỏi về hóa đơn.',
      check: (res: PiiMaskResult) => {
        const msts = res.entitiesDetected.filter((e) => e.type === 'MST').map((e) => e.original);
        const phones = res.entitiesDetected.filter((e) => e.type === 'PHONE');
        return (
          msts.includes('0312345678') &&
          msts.includes('0309876543') &&
          phones.length === 0
        );
      },
    },
    {
      testId: 'PII-UT-02',
      name: 'Phân loại chính xác Số điện thoại (SĐT, điện thoại) và Mã số thuế trong cùng một câu',
      input: 'Liên hệ SĐT 0904123888 hoặc điện thoại: 0389123456 để tra cứu MST: 0315556667 và MST 0108923456.',
      check: (res: PiiMaskResult) => {
        const phones = res.entitiesDetected.filter((e) => e.type === 'PHONE').map((e) => e.original);
        const msts = res.entitiesDetected.filter((e) => e.type === 'MST').map((e) => e.original);
        return (
          phones.includes('0904123888') &&
          phones.includes('0389123456') &&
          msts.includes('0315556667') &&
          msts.includes('0108923456')
        );
      },
    },
  ];

  const results: PiiMaskerUnitTestCaseResult[] = cases.map((c) => {
    const out = maskVietnamesePii(c.input);
    return {
      testId: c.testId,
      name: c.name,
      input: c.input,
      passed: c.check(out),
      detectedTypes: out.entitiesDetected.map((e) => ({ type: e.type, original: e.original })),
    };
  });

  return {
    totalTests: results.length,
    passedCount: results.filter((r) => r.passed).length,
    allPassed: results.every((r) => r.passed),
    results,
  };
}
