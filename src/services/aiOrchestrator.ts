// src/services/aiOrchestrator.ts
import { GoogleGenAI } from '@google/genai';
import { maskVietnamesePii, PiiMaskResult } from './piiMasker.ts';
import {
  executeDeterministicTaxCalculation,
  TaxCalculationInput,
  TaxCalculationOutput,
} from './taxCalculationEngine.ts';
import { TERM_LABELS, formatDocStatusLabel } from '../labels.ts';

export interface StateMachineStepLog {
  stepOrder: number;
  stateName: string;
  status: 'COMPLETED' | 'WARNING' | 'BLOCKED' | 'ACTION_REQUIRED';
  detail: string;
  durationMs: number;
}

export interface TriageOptionQuestion {
  fieldKey: string;
  questionText: string;
  options: string[];
}

export interface OrchestratorRequest {
  question: string;
  audience: 'SME' | 'HKD' | 'INDIVIDUAL';
  transactionDate: string;
  userRole: string;
  userEmail: string;
  triageAnswers?: Record<string, string>;
  optionalTaxParams?: Partial<TaxCalculationInput>;
}

export interface RetrievedCitation {
  sourceVault: 'VAULT_4_HANDBOOK' | 'VAULT_1_LEGAL' | 'VAULT_2_EXPERT' | 'VAULT_3_QA';
  code: string;
  title: string;
  docNumber?: string;
  articleClause?: string;
  effectiveFrom?: string;
  effectiveTo?: string | null;
  status: string;
  excerpt: string;
}

export interface ContextCardPayload {
  cardId: string;
  audience: 'SME' | 'HKD' | 'INDIVIDUAL';
  transactionDate: string;
  maskedQuestion: string;
  triageCollected: Record<string, string>;
  detectedRiskReasons: string[];
  citedLegalCodes: string[];
  recommendedRoutingTier: 'TIER_1_AGENT' | 'TIER_2_EXPERT';
  taxCalculationSummary?: string;
}

export interface OrchestratorResponse {
  stateReached: 'NEEDS_TRIAGE' | 'ANSWERED_WITH_CITATION' | 'GUARDRAIL_ESCALATED';
  audienceLocked: 'SME' | 'HKD' | 'INDIVIDUAL';
  transactionDateVerified: string;
  piiMaskingReport: PiiMaskResult;
  stateMachineLogs: StateMachineStepLog[];
  triageQuestions?: TriageOptionQuestion[];
  citations: RetrievedCitation[];
  taxCalculation?: TaxCalculationOutput;
  guardrailStatus: {
    isSafeToConclude: boolean;
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH_ESCALATE';
    reasons: string[];
  };
  finalAnswerMarkdown: string;
  contextCardForEscalation?: ContextCardPayload;
  modelTelemetry: {
    provider: string;
    modelAlias: string;
    latencyMs: number;
    piiProtected: boolean;
  };
}

/**
 * Step 2.2: Diagnostic Triage Detector for Doanh nghiệp vừa và nhỏ (SME), Hộ kinh doanh (HKD), and Cá nhân (INDIVIDUAL)
 */
export function evaluateDiagnosticTriage(
  maskedQuestion: string,
  audience: 'SME' | 'HKD' | 'INDIVIDUAL',
  triageAnswers?: Record<string, string>
): TriageOptionQuestion[] {
  const qLower = maskedQuestion.toLowerCase();
  const answered = triageAnswers || {};
  const requiredQuestions: TriageOptionQuestion[] = [];

  // Tình huống 1: Hộ kinh doanh (HKD)
  if (
    audience === 'HKD' &&
    (qLower.includes('nộp thuế bao nhiêu') ||
      qLower.includes('tính thuế') ||
      qLower.includes('thuế suất') ||
      qLower.includes('kê khai')) &&
    !qLower.includes('thương mại') &&
    !qLower.includes('dịch vụ') &&
    !qLower.includes('sản xuất') &&
    !qLower.includes('bán lẻ')
  ) {
    requiredQuestions.push({
      fieldKey: 'hkd_sector',
      questionText:
        'Hộ kinh doanh của bạn đang hoạt động trong nhóm ngành nghề nào theo Phụ lục I Thông tư 40/2021/TT-BTC?',
      options: [
        'Phân phối, cung cấp hàng hóa (Bán buôn, bán lẻ - Thuế 1.5%)',
        'Dịch vụ, tư vấn, lưu trú, ăn uống, xây dựng không bao thầu NVL (Thuế 7%)',
        'Sản xuất, vận tải, xây dựng có bao thầu nguyên vật liệu (Thuế 4.5%)',
      ],
    });
    requiredQuestions.push({
      fieldKey: 'hkd_revenue_band',
      questionText: 'Tổng doanh thu dự kiến trong năm dương lịch của Hộ kinh doanh ở mức nào?',
      options: [
        'Từ 100 triệu đồng/năm trở xuống (Thuộc diện miễn thuế GTGT & TNCN)',
        'Trên 100 triệu đồng/năm đến dưới 1 tỷ đồng/năm',
        'Từ 1 tỷ đồng/năm trở lên (Sử dụng hóa đơn điện tử từ máy tính tiền)',
      ],
    });
  }

  // Tình huống 2: Doanh nghiệp vừa và nhỏ (SME)
  if (
    audience === 'SME' &&
    (qLower.includes('chi phí được trừ') || qLower.includes('khấu trừ') || qLower.includes('hóa đơn')) &&
    !qLower.includes('chuyển khoản') &&
    !qLower.includes('tiền mặt') &&
    !qLower.includes('20 triệu')
  ) {
    requiredQuestions.push({
      fieldKey: 'sme_payment_method',
      questionText:
        'Giá trị từng hóa đơn mua vào và hình thức thanh toán hiện tại của Doanh nghiệp vừa và nhỏ như thế nào?',
      options: [
        'Hóa đơn từ 20 triệu đồng trở lên và ĐÃ thanh toán chuyển khoản ngân hàng',
        'Hóa đơn từ 20 triệu đồng trở lên nhưng thanh toán bằng TIỀN MẶT',
        'Hóa đơn dưới 20 triệu đồng, có đầy đủ hợp đồng và biên bản bàn giao',
      ],
    });
  }

  // Tình huống 3: Cá nhân (INDIVIDUAL - Thuế TNCN)
  if (
    audience === 'INDIVIDUAL' &&
    (qLower.includes('quyết toán') ||
      qLower.includes('hoàn thuế') ||
      qLower.includes('tính thuế tncn') ||
      qLower.includes('nộp thuế bao nhiêu')) &&
    !qLower.includes('2 nơi') &&
    !qLower.includes('vãng lai') &&
    !qLower.includes('bất động sản') &&
    !qLower.includes('10%')
  ) {
    requiredQuestions.push({
      fieldKey: 'ind_income_type',
      questionText: 'Nguồn thu nhập phát sinh trong năm của Cá nhân thuộc nhóm nào dưới đây?',
      options: [
        'Thu nhập từ tiền lương, tiền công tại 01 công ty duy nhất (Hợp đồng ≥ 3 tháng)',
        'Thu nhập từ tiền lương tại công ty chính + Thu nhập vãng lai nơi khác (Đã khấu trừ 10%)',
        'Thu nhập từ chuyển nhượng bất động sản (2%), chứng khoán (0.1%) hoặc đầu tư vốn (5%)',
      ],
    });
    requiredQuestions.push({
      fieldKey: 'ind_residency_status',
      questionText: 'Tình trạng cư trú tại Việt Nam trong năm tính thuế của Cá nhân?',
      options: [
        'Cá nhân cư trú (Có mặt tại Việt Nam từ 183 ngày trở lên hoặc có nơi ở thường xuyên)',
        'Cá nhân không cư trú (Dưới 183 ngày - Áp dụng thuế suất toàn phần 20% trên thu nhập tiền lương)',
      ],
    });
  }

  if (requiredQuestions.length === 0) {
    return [];
  }

  // Kiểm tra máy chủ: mọi câu hỏi bắt buộc phải được chọn câu trả lời hợp lệ
  const allAnswered = requiredQuestions.every((q) => {
    const val = answered[q.fieldKey];
    return typeof val === 'string' && val.trim().length > 0 && q.options.includes(val);
  });

  return allAnswered ? [] : requiredQuestions;
}

/**
 * Chỉ giữ lại các nguồn văn bản pháp luật / cẩm nang thực sự liên quan tới câu hỏi và thông tin làm rõ
 */
export function filterRelevantCitations(
  allCitations: RetrievedCitation[],
  maskedQuestion: string,
  triageAnswers?: Record<string, string>,
  optionalTaxParams?: Partial<TaxCalculationInput>
): RetrievedCitation[] {
  if (allCitations.length === 0) return [];

  const combinedQuery = [
    maskedQuestion,
    ...Object.values(triageAnswers || {}),
    optionalTaxParams?.category || '',
    optionalTaxParams?.hkdBusinessSector || '',
  ]
    .join(' ')
    .toLowerCase();

  // Các cụm từ chủ đề chuyên biệt giúp nhận diện chính xác văn bản liên quan
  const topicRules: Array<{
    queryKeywords: string[];
    docMatchers: string[];
    weight: number;
  }> = [
    {
      // Hóa đơn >= 20 triệu, thanh toán không dùng tiền mặt, khấu trừ GTGT & chi phí TNDN
      queryKeywords: [
        'tiền mặt',
        'chuyển khoản',
        '20 triệu',
        'khấu trừ',
        'chi phí được trừ',
        'chi phí hợp lý',
        'hóa đơn',
        'mua dịch vụ',
        'mua hàng',
        'gtgt',
        'tndn',
      ],
      docMatchers: ['219/2013', '96/2015', '15/2022', 'tt219', 'tt96', 'nd15', 'hb-sme-001', '20 triệu', 'chuyển khoản'],
      weight: 10,
    },
    {
      // Thuế nhà thầu (FCT), quảng cáo nước ngoài, thanh tra thuế, thẻ cá nhân
      queryKeywords: [
        'nhà thầu',
        'nước ngoài',
        'quảng cáo',
        'facebook',
        'google',
        'thẻ cá nhân',
        'thanh tra',
        'truy thu',
        'ấn định',
      ],
      docMatchers: ['103/2014', 'tt103', 'exp-doc-001', 'nhà thầu', 'nước ngoài'],
      weight: 12,
    },
    {
      // Hộ kinh doanh: tỷ lệ thuế theo ngành nghề, ngưỡng miễn thuế 100 triệu, sổ kế toán TT88
      queryKeywords: [
        'bán lẻ',
        'tạp hóa',
        'cửa hàng',
        'ngành nghề',
        'phần trăm',
        'tỷ lệ',
        '600 triệu',
        'doanh thu',
        'nộp thuế bao nhiêu',
        'phân phối',
        'sản xuất',
      ],
      docMatchers: ['40/2021', 'tt40-2021-c2-d10', 'hb-hkd-001', 'tỷ lệ %', 'phụ lục i'],
      weight: 10,
    },
    {
      queryKeywords: ['sổ kế toán', 'lập sổ', 'sổ sách', '88/2021', 'chứng từ'],
      docMatchers: ['88/2021', 'tt88', 'hb-hkd-001', 'sổ doanh thu'],
      weight: 12,
    },
    {
      queryKeywords: ['100 triệu', '80 triệu', 'miễn thuế', 'cho thuê mặt bằng', 'cho thuê tài sản', 'ngưỡng'],
      docMatchers: ['tt40-2021-c1-d4-k2', '100 triệu', 'miễn thuế'],
      weight: 12,
    },
    {
      // Cá nhân: tiền lương, tiền công, giảm trừ gia cảnh, người phụ thuộc, vãng lai 10%, hoàn thuế, quyết toán
      queryKeywords: [
        'tiền lương',
        'tiền công',
        'người phụ thuộc',
        'giảm trừ gia cảnh',
        'vãng lai',
        '10%',
        'hoàn thuế',
        'quyết toán',
        'etax',
        '2 nơi',
        'trùng mã số thuế',
      ],
      docMatchers: [
        '954/2020',
        'nq954',
        '111/2013',
        'tt111-2013-d25',
        '80/2021',
        'tt80-2021-d42',
        'hb-ind-001',
        'hb-ind-002',
        'exp-doc-003',
      ],
      weight: 10,
    },
    {
      // Cá nhân: chuyển nhượng bất động sản, chứng khoán, đầu tư vốn
      queryKeywords: ['bất động sản', 'nhà đất', 'chứng khoán', 'cổ phiếu', 'đầu tư vốn', 'cổ tức'],
      docMatchers: ['92/2015', 'tt92-2015', 'bất động sản', 'chứng khoán'],
      weight: 14,
    },
  ];

  // Tách từ khóa có nghĩa từ câu hỏi
  const stopWords = new Set([
    'của',
    'và',
    'là',
    'có',
    'được',
    'không',
    'thì',
    'như',
    'thế',
    'nào',
    'cho',
    'với',
    'các',
    'những',
    'trong',
    'theo',
    'tôi',
    'muốn',
    'hỏi',
    'năm',
    'nay',
    'tháng',
    'này',
    'bao',
    'nhiêu',
    'cần',
    'phải',
    'làm',
    'gì',
    'ở',
    'đâu',
    'khi',
    'tại',
    'về',
    'để',
  ]);

  const queryTokens = combinedQuery
    .replace(/[.,?!;:"'()[\]{}]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));

  const scored = allCitations.map((citation) => {
    const docText = [
      citation.code,
      citation.docNumber || '',
      citation.title,
      citation.articleClause || '',
      citation.excerpt,
    ]
      .join(' ')
      .toLowerCase();

    let score = 0;

    for (const rule of topicRules) {
      const queryMatchesRule = rule.queryKeywords.some((kw) => combinedQuery.includes(kw));
      if (queryMatchesRule) {
        const docMatchesRule = rule.docMatchers.some((m) => docText.includes(m));
        if (docMatchesRule) {
          score += rule.weight;
        }
      }
    }

    // Điểm khớp từ khóa trực tiếp
    for (const token of queryTokens) {
      if (citation.title.toLowerCase().includes(token)) {
        score += 2;
      } else if (docText.includes(token)) {
        score += 1;
      }
    }

    // Loại trừ rõ ràng các văn bản chuyên biệt không được nhắc tới trong câu hỏi
    const isRealEstateDoc =
      docText.includes('bất động sản') && docText.includes('chứng khoán') && docText.includes('92/2015');
    const queryMentionsRealEstate =
      combinedQuery.includes('bất động sản') ||
      combinedQuery.includes('nhà đất') ||
      combinedQuery.includes('chứng khoán') ||
      combinedQuery.includes('đầu tư vốn');
    if (isRealEstateDoc && !queryMentionsRealEstate) {
      score = -10;
    }

    const isFctDoc =
      docText.includes('103/2014') ||
      (docText.includes('nhà thầu') && !docText.includes('219/2013'));
    const queryMentionsFct =
      combinedQuery.includes('nhà thầu') ||
      combinedQuery.includes('nước ngoài') ||
      combinedQuery.includes('quảng cáo') ||
      combinedQuery.includes('thanh tra') ||
      combinedQuery.includes('thẻ cá nhân');
    if (isFctDoc && !queryMentionsFct) {
      score = -10;
    }

    const isAccountingBookDoc = docText.includes('88/2021');
    const queryMentionsAccountingBook =
      combinedQuery.includes('sổ kế toán') ||
      combinedQuery.includes('lập sổ') ||
      combinedQuery.includes('sổ sách') ||
      combinedQuery.includes('88/2021');
    if (isAccountingBookDoc && !queryMentionsAccountingBook) {
      score = -10;
    }

    return { citation, score };
  });

  const relevant = scored
    .filter((item) => item.score >= 3)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.citation);

  if (relevant.length > 0) {
    return relevant.slice(0, 4);
  }

  // Nếu câu hỏi chung chung nhưng có điểm khớp dương (> 0), lấy tối đa 2 nguồn sát nhất
  const fallbackPositive = scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.citation);

  if (fallbackPositive.length > 0) {
    return fallbackPositive.slice(0, 2);
  }

  return allCitations.slice(0, 1);
}

export async function generateSynthesizedTaxAdvice(params: {
  audience: 'SME' | 'HKD' | 'INDIVIDUAL';
  transactionDate: string;
  maskedQuestion: string;
  triageAnswers?: Record<string, string>;
  citations: RetrievedCitation[];
  taxOutput?: TaxCalculationOutput;
  guardrailReasons: string[];
  isHighRisk: boolean;
}): Promise<{ text: string; modelUsed: string; latencyMs: number }> {
  const startTime = Date.now();
  const audienceName =
    params.audience === 'SME'
      ? 'Doanh nghiệp vừa và nhỏ'
      : params.audience === 'HKD'
      ? 'Hộ kinh doanh'
      : 'Cá nhân nộp thuế thu nhập cá nhân';

  const citationContext = params.citations
    .map(
      (c, idx) =>
        `[${idx + 1}] Số hiệu: ${c.docNumber || c.code} — Tên văn bản: ${c.title} (${
          c.articleClause || 'Toàn văn'
        }) | Hiệu lực từ: ${c.effectiveFrom || 'Hiện hành'} | Tình trạng: ${formatDocStatusLabel(
          c.status
        )}\nNội dung trích xuất: ${c.excerpt}`
    )
    .join('\n\n');

  const taxEngineSummary = params.taxOutput
    ? `\nKẾT QUẢ TÍNH THUẾ TỪ BẢNG QUY TẮC (Phiên bản ${params.taxOutput.ruleVersionUsed}):
- Tổng số thuế phải nộp: ${params.taxOutput.totalTaxPayableVnd.toLocaleString('vi-VN')} đồng
- Chi tiết các bước tính:
${params.taxOutput.breakdownSteps
  .map(
    (s) =>
      `  + Bước ${s.stepNumber} (${s.label}): ${s.formula} = ${s.amountVnd.toLocaleString('vi-VN')} đồng (${
        s.note || ''
      })`
  )
  .join('\n')}
- Căn cứ áp dụng: ${params.taxOutput.legalBasis.join('; ')}`
    : '\n(Không có số liệu yêu cầu tính tiền thuế trong câu hỏi này)';

  const triageText =
    params.triageAnswers && Object.keys(params.triageAnswers).length > 0
      ? `\nTHÔNG TIN LÀM RÕ TỪ NGƯỜI DÙNG: ${Object.values(params.triageAnswers).join(' | ')}`
      : '';

  const guardrailDirective = params.isHighRisk
    ? `\nCẢNH BÁO RỦI RO: ${params.guardrailReasons.join(
        '; '
      )}. Bắt buộc nêu rõ rủi ro trong phần Kết luận ngắn, không khẳng định chắc chắn 100%, và khuyên người dùng bấm nút "Gửi cho chuyên gia" để được thẩm định hồ sơ thực tế.`
    : '';

  const systemInstruction = `Bạn là Trợ lý tư vấn thuế Hiển Vinh.
NGUYÊN TẮC BẮT BUỘC:
1. Chỉ tư vấn đúng quy định dành cho đối tượng "${audienceName}" tại ngày giao dịch ${params.transactionDate}. Không áp dụng quy định của nhóm đối tượng khác.
2. Không tự thực hiện phép tính tiền thuế khác với kết quả từ bảng quy tắc đã cung cấp.
3. Chỉ sử dụng và trích dẫn các nguồn văn bản liên quan trực tiếp đến câu hỏi đã được cung cấp.
4. Viết bằng tiếng Việt đời thường, dễ hiểu, viết hoa kiểu câu. Không dùng thuật ngữ kỹ thuật.
5. BẮT BUỘC trình bày câu trả lời theo đúng thứ tự các đề mục sau:
### Kết luận ngắn
(Trả lời thẳng vào câu hỏi của người dùng trong 2-4 câu ngắn gọn. Nếu có kết quả tính thuế kèm theo hoặc cảnh báo rủi ro, nêu rõ ngay tại đây.)

### Việc cần làm
(Các bước thực hiện cụ thể theo thứ tự ưu tiên để người dùng làm theo ngay.)

### Hồ sơ cần có
(Danh sách hóa đơn, chứng từ, tờ khai hoặc sổ sách cần chuẩn bị và lưu giữ.)`;

  const prompt = `CÂU HỎI CỦA NGƯỜI DÙNG: "${params.maskedQuestion}"${triageText}
${taxEngineSummary}
${guardrailDirective}

CÁC NGUỒN VĂN BẢN LIÊN QUAN TRỰC TIẾP:
${citationContext || 'Chưa tìm thấy văn bản khớp trực tiếp trong kho dữ liệu.'}`;

  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY') {
    try {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction,
        },
      });

      if (response.text) {
        return {
          text: response.text,
          modelUsed: 'gemini-4-hydrogen',
          latencyMs: Date.now() - startTime,
        };
      }
    } catch (err) {
      console.error('Gemini Model fallback triggered:', err);
    }
  }

  // Bộ tổng hợp câu trả lời dự phòng tuân thủ đúng cấu trúc: Kết luận ngắn -> Việc cần làm -> Hồ sơ cần có
  const lines: string[] = [];
  const qLower = [params.maskedQuestion, ...Object.values(params.triageAnswers || {})]
    .join(' ')
    .toLowerCase();

  lines.push(`### Kết luận ngắn`);
  if (params.isHighRisk) {
    lines.push(
      `- **${TERM_LABELS.guardrail}:** Tình huống của bạn có yếu tố rủi ro cần lưu ý: **${params.guardrailReasons.join(
        '; '
      )}**. Bạn nên bấm nút **"Gửi cho chuyên gia"** bên dưới để chuyên gia thuế kiểm tra trực tiếp chứng từ thực tế.`
    );
  }

  if (params.audience === 'SME') {
    if (qLower.includes('tiền mặt') && (qLower.includes('20 triệu') || qLower.includes('45 triệu'))) {
      lines.push(
        `- Hóa đơn mua hàng hóa, dịch vụ có tổng giá thanh toán từ **20 triệu đồng trở lên** (đã gồm thuế GTGT) nếu thanh toán bằng **tiền mặt** thì **không được khấu trừ thuế GTGT đầu vào** và **không được tính vào chi phí được trừ** khi tính thuế thu nhập doanh nghiệp.`
      );
    } else if (qLower.includes('chuyển khoản')) {
      lines.push(
        `- Hóa đơn từ 20 triệu đồng trở lên đã thanh toán **chuyển khoản qua ngân hàng** từ tài khoản của công ty sang tài khoản của nhà cung cấp thì **đủ điều kiện khấu trừ thuế GTGT đầu vào** và **được tính vào chi phí hợp lý** khi tính thuế thu nhập doanh nghiệp.`
      );
    } else if (qLower.includes('nhà thầu') || qLower.includes('nước ngoài') || qLower.includes('quảng cáo')) {
      lines.push(
        `- Khoản chi trả dịch vụ quảng cáo hoặc phần mềm cho nhà cung cấp nước ngoài thuộc đối tượng chịu **thuế nhà thầu**. Nếu thanh toán qua thẻ cá nhân mà chưa ủy quyền hợp lệ và chưa kê khai khấu trừ thuế nhà thầu thì có nguy cơ bị loại chi phí và truy thu thuế.`
      );
    } else {
      lines.push(
        `- Khoản chi phí phục vụ hoạt động sản xuất kinh doanh của doanh nghiệp vừa và nhỏ được khấu trừ thuế GTGT và tính vào chi phí hợp lý khi có đủ hóa đơn hợp pháp và chứng từ thanh toán không dùng tiền mặt đối với hóa đơn từ 20 triệu đồng trở lên.`
      );
    }
  } else if (params.audience === 'HKD') {
    if (qLower.includes('80 triệu') || qLower.includes('100 triệu trở xuống') || qLower.includes('dưới 100')) {
      lines.push(
        `- Hộ kinh doanh, cá nhân kinh doanh có tổng doanh thu trong năm dương lịch **từ 100 triệu đồng trở xuống** thì thuộc diện **được miễn thuế giá trị gia tăng và miễn thuế thu nhập cá nhân**.`
      );
    } else {
      lines.push(
        `- Hộ kinh doanh có doanh thu năm trên ngưỡng miễn thuế sẽ tính thuế theo **tỷ lệ phần trăm trên doanh thu** tùy theo ngành nghề (bán lẻ, phân phối hàng hóa: **1,5%**; sản xuất, vận tải: **4,5%**; dịch vụ: **7%**; hoạt động khác: **3%**).`
      );
    }
  } else {
    if (qLower.includes('trùng mã số thuế') || qLower.includes('truy thu')) {
      lines.push(
        `- Khi cơ quan thuế thông báo trùng người phụ thuộc giữa hai người nộp thuế, chỉ **một người** được tính giảm trừ gia cảnh cho người phụ thuộc đó trong cùng thời gian. Người còn lại phải kê khai điều chỉnh và nộp phần thuế thu nhập cá nhân chênh lệch.`
      );
    } else {
      lines.push(
        `- Cá nhân cư trú có thu nhập từ tiền lương, tiền công tại hai nơi trở lên hoặc có thêm thu nhập vãng lai đã khấu trừ 10% thuộc diện **trực tiếp quyết toán thuế thu nhập cá nhân** với cơ quan thuế để tính lại số thuế phải nộp hoặc đề nghị hoàn thuế.`
      );
    }
  }

  if (params.taxOutput) {
    lines.push(
      `- **Kết quả tính thuế kèm theo:** Tổng số thuế tạm tính là **${params.taxOutput.totalTaxPayableVnd.toLocaleString(
        'vi-VN'
      )} đồng** (theo ${params.taxOutput.breakdownSteps
        .map((s) => `${s.label}: ${s.amountVnd.toLocaleString('vi-VN')} đồng`)
        .join(' · ')}).`
    );
  }

  lines.push(`\n### Việc cần làm`);
  if (params.audience === 'SME') {
    lines.push(`1. Kiểm tra lại giá trị từng hóa đơn mua vào và hình thức thanh toán thực tế trên sao kê ngân hàng.`);
    lines.push(`2. Nếu hóa đơn từ 20 triệu đồng trở lên đã lỡ trả tiền mặt, không kê khai khấu trừ thuế GTGT ở chỉ tiêu thuế đầu vào được khấu trừ và loại khỏi chi phí được trừ trên tờ khai quyết toán thuế TNDN.`);
    lines.push(`3. Nếu phát sinh giao dịch với nhà cung cấp nước ngoài, thực hiện kê khai và nộp tờ khai thuế nhà thầu theo từng lần thanh toán hoặc theo tháng.`);
  } else if (params.audience === 'HKD') {
    lines.push(`1. Xác định tổng doanh thu thực tế phát sinh trong năm dương lịch theo từng nhóm ngành nghề kinh doanh.`);
    lines.push(`2. Lập và nộp tờ khai thuế hộ kinh doanh (Mẫu 01/CNKD) theo kỳ tháng hoặc quý (hoặc theo từng lần phát sinh nếu cho thuê tài sản).`);
    lines.push(`3. Ghi chép đầy đủ doanh thu bán hàng hóa, dịch vụ vào sổ doanh thu để đối chiếu khi cơ quan thuế kiểm tra.`);
  } else {
    lines.push(`1. Tập hợp đầy đủ thông tin thu nhập trong năm từ tất cả các đơn vị chi trả trên ứng dụng eTax Mobile hoặc cổng Thuế điện tử.`);
    lines.push(`2. Kiểm tra thời gian đăng ký người phụ thuộc và số tiền bảo hiểm bắt buộc đã đóng trong năm tính thuế.`);
    lines.push(`3. Lập tờ khai quyết toán thuế thu nhập cá nhân (Mẫu 02/QTT-TNCN) và gửi trực tuyến kèm đề nghị hoàn thuế (nếu số thuế đã khấu trừ lớn hơn số thuế phải nộp).`);
  }

  lines.push(`\n### Hồ sơ cần có`);
  if (params.audience === 'SME') {
    lines.push(`- Hóa đơn giá trị gia tăng điện tử hợp pháp ghi đúng tên, mã số thuế doanh nghiệp.`);
    lines.push(`- Hợp đồng kinh tế, biên bản nghiệm thu hoặc phiếu xuất kho/bàn giao dịch vụ.`);
    lines.push(`- Ủy nhiệm chi, giấy báo Nợ và sao kê tài khoản ngân hàng của doanh nghiệp (bắt buộc với hóa đơn từ 20 triệu đồng trở lên).`);
  } else if (params.audience === 'HKD') {
    lines.push(`- Tờ khai thuế đối với hộ kinh doanh, cá nhân kinh doanh (Mẫu 01/CNKD).`);
    lines.push(`- Sổ chi tiết doanh thu bán hàng hóa, dịch vụ (Mẫu S1-HKD) và các hóa đơn, chứng từ mua bán hàng hóa.`);
    lines.push(`- Hợp đồng cho thuê mặt bằng/tài sản và chứng từ thu tiền (nếu là hoạt động cho thuê tài sản).`);
  } else {
    lines.push(`- Tờ khai quyết toán thuế thu nhập cá nhân (Mẫu 02/QTT-TNCN).`);
    lines.push(`- Chứng từ khấu trừ thuế thu nhập cá nhân điện tử hoặc bản giấy do các đơn vị trả thu nhập cấp.`);
    lines.push(`- Hồ sơ chứng minh người phụ thuộc (giấy khai sinh, căn cước công dân, giấy tờ xác nhận nghĩa vụ nuôi dưỡng) và xác nhận đóng bảo hiểm bắt buộc.`);
  }

  return {
    text: lines.join('\n'),
    modelUsed: 'Bộ tổng hợp hướng dẫn pháp lý',
    latencyMs: Date.now() - startTime,
  };
}

