// src/components/AiOrchestratorView.tsx
import React, { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Send,
  ShieldAlert,
  CheckCircle2,
  PhoneCall,
  HelpCircle,
  BookOpen,
  Scale,
  Lock,
  Calculator,
  ChevronDown,
  ChevronLeft,
  ExternalLink,
  MessageSquareText,
  RotateCcw,
} from 'lucide-react';
import { PlanCode, SessionUser } from '../types.ts';
import {
  TERM_LABELS,
  formatAudienceLabel,
  formatStepStatusLabel,
  formatDocStatusLabel,
  formatRoutingTierLabel,
} from '../labels.ts';
import {
  Button,
  Input,
  Textarea,
  Checkbox,
  MoneyInput,
  Select,
  Card,
  Badge,
  Alert,
  PageHeader,
  StepProgress,
  ProgressStepItem,
} from './ui/index.ts';
import { AdBannerSlot } from './AdBannerSlot.tsx';

export interface AiOrchestratorViewProps {
  token: string;
  user: SessionUser;
  transactionDate: string;
  activeAudience: 'SME' | 'HKD' | 'INDIVIDUAL';
  onTicketCreated: () => void;
  onViewTickets?: () => void;
  planCode?: PlanCode;
  hasDirectExpertCall?: boolean;
  onRequireUpgrade?: (featureKey: string, requiredPlanCode: PlanCode, customMessage?: string) => void;
  onOpenExpertCall?: (issueSummary?: string) => void;
  onNavigateInternal?: (path: string) => void;
  onUsageChanged?: () => void;
}

const VN_PHONE_REGEX = /^(?:\+84|0)(?:3|5|7|8|9)\d{8}$/;

export const AiOrchestratorView: React.FC<AiOrchestratorViewProps> = ({
  token,
  user,
  transactionDate,
  activeAudience,
  onTicketCreated,
  onViewTickets,
  planCode,
  hasDirectExpertCall = false,
  onRequireUpgrade,
  onOpenExpertCall,
  onNavigateInternal,
  onUsageChanged,
}) => {
  const [question, setQuestion] = useState<string>('');
  const [triageAnswers, setTriageAnswers] = useState<Record<string, string>>({});
  const [currentTriageIndex, setCurrentTriageIndex] = useState<number>(0);

  const [includeAutoTaxCalc, setIncludeAutoTaxCalc] = useState<boolean>(false);

  // 1. Doanh nghiệp vừa và nhỏ (SME)
  const [smeRevInput, setSmeRevInput] = useState<string>('');
  const [smeInputVatInput, setSmeInputVatInput] = useState<string>('');
  const [smeDeductibleInput, setSmeDeductibleInput] = useState<string>('');
  const [smeNonDeductibleInput, setSmeNonDeductibleInput] = useState<string>('');
  const [smeVat8Input, setSmeVat8Input] = useState<boolean>(true);

  // 2. Hộ kinh doanh (HKD)
  const [hkdRevInput, setHkdRevInput] = useState<string>('');
  const [hkdSectorInput, setHkdSectorInput] = useState<string>('');

  // 3. Cá nhân (INDIVIDUAL)
  const [pitSalaryInput, setPitSalaryInput] = useState<string>('');
  const [pitInsuranceInput, setPitInsuranceInput] = useState<string>('');
  const [pitDependentsInput, setPitDependentsInput] = useState<string>('');
  const [pitFreelanceInput, setPitFreelanceInput] = useState<string>('');

  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [phoneError, setPhoneError] = useState<string | null>(null);

  const [orchestratorResult, setOrchestratorResult] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [escalating, setEscalating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Theo dõi vòng đời thực tế của yêu cầu (không dùng timer giả chuyển bước)
  const [requestPhase, setRequestPhase] = useState<
    'PREPARING' | 'WAITING_SERVER' | 'PARSING' | 'DONE'
  >('PREPARING');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [slowWaitNotice, setSlowWaitNotice] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const elapsedIntervalRef = useRef<number | null>(null);

  const [isLegalBasisOpen, setIsLegalBasisOpen] = useState<boolean>(false);
  const [isProcessLogOpen, setIsProcessLogOpen] = useState<boolean>(false);

  const [submittedTicket, setSubmittedTicket] = useState<{
    ticketCode: string;
    cardId: string;
  } | null>(null);

  const clearPendingTimers = () => {
    if (elapsedIntervalRef.current !== null) {
      window.clearInterval(elapsedIntervalRef.current);
      elapsedIntervalRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearPendingTimers();
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    clearPendingTimers();
    abortControllerRef.current?.abort();
    setLoading(false);
    setQuestion('');
    setTriageAnswers({});
    setCurrentTriageIndex(0);
    setOrchestratorResult(null);
    setErrorMsg(null);
    setPhoneError(null);
    setSlowWaitNotice(null);
    setIsLegalBasisOpen(false);
    setIsProcessLogOpen(false);
    setSubmittedTicket(null);
  }, [activeAudience]);

  const suggestedQuestions: string[] =
    activeAudience === 'SME'
      ? [
          'Hóa đơn mua dịch vụ từ 20 triệu đồng trả tiền mặt có được khấu trừ thuế không?',
          'Hóa đơn mua dịch vụ tư vấn tháng này có được tính vào chi phí được trừ không?',
          'Thanh toán quảng cáo nước ngoài qua thẻ cá nhân có rủi ro truy thu thuế nhà thầu không?',
        ]
      : activeAudience === 'HKD'
      ? [
          'Hộ kinh doanh bán lẻ doanh thu 600 triệu đồng/năm tính thuế và mở sổ kế toán thế nào?',
          'Hộ kinh doanh mới mở cửa hàng phải nộp thuế bao nhiêu phần trăm trên doanh thu?',
          'Cho thuê mặt bằng doanh thu 80 triệu đồng/năm có phải nộp thuế không?',
        ]
      : [
          'Có thu nhập tiền lương và thu nhập vãng lai đã khấu trừ 10% thì quyết toán hoàn thuế thế nào?',
          'Năm nay tôi phải nộp thuế thu nhập cá nhân bao nhiêu và quyết toán ở đâu?',
          'Nhận được thông báo trùng mã số thuế người phụ thuộc và truy thu thuế thì xử lý thế nào?',
        ];

  const buildUserTaxParams = () => {
    if (!includeAutoTaxCalc) return undefined;

    if (activeAudience === 'SME') {
      if (smeRevInput.trim() === '' || smeDeductibleInput.trim() === '') {
        return undefined;
      }
      const rev = Number(smeRevInput);
      const deductible = Number(smeDeductibleInput);
      const inputVat = smeInputVatInput.trim() === '' ? 0 : Number(smeInputVatInput);
      const nonDeductible =
        smeNonDeductibleInput.trim() === '' ? 0 : Number(smeNonDeductibleInput);
      if (
        Number.isNaN(rev) ||
        Number.isNaN(deductible) ||
        Number.isNaN(inputVat) ||
        Number.isNaN(nonDeductible)
      ) {
        return undefined;
      }
      return {
        category: 'SME_VAT_CIT',
        smeRevenueExclVat: rev,
        smeInputVatDeductible: inputVat,
        smeEligibleFor8PercentVat: smeVat8Input,
        smeDeductibleExpenses: deductible,
        smeNonDeductibleExpenses: nonDeductible,
      };
    }

    if (activeAudience === 'HKD') {
      if (hkdRevInput.trim() === '' || !hkdSectorInput) {
        return undefined;
      }
      const annualRev = Number(hkdRevInput);
      if (Number.isNaN(annualRev)) {
        return undefined;
      }
      return {
        category: 'HKD_TT40',
        hkdAnnualRevenue: annualRev,
        hkdBusinessSector: hkdSectorInput,
      };
    }

    if (pitSalaryInput.trim() === '' && pitFreelanceInput.trim() === '') {
      return undefined;
    }
    const salary = pitSalaryInput.trim() === '' ? 0 : Number(pitSalaryInput);
    const insurance = pitInsuranceInput.trim() === '' ? 0 : Number(pitInsuranceInput);
    const dependents = pitDependentsInput.trim() === '' ? 0 : Number(pitDependentsInput);
    const freelance = pitFreelanceInput.trim() === '' ? 0 : Number(pitFreelanceInput);
    if (
      Number.isNaN(salary) ||
      Number.isNaN(insurance) ||
      Number.isNaN(dependents) ||
      Number.isNaN(freelance)
    ) {
      return undefined;
    }
    return {
      category: 'LATE_PAYMENT_PIT',
      pitGrossMonthlyIncome: salary,
      pitMandatoryInsurance: insurance,
      pitDependentsCount: dependents,
      pitFreelanceIncome: freelance,
      overdueTaxAmount: 0,
      overdueDays: 0,
    };
  };

  const handleCancelConsultation = () => {
    clearPendingTimers();
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setLoading(false);
    setSlowWaitNotice(null);
    setErrorMsg('Bạn đã hủy yêu cầu đang xử lý. Bạn có thể chỉnh câu hỏi và gửi lại.');
  };

  const runConsultation = async (customTriage?: Record<string, string>) => {
    if (!question.trim()) {
      setErrorMsg('Vui lòng nhập câu hỏi hoặc chọn một câu hỏi gợi ý bên dưới.');
      return;
    }

    clearPendingTimers();
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setErrorMsg(null);
    setSlowWaitNotice(null);
    setElapsedSeconds(0);
    setRequestPhase('PREPARING');
    setIsLegalBasisOpen(false);
    setIsProcessLogOpen(false);
    setSubmittedTicket(null);

    const startedAt = Date.now();
    elapsedIntervalRef.current = window.setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt) / 1000);
      setElapsedSeconds(sec);
      if (sec >= 30) {
        setSlowWaitNotice(
          `Hệ thống đang mất nhiều thời gian hơn bình thường để đối chiếu văn bản (đã chờ ${sec} giây). Bạn có thể tiếp tục đợi hoặc bấm "Hủy" để gửi lại.`
        );
      }
    }, 1000);

    try {
      const optionalTaxParams = buildUserTaxParams();
      const payload = JSON.stringify({
        question,
        requestedAudience: activeAudience,
        transactionDate,
        triageAnswers: customTriage ?? triageAnswers,
        optionalTaxParams,
      });

      setRequestPhase('WAITING_SERVER');
      const response = await fetch('/api/v1/ai/consult', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
        body: payload,
      });

      setRequestPhase('PARSING');
      const data = await response.json();
      if (response.status === 403 && data?.code === 'ENTITLEMENT_REQUIRED') {
        onRequireUpgrade?.(
          data.featureKey || 'AI_QUOTA',
          (data.requiredPlanCode as PlanCode) || 'ADVANCED',
          data.error
        );
        setErrorMsg(data.error || 'Bạn đã dùng hết hạn mức hỏi đáp trong tháng.');
      } else if (!response.ok) {
        setErrorMsg(data.error || 'Không thể xử lý yêu cầu tư vấn.');
      } else {
        setRequestPhase('DONE');
        setOrchestratorResult(data);
        if (data.stateReached === 'NEEDS_TRIAGE') {
          setCurrentTriageIndex(0);
        } else {
          onUsageChanged?.();
        }
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setErrorMsg('Không thể kết nối tới máy chủ tư vấn.');
      }
    } finally {
      clearPendingTimers();
      setLoading(false);
      setSlowWaitNotice(null);
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const handleEscalateToCallCenter = async () => {
    if (!orchestratorResult?.contextCardForEscalation) return;
    const card = orchestratorResult.contextCardForEscalation;

    if (submittedTicket && submittedTicket.cardId === card.cardId) {
      return;
    }

    setPhoneError(null);
    setErrorMsg(null);

    const normalizedPhone = customerPhone.trim().replace(/[\s.-]/g, '');
    if (!normalizedPhone || !VN_PHONE_REGEX.test(normalizedPhone)) {
      setPhoneError(
        'Vui lòng nhập số điện thoại Việt Nam hợp lệ (10 số bắt đầu bằng 03, 05, 07, 08, 09 hoặc +84).'
      );
      return;
    }

    setEscalating(true);
    try {
      const response = await fetch('/api/v1/call-center/tickets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          subject: `[${TERM_LABELS.contextCard} ${card.cardId}] ${question.slice(0, 95)}`,
          customerPhone: normalizedPhone,
          transactionDate,
          routingTier: card.recommendedRoutingTier,
          priority:
            card.recommendedRoutingTier === 'TIER_2_EXPERT' ? 'CRITICAL_LEGAL_RISK' : 'HIGH',
          contextCard: card,
          voipProvider: 'TONG_DAI_HIEN_VINH',
        }),
      });
      const data = await response.json();
      if (response.status === 409 && data.ticket) {
        setSubmittedTicket({
          ticketCode: data.ticket.ticketCode,
          cardId: card.cardId,
        });
      } else if (!response.ok) {
        setPhoneError(data.error || 'Không thể gửi yêu cầu cho chuyên gia.');
      } else {
        setSubmittedTicket({
          ticketCode: data.ticket.ticketCode,
          cardId: card.cardId,
        });
        onTicketCreated();
      }
    } catch {
      setPhoneError('Không thể kết nối tới bộ phận hỗ trợ.');
    } finally {
      setEscalating(false);
    }
  };

  const triageList: Array<{ fieldKey: string; questionText: string; options: string[] }> =
    Array.isArray(orchestratorResult?.triageQuestions)
      ? orchestratorResult.triageQuestions
      : [];

  const allTriageQuestionsAnswered =
    triageList.length > 0 &&
    triageList.every((tq) => {
      const val = triageAnswers[tq.fieldKey];
      return typeof val === 'string' && val.trim().length > 0;
    });

  const activeTriageQuestion = triageList[currentTriageIndex] || null;
  const isHighRisk =
    orchestratorResult &&
    orchestratorResult.stateReached !== 'NEEDS_TRIAGE' &&
    (!orchestratorResult.guardrailStatus?.isSafeToConclude ||
      orchestratorResult.stateReached === 'GUARDRAIL_ESCALATED');

  const contextCard = orchestratorResult?.contextCardForEscalation;
  const showStickyContextCard =
    !loading &&
    orchestratorResult &&
    orchestratorResult.stateReached !== 'NEEDS_TRIAGE' &&
    Boolean(contextCard);

  const progressSteps: ProgressStepItem[] = [
    {
      id: 'prepare',
      label: 'Đóng gói và gửi câu hỏi',
      description: 'Chuẩn bị ngữ cảnh đối tượng và ngày giao dịch để gửi lên máy chủ.',
      status: requestPhase === 'PREPARING' ? 'active' : 'done',
    },
    {
      id: 'server_process',
      label: `${TERM_LABELS.piiMasking}, đối chiếu văn bản và tổng hợp câu trả lời`,
      description:
        requestPhase === 'WAITING_SERVER'
          ? `Máy chủ đang xử lý theo ngày hiệu lực ${transactionDate} (đã chờ ${elapsedSeconds} giây)...`
          : `Máy chủ đã hoàn tất xử lý theo ngày hiệu lực ${transactionDate}.`,
      status:
        requestPhase === 'PREPARING'
          ? 'pending'
          : requestPhase === 'WAITING_SERVER'
          ? 'active'
          : 'done',
    },
    {
      id: 'parse',
      label: 'Hiển thị kết quả và căn cứ pháp lý',
      description: 'Đọc dữ liệu phản hồi và trình bày kết luận, hồ sơ, căn cứ áp dụng.',
      status:
        requestPhase === 'DONE'
          ? 'done'
          : requestPhase === 'PARSING'
          ? 'active'
          : 'pending',
    },
  ];

  const handleNavigateToTickets = () => {
    if (onViewTickets) {
      onViewTickets();
    } else {
      window.history.pushState({}, '', '/yeu-cau-ho-tro');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-[var(--density-section-gap)]">
      <PageHeader
        title="Hỏi đáp thuế"
        description={`Đặt câu hỏi bằng ngôn ngữ thường ngày cho nhóm ${formatAudienceLabel(
          activeAudience
        )}. Hệ thống tự động ẩn thông tin cá nhân và đối chiếu văn bản có hiệu lực tại ngày ${transactionDate}.`}
      />

      {/* Vị trí quảng cáo HOME_TOP: đặt phía trên khung nhập câu hỏi, tuyệt đối không chèn vào kết quả trả lời */}
      <AdBannerSlot
        slot="HOME_TOP"
        screen="ASK_TAX"
        authToken={token}
        userRole={user.role}
        planCode={planCode}
        onNavigateInternal={onNavigateInternal}
      />

      {/* 1. Khung đặt câu hỏi */}
      <Card>
        <div className="space-y-5">
          <Textarea
            id="consult-question-textarea"
            label="Câu hỏi của bạn"
            rows={3}
            value={question}
            onChange={(e) => {
              setQuestion(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            placeholder="Nhập câu hỏi hoặc tình huống thuế bạn cần giải đáp..."
          />

          <div className="space-y-2">
            <div className="text-sm font-medium text-text-secondary">Gợi ý câu hỏi nhanh:</div>
            <div className="grid grid-cols-1 gap-2">
              {suggestedQuestions.map((sq, idx) => (
                <Button
                  key={idx}
                  variant="outline"
                  fullWidth
                  onClick={() => {
                    setQuestion(sq);
                    setTriageAnswers({});
                    setCurrentTriageIndex(0);
                    setErrorMsg(null);
                  }}
                  className="!h-auto !py-2.5 !px-3.5 !justify-start !whitespace-normal text-left !bg-surface-muted/50 hover:!bg-primary-soft hover:!border-primary !font-medium"
                  icon={<MessageSquareText className="w-4 h-4 text-primary" />}
                >
                  {sq}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-4 pt-3 border-t border-border">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <Checkbox
                id="include-auto-tax-calc"
                checked={includeAutoTaxCalc}
                onChange={(e) => setIncludeAutoTaxCalc(e.target.checked)}
                label={
                  <span className="inline-flex items-center gap-2 font-semibold text-text-primary">
                    <Calculator className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>Tính thuế kèm theo</span>
                  </span>
                }
              />

              <Button
                variant="primary"
                size="lg"
                loading={loading}
                onClick={() => {
                  setTriageAnswers({});
                  setCurrentTriageIndex(0);
                  runConsultation({});
                }}
                icon={<Send className="w-4 h-4" />}
              >
                {loading ? 'Đang phân tích câu hỏi...' : 'Gửi câu hỏi'}
              </Button>
            </div>

            {includeAutoTaxCalc && (
              <div className="pt-4 border-t border-border space-y-4">
                <div className="space-y-1">
                  <div className="text-base font-bold text-text-primary">
                    Số liệu tính thuế kèm theo ({formatAudienceLabel(activeAudience)})
                  </div>
                  <div className="text-sm text-text-secondary">
                    Nếu chưa có đủ số liệu bắt buộc, hệ thống chỉ giải đáp quy định mà không tính ra
                    số tiền thuế.
                  </div>
                </div>

                {activeAudience === 'SME' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <MoneyInput
                      label="Doanh thu chưa gồm thuế GTGT (VNĐ) *"
                      value={smeRevInput}
                      onChange={(raw) => setSmeRevInput(raw)}
                      placeholder="Nhập doanh thu chưa thuế..."
                    />
                    <MoneyInput
                      label="Chi phí hợp lý được trừ khi tính thuế TNDN (VNĐ) *"
                      value={smeDeductibleInput}
                      onChange={(raw) => setSmeDeductibleInput(raw)}
                      placeholder="Nhập chi phí được trừ..."
                    />
                    <MoneyInput
                      label="Thuế GTGT đầu vào được khấu trừ (VNĐ)"
                      value={smeInputVatInput}
                      onChange={(raw) => setSmeInputVatInput(raw)}
                      placeholder="Nhập thuế GTGT đầu vào (nếu có)..."
                    />
                    <MoneyInput
                      label="Chi phí không được trừ (VNĐ)"
                      value={smeNonDeductibleInput}
                      onChange={(raw) => setSmeNonDeductibleInput(raw)}
                      placeholder="Nhập chi phí không hợp lệ (nếu có)..."
                    />
                    <div className="md:col-span-2">
                      <Checkbox
                        id="ai-sme-vat8"
                        checked={smeVat8Input}
                        onChange={(e) => setSmeVat8Input(e.target.checked)}
                        label="Hàng hóa, dịch vụ thuộc diện giảm 2% thuế suất thuế GTGT (áp dụng mức 8% nếu còn hiệu lực tại ngày giao dịch)"
                      />
                    </div>
                  </div>
                )}

                {activeAudience === 'HKD' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <MoneyInput
                      label="Tổng doanh thu trong năm dương lịch (VNĐ) *"
                      value={hkdRevInput}
                      onChange={(raw) => setHkdRevInput(raw)}
                      placeholder="Nhập doanh thu năm của hộ kinh doanh..."
                    />
                    <Select
                      label="Nhóm ngành nghề kinh doanh (Thông tư 40/2021/TT-BTC) *"
                      value={hkdSectorInput}
                      onChange={(e) => setHkdSectorInput(e.target.value)}
                      options={[
                        { value: '', label: '-- Chọn nhóm ngành nghề --' },
                        {
                          value: 'DISTRIBUTION_GOODS',
                          label: 'Phân phối, cung cấp hàng hóa (GTGT 1% + TNCN 0.5% = 1.5%)',
                        },
                        {
                          value: 'SERVICES_NO_MATERIAL',
                          label:
                            'Dịch vụ, xây dựng không bao thầu nguyên vật liệu (GTGT 5% + TNCN 2% = 7%)',
                        },
                        {
                          value: 'PRODUCTION_TRANSPORT',
                          label:
                            'Sản xuất, vận tải, dịch vụ gắn với hàng hóa (GTGT 3% + TNCN 1.5% = 4.5%)',
                        },
                        {
                          value: 'OTHER_ACTIVITIES',
                          label: 'Hoạt động kinh doanh khác (GTGT 2% + TNCN 1% = 3%)',
                        },
                      ]}
                    />
                  </div>
                )}

                {activeAudience === 'INDIVIDUAL' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <MoneyInput
                      label="Thu nhập tiền lương, tiền công/tháng (VNĐ)"
                      value={pitSalaryInput}
                      onChange={(raw) => setPitSalaryInput(raw)}
                      placeholder="Nhập thu nhập tiền lương tháng..."
                    />
                    <MoneyInput
                      label="Bảo hiểm bắt buộc trừ vào lương/tháng (VNĐ)"
                      value={pitInsuranceInput}
                      onChange={(raw) => setPitInsuranceInput(raw)}
                      placeholder="Nhập tiền bảo hiểm bắt buộc..."
                    />
                    <Input
                      label="Số người phụ thuộc đã đăng ký"
                      type="number"
                      min="0"
                      value={pitDependentsInput}
                      onChange={(e) => setPitDependentsInput(e.target.value)}
                      placeholder="Nhập số người phụ thuộc..."
                    />
                    <MoneyInput
                      label="Thu nhập vãng lai / hợp đồng dịch vụ dưới 3 tháng (VNĐ)"
                      value={pitFreelanceInput}
                      onChange={(raw) => setPitFreelanceInput(raw)}
                      placeholder="Nhập thu nhập vãng lai (nếu có)..."
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {errorMsg && (
            <Alert
              variant="danger"
              action={
                question.trim() ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={loading}
                    onClick={() => runConsultation()}
                    icon={<RotateCcw className="w-4 h-4" />}
                  >
                    Thử lại
                  </Button>
                ) : undefined
              }
            >
              {errorMsg}
            </Alert>
          )}
        </div>
      </Card>

      {/* 2. Tiến trình thật StepProgress + nút Hủy + cảnh báo chờ >30 giây (D2) */}
      {loading && (
        <Card>
          <StepProgress
            steps={progressSteps}
            onCancel={handleCancelConsultation}
            slowNotice={slowWaitNotice}
          />
        </Card>
      )}

      {/* 3. Câu hỏi làm rõ hiện từng câu */}
      {!loading &&
        orchestratorResult &&
        orchestratorResult.stateReached === 'NEEDS_TRIAGE' &&
        activeTriageQuestion && (
          <Card>
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-border">
                <div className="flex items-start gap-3">
                  <HelpCircle
                    className="w-6 h-6 text-warning shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div>
                    <h2 className="text-lg font-bold text-text-primary font-display">
                      {TERM_LABELS.diagnosticTriage}
                    </h2>
                    <p className="text-sm text-text-secondary mt-0.5">
                      Vui lòng chọn từng thông tin dưới đây để hệ thống áp dụng đúng quy định cho bạn.
                    </p>
                  </div>
                </div>
                <Badge tone="neutral">
                  Câu {currentTriageIndex + 1} / {triageList.length}
                </Badge>
              </div>

              <div className="space-y-3">
                <div className="text-base font-bold text-text-primary">
                  {activeTriageQuestion.questionText}
                </div>
                <div className="space-y-2.5">
                  {activeTriageQuestion.options.map((opt: string) => {
                    const isSelected = triageAnswers[activeTriageQuestion.fieldKey] === opt;
                    return (
                      <Button
                        key={opt}
                        variant={isSelected ? 'primary' : 'outline'}
                        fullWidth
                        onClick={() => {
                          setTriageAnswers((prev) => ({
                            ...prev,
                            [activeTriageQuestion.fieldKey]: opt,
                          }));
                          if (currentTriageIndex < triageList.length - 1) {
                            setCurrentTriageIndex((idx) => idx + 1);
                          }
                        }}
                        className="!min-h-[52px] !py-3 !px-4 !justify-between !whitespace-normal text-left text-base"
                        iconRight={isSelected ? <CheckCircle2 className="w-5 h-5" /> : undefined}
                      >
                        {opt}
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border">
                <div>
                  {currentTriageIndex > 0 && (
                    <Button
                      variant="ghost"
                      onClick={() => setCurrentTriageIndex((idx) => Math.max(0, idx - 1))}
                      icon={<ChevronLeft className="w-4 h-4" />}
                    >
                      Câu hỏi trước
                    </Button>
                  )}
                </div>

                <Button
                  variant="primary"
                  disabled={!allTriageQuestionsAnswered || loading}
                  onClick={() => runConsultation(triageAnswers)}
                >
                  Tiếp tục nhận câu trả lời
                </Button>
              </div>
            </div>
          </Card>
        )}

      {/* 4. Khung câu trả lời + Thẻ ghim "Tóm tắt gửi chuyên gia" (D2) */}
      {!loading &&
        orchestratorResult &&
        orchestratorResult.stateReached !== 'NEEDS_TRIAGE' && (
          <div
            className={
              showStickyContextCard
                ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'
                : 'space-y-5'
            }
          >
            {/* Cột chính: Câu trả lời & Căn cứ pháp lý & Nhật ký xử lý */}
            <div className={showStickyContextCard ? 'lg:col-span-8 space-y-5 min-w-0' : 'space-y-5'}>
              <Card>
                <div className="space-y-6">
                  <div className="p-4 rounded-md bg-surface-muted border border-border space-y-1">
                    <div className="text-sm font-semibold text-text-secondary">Câu hỏi của bạn:</div>
                    <p className="text-base font-medium text-text-primary leading-relaxed">
                      {question}
                    </p>
                  </div>

                  {/* Nội dung câu trả lời pháp lý (chữ >= 0.875rem, thân 1rem) */}
                  <div className="space-y-3 text-base text-text-primary leading-relaxed">
                    <ReactMarkdown
                      components={{
                        h1: ({ children }) => (
                          <h3 className="text-lg font-bold text-text-primary mt-4 first:mt-0 mb-2">
                            {children}
                          </h3>
                        ),
                        h2: ({ children }) => (
                          <h3 className="text-lg font-bold text-text-primary mt-4 first:mt-0 mb-2">
                            {children}
                          </h3>
                        ),
                        h3: ({ children }) => (
                          <h3 className="text-lg font-bold text-text-primary mt-4 first:mt-0 mb-2 pb-1.5 border-b border-border">
                            {children}
                          </h3>
                        ),
                        h4: ({ children }) => (
                          <h4 className="text-base font-bold text-primary-text mt-3 mb-1">
                            {children}
                          </h4>
                        ),
                        p: ({ children }) => (
                          <p className="text-base text-text-primary mb-2 leading-relaxed">
                            {children}
                          </p>
                        ),
                        ul: ({ children }) => (
                          <ul className="list-disc pl-5 space-y-1.5 text-base text-text-primary mb-3">
                            {children}
                          </ul>
                        ),
                        ol: ({ children }) => (
                          <ol className="list-decimal pl-5 space-y-1.5 text-base text-text-primary mb-3">
                            {children}
                          </ol>
                        ),
                        li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                        strong: ({ children }) => (
                          <strong className="font-bold text-text-primary">{children}</strong>
                        ),
                        blockquote: ({ children }) => (
                          <blockquote className="p-3.5 my-2 text-sm text-text-secondary bg-surface-muted border border-border rounded-md">
                            {children}
                          </blockquote>
                        ),
                        code: ({ children }) => (
                          <code className="px-1.5 py-0.5 text-sm font-mono bg-surface-muted text-text-primary rounded-sm">
                            {children}
                          </code>
                        ),
                      }}
                    >
                      {orchestratorResult.finalAnswerMarkdown || ''}
                    </ReactMarkdown>
                  </div>

                  {/* Mục 4: Căn cứ pháp lý thu gọn */}
                  <div className="border border-border rounded-md overflow-hidden bg-surface-muted/40">
                    <Button
                      variant="ghost"
                      fullWidth
                      onClick={() => setIsLegalBasisOpen((prev) => !prev)}
                      aria-expanded={isLegalBasisOpen}
                      className="!justify-between !rounded-none !px-4 !py-3 text-base text-text-primary"
                      icon={<Scale className="w-4 h-4 text-primary" />}
                      iconRight={
                        <ChevronDown
                          className={`w-4 h-4 text-text-secondary transition-transform duration-150 ${
                            isLegalBasisOpen ? 'rotate-180' : ''
                          }`}
                        />
                      }
                    >
                      Căn cứ pháp lý ({orchestratorResult.citations?.length || 0} nguồn liên quan)
                    </Button>

                    {isLegalBasisOpen && (
                      <div className="px-4 pb-4 pt-2 border-t border-border bg-surface divide-y divide-border">
                        {orchestratorResult.citations?.map((c: any, idx: number) => (
                          <div key={idx} className="py-3 first:pt-1 last:pb-1 space-y-1 text-sm">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="font-bold text-text-primary flex items-start gap-2">
                                {c.sourceVault === 'VAULT_4_HANDBOOK' ? (
                                  <BookOpen
                                    className="w-4 h-4 text-primary shrink-0 mt-0.5"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Scale
                                    className="w-4 h-4 text-primary shrink-0 mt-0.5"
                                    aria-hidden="true"
                                  />
                                )}
                                <span>
                                  {c.title}{' '}
                                  {c.docNumber ? (
                                    <span className="font-mono text-text-secondary">
                                      ({c.docNumber})
                                    </span>
                                  ) : null}
                                </span>
                              </div>
                              <Badge
                                tone={
                                  c.status === 'NEEDS_REVIEW' || c.status === 'AMENDED'
                                    ? 'warning'
                                    : c.status === 'EXPIRED'
                                    ? 'danger'
                                    : 'success'
                                }
                              >
                                {formatDocStatusLabel(c.status)}
                              </Badge>
                            </div>
                            <div className="text-text-secondary pl-6">
                              {c.articleClause ? `${c.articleClause} · ` : ''}
                              Hiệu lực từ: {c.effectiveFrom || 'Hiện hành'}
                              {c.effectiveTo ? ` đến ${c.effectiveTo}` : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </Card>

              {/* Nhật ký 5 bước nằm trong mục thu gọn */}
              <div className="bg-surface border border-border rounded-lg overflow-hidden shadow-level-1">
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => setIsProcessLogOpen((prev) => !prev)}
                  aria-expanded={isProcessLogOpen}
                  className="!justify-between !rounded-none !px-5 !py-3.5 text-text-secondary hover:text-text-primary"
                  icon={<Lock className="w-4 h-4 text-primary" />}
                  iconRight={
                    <ChevronDown
                      className={`w-4 h-4 text-text-secondary transition-transform duration-150 ${
                        isProcessLogOpen ? 'rotate-180' : ''
                      }`}
                    />
                  }
                >
                  Xem cách hệ thống xử lý
                </Button>

                {isProcessLogOpen && (
                  <div className="p-5 border-t border-border space-y-4 bg-surface-muted/40">
                    <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                      {orchestratorResult.stateMachineLogs?.map((st: any) => (
                        <div
                          key={st.stepOrder}
                          className="p-3 rounded-md bg-surface border border-border space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                            <span className="font-semibold text-text-secondary">
                              Bước {st.stepOrder}
                            </span>
                            <Badge
                              tone={
                                st.status === 'WARNING' || st.status === 'ACTION_REQUIRED'
                                  ? 'warning'
                                  : 'primary'
                              }
                            >
                              {formatStepStatusLabel(st.status)}
                            </Badge>
                          </div>
                          <div className="text-sm font-bold text-text-primary">{st.stateName}</div>
                          <p className="text-sm text-text-secondary leading-relaxed">{st.detail}</p>
                        </div>
                      ))}
                    </div>

                    <div className="p-3.5 rounded-md bg-surface border border-border space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="font-bold text-text-primary">
                          {TERM_LABELS.piiMasking} (đã ẩn{' '}
                          {orchestratorResult.piiMaskingReport?.maskedCount || 0} thông tin định
                          danh)
                        </span>
                        <Badge tone="accent">{TERM_LABELS.piiMasking}</Badge>
                      </div>
                      <p className="text-sm text-text-secondary leading-relaxed">
                        &ldquo;{orchestratorResult.piiMaskingReport?.maskedText}&rdquo;
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Cột phải (sticky trên desktop >=1024px): Khối "Tóm tắt gửi chuyên gia" (D2) */}
            {showStickyContextCard && (
              <aside
                aria-label={TERM_LABELS.contextCard}
                className="lg:col-span-4 lg:sticky lg:top-20 self-start space-y-4"
              >
                <div
                  className={`rounded-lg border p-5 space-y-4 shadow-level-2 ${
                    isHighRisk
                      ? 'border-warning-border bg-warning-soft'
                      : 'border-border bg-surface'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {isHighRisk ? (
                      <ShieldAlert
                        className="w-5 h-5 text-warning shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    ) : (
                      <PhoneCall
                        className="w-5 h-5 text-primary shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    )}
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-base font-bold text-text-primary font-display">
                        {TERM_LABELS.contextCard}
                      </h3>
                      <p className="text-sm text-text-secondary leading-relaxed">
                        {isHighRisk
                          ? `${TERM_LABELS.guardrail}: Tình huống có rủi ro cao cần ${formatRoutingTierLabel(
                              contextCard.recommendedRoutingTier
                            ).toLowerCase()} thẩm định.`
                          : `Bạn có thể gửi tóm tắt vụ việc này sang ${formatRoutingTierLabel(
                              contextCard.recommendedRoutingTier
                            ).toLowerCase()} để được rà soát chứng từ trực tiếp.`}
                      </p>
                    </div>
                  </div>

                  {isHighRisk && orchestratorResult.guardrailStatus?.reasons?.length > 0 && (
                    <ul className="list-disc pl-5 text-sm text-warning-text space-y-1">
                      {orchestratorResult.guardrailStatus.reasons.map(
                        (reason: string, idx: number) => (
                          <li key={idx}>{reason}</li>
                        )
                      )}
                    </ul>
                  )}

                  <div className="p-3 rounded-md bg-surface border border-border text-sm space-y-1.5">
                    <div className="text-text-secondary">
                      Mã hồ sơ tóm tắt:{' '}
                      <span className="font-mono font-semibold text-text-primary">
                        {contextCard.cardId}
                      </span>
                    </div>
                    <div className="text-text-secondary">
                      Bộ phận đề xuất:{' '}
                      <strong className="text-text-primary">
                        {formatRoutingTierLabel(contextCard.recommendedRoutingTier)}
                      </strong>
                    </div>
                    {contextCard.taxCalculationSummary && (
                      <div className="text-text-secondary">
                        Số thuế tạm tính:{' '}
                        <strong className="text-primary-text tabular-nums">
                          {contextCard.taxCalculationSummary}
                        </strong>
                      </div>
                    )}
                  </div>

                  {submittedTicket ? (
                    <div className="p-4 rounded-md bg-surface border border-success-border space-y-3">
                      <div className="flex items-start gap-2 text-sm font-bold text-success-text">
                        <CheckCircle2
                          className="w-5 h-5 text-success shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>
                          Đã gửi yêu cầu thành công — Mã phiếu:{' '}
                          <span className="font-mono text-text-primary">
                            {submittedTicket.ticketCode}
                          </span>
                        </span>
                      </div>
                      <p className="text-sm text-text-secondary">
                        Hệ thống đã khóa gửi lại cho phiên này để tránh tạo trùng phiếu.
                      </p>
                      <Button
                        variant="accent"
                        fullWidth
                        onClick={handleNavigateToTickets}
                        iconRight={<ExternalLink className="w-4 h-4" />}
                      >
                        Xem phiếu {submittedTicket.ticketCode}
                      </Button>
                    </div>
                  ) : (
                    <div className="p-4 rounded-md bg-surface border border-border space-y-3">
                      <Input
                        label="Số điện thoại liên hệ của bạn *"
                        type="tel"
                        value={customerPhone}
                        onChange={(e) => {
                          setCustomerPhone(e.target.value);
                          if (phoneError) setPhoneError(null);
                        }}
                        placeholder="Ví dụ: 0912345678"
                        error={phoneError}
                      />
                      <Button
                        variant={isHighRisk ? 'accent' : 'outline'}
                        fullWidth
                        loading={escalating}
                        onClick={handleEscalateToCallCenter}
                        icon={<PhoneCall className="w-4 h-4" />}
                      >
                        {escalating ? 'Đang gửi yêu cầu...' : 'Gửi cho chuyên gia'}
                      </Button>

                      <Button
                        variant="secondary"
                        fullWidth
                        onClick={() => {
                          if (hasDirectExpertCall) {
                            onOpenExpertCall?.(contextCard.maskedQuestion || question);
                          } else {
                            onRequireUpgrade?.(
                              'DIRECT_EXPERT_CALL',
                              'SPECIAL',
                              'Kết nối gọi trực tiếp chuyên gia thuế nằm trong Gói Đặc biệt. Bạn vẫn có thể gửi phiếu hỗ trợ bằng nút ở trên.'
                            );
                          }
                        }}
                        icon={<PhoneCall className="w-4 h-4" />}
                      >
                        Gọi trực tiếp chuyên gia
                      </Button>
                    </div>
                  )}
                </div>
              </aside>
            )}
          </div>
        )}
    </div>
  );
};

export default AiOrchestratorView;
