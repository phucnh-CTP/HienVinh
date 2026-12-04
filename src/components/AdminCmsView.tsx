// src/components/AdminCmsView.tsx
import React, { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  Play,
  FileText,
  FileAudio,
  Sparkles,
  RotateCcw,
} from 'lucide-react';
import { SessionUser, AuditLogItem, FlywheelJob } from '../types.ts';
import {
  TERM_LABELS,
  formatAudienceLabel,
  formatRoleLabel,
  formatDocStatusLabel,
  formatPipelineStageLabel,
  formatLegalRelationLabel,
  formatGuardrailDecisionLabel,
} from '../labels.ts';
import {
  Button,
  Input,
  Textarea,
  Select,
  Card,
  Badge,
  Alert,
  Tabs,
  EmptyState,
  Skeleton,
  Toast,
  ConfirmDialog,
  PageHeader,
  BreadcrumbItem,
} from './ui/index.ts';

const AdminMonetizationTabs = React.lazy(() =>
  import('./AdminMonetizationTabs.tsx').then((m) => ({ default: m.AdminMonetizationTabs }))
);

export type AdminViewSection =
  | 'DRAFT_CONTENT'
  | 'APPROVE_CONTENT'
  | 'LEGAL_UPDATE'
  | 'SYSTEM_ADMIN';

export interface AdminCmsViewProps {
  token: string;
  user: SessionUser;
  section?: AdminViewSection;
}

type SystemAdminSubTab =
  | 'AUDIT_TRAIL'
  | 'PHASE0_DOCS'
  | 'TAX_UNIT_TESTS'
  | 'CALL_PIPELINE_SIMULATOR'
  | 'PLANS_AND_REVENUE'
  | 'TRANSACTIONS'
  | 'ADS_MANAGER';

const SECTION_META: Record<AdminViewSection, { title: string; description: string }> = {
  DRAFT_CONTENT: {
    title: 'Soạn nội dung cẩm nang',
    description:
      'Biên soạn dự thảo cẩm nang mới từ tình huống thực tế, tự động ẩn thông tin cá nhân và gửi chuyên gia thuế phê duyệt.',
  },
  APPROVE_CONTENT: {
    title: 'Duyệt và xuất bản nội dung',
    description:
      'Rà soát bản nháp cẩm nang thực hành trước khi phê duyệt xuất bản công khai vào Kho 4.',
  },
  LEGAL_UPDATE: {
    title: 'Cập nhật hiệu lực văn bản pháp luật',
    description: `Cập nhật văn bản sửa đổi, bổ sung hoặc thay thế để hệ thống tự động truy vết và gắn nhãn "${TERM_LABELS.needsReview}" cho bài viết liên quan.`,
  },
  SYSTEM_ADMIN: {
    title: 'Quản trị hệ thống',
    description:
      'Theo dõi nhật ký tra cứu, tài liệu kiến trúc hệ thống, chạy bộ kiểm thử công thức thuế và giả lập xử lý cuộc gọi.',
  },
};

export const AdminCmsView: React.FC<AdminCmsViewProps> = ({
  token,
  user,
  section = 'SYSTEM_ADMIN',
}) => {
  const [systemSubTab, setSystemSubTab] = useState<SystemAdminSubTab>('AUDIT_TRAIL');

  const [newDocNumber, setNewDocNumber] = useState<string>('');
  const [targetNodeCode, setTargetNodeCode] = useState<string>('TT40-2021-C1-D4-K2');
  const [relationType, setRelationType] = useState<string>('AMENDS');
  const [effectiveDate, setEffectiveDate] = useState<string>('');
  const [changeSummary, setChangeSummary] = useState<string>('');
  const [cascadeResult, setCascadeResult] = useState<any>(null);

  const [newCallTranscript, setNewCallTranscript] = useState<string>('');
  const [newCallTopic, setNewCallTopic] = useState<string>('');
  const [newCallAudience, setNewCallAudience] = useState<'SME' | 'HKD' | 'INDIVIDUAL'>('SME');

  const [simCallTranscript, setSimCallTranscript] = useState<string>('');
  const [simCallTopic, setSimCallTopic] = useState<string>('');
  const [simCallAudience, setSimCallAudience] = useState<'SME' | 'HKD' | 'INDIVIDUAL'>('SME');
  const [simTicketCode, setSimTicketCode] = useState<string>('');
  const [simWeeklyCallCount, setSimWeeklyCallCount] = useState<string>('');

  const [flywheelJobs, setFlywheelJobs] = useState<FlywheelJob[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [phase0Docs, setPhase0Docs] = useState<any[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<any>(null);

  const [loadingData, setLoadingData] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastRetryAction, setLastRetryAction] = useState<(() => void) | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [pendingApproveJob, setPendingApproveJob] = useState<FlywheelJob | null>(null);
  const [isConfirmLegalUpdateOpen, setIsConfirmLegalUpdateOpen] = useState<boolean>(false);

  const [adminOnlyError, setAdminOnlyError] = useState<string | null>(null);
  const [unitTestReport, setUnitTestReport] = useState<any>(null);
  const [unitTestLoading, setUnitTestLoading] = useState<boolean>(false);
  const [unitTestError, setUnitTestError] = useState<string | null>(null);

  const loadAdminData = useCallback(async () => {
    setLoadingData(true);
    setLoadError(null);
    try {
      const fRes = await fetch('/api/v1/flywheel/jobs', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!fRes.ok) {
        const errData = await fRes.json().catch(() => ({}));
        setLoadError(errData.error || 'Không thể tải danh sách bản nháp cẩm nang.');
      } else {
        const fData = await fRes.json();
        setFlywheelJobs(fData.jobs || []);
      }

      if (section === 'SYSTEM_ADMIN') {
        const [aRes, dRes] = await Promise.all([
          fetch('/api/v1/admin/audit-logs', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/v1/docs/phase0', { headers: { Authorization: `Bearer ${token}` } }),
        ]);

        if (aRes.ok) {
          const aData = await aRes.json();
          setAuditLogs(aData.logs || []);
          setAdminOnlyError(null);
        } else if (aRes.status === 403) {
          setAuditLogs([]);
          setAdminOnlyError('Chức năng này chỉ dành cho Quản trị viên hệ thống.');
        } else {
          setLoadError('Không thể tải nhật ký tra cứu hệ thống.');
        }

        if (dRes.ok) {
          const dData = await dRes.json();
          setPhase0Docs(dData.documents || []);
          if (dData.documents?.length > 0) {
            setSelectedDoc((prev: any) => prev || dData.documents[0]);
          }
        } else if (dRes.status === 403) {
          setPhase0Docs([]);
          setAdminOnlyError('Chức năng này chỉ dành cho Quản trị viên hệ thống.');
        } else {
          setLoadError('Không thể tải hồ sơ kiến trúc hệ thống.');
        }
      }
    } catch {
      setLoadError('Không thể kết nối tới máy chủ quản trị.');
    } finally {
      setLoadingData(false);
    }
  }, [token, section]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleRunUnitTests = async () => {
    setUnitTestLoading(true);
    setUnitTestError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/v1/tax/unit-tests', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (response.ok) {
        setUnitTestReport(data);
      } else {
        setUnitTestError(data.error || 'Không thể chạy bộ kiểm thử công thức tính thuế.');
      }
    } catch {
      setUnitTestError('Không thể kết nối tới máy chủ để chạy kiểm thử công thức.');
    } finally {
      setUnitTestLoading(false);
    }
  };

  const executeProcessCallJob = async (payload: {
    audience: 'SME' | 'HKD' | 'INDIVIDUAL';
    topicCluster: string;
    rawTranscript: string;
    weeklyCallCount: number;
    ticketCode: string;
  }) => {
    setActionLoading(true);
    setActionError(null);
    setNotice(null);
    setLastRetryAction(() => () => executeProcessCallJob(payload));
    try {
      const res = await fetch('/api/v1/flywheel/process-call', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok) {
        setNotice(
          `Đã tạo bản nháp cẩm nang [${data.job.jobCode}] cho đối tượng "${formatAudienceLabel(
            payload.audience
          )}" (đã ẩn ${data.piiReport.maskedCount} thông tin cá nhân) để chuyển chuyên gia thuế phê duyệt.`
        );
        loadAdminData();
      } else {
        setActionError(data.error || 'Không thể tạo bản nháp cẩm nang.');
      }
    } catch {
      setActionError('Không thể kết nối tới máy chủ để tạo bản nháp cẩm nang.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleCreateDraftFromEditorForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!newCallTopic.trim() || !newCallTranscript.trim()) {
      setActionError(
        'Vui lòng nhập đầy đủ tiêu đề chủ đề và nội dung tình huống trước khi tạo bản nháp.'
      );
      return;
    }
    await executeProcessCallJob({
      audience: newCallAudience,
      topicCluster: newCallTopic.trim(),
      rawTranscript: newCallTranscript.trim(),
      weeklyCallCount: 1,
      ticketCode: 'SOAN-NOI-DUNG',
    });
  };

  const handleRunSimulatorPipeline = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!simCallTopic.trim() || !simCallTranscript.trim()) {
      setActionError('Vui lòng nhập chủ đề và nội dung bản ghi cuộc gọi để chạy giả lập.');
      return;
    }
    const parsedCount = Number(simWeeklyCallCount.replace(/[^\d]/g, ''));
    await executeProcessCallJob({
      audience: simCallAudience,
      topicCluster: simCallTopic.trim(),
      rawTranscript: simCallTranscript.trim(),
      weeklyCallCount: Number.isNaN(parsedCount) || parsedCount <= 0 ? 1 : parsedCount,
      ticketCode: simTicketCode.trim() || 'SIM-CALL',
    });
  };

  const handleRequestLegalGraphChange = (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!newDocNumber.trim() || !effectiveDate.trim() || !changeSummary.trim()) {
      setActionError(
        'Vui lòng nhập đầy đủ số hiệu văn bản mới, ngày bắt đầu có hiệu lực và tóm tắt nội dung thay đổi.'
      );
      return;
    }
    setIsConfirmLegalUpdateOpen(true);
  };

  const executeLegalGraphChange = async () => {
    setIsConfirmLegalUpdateOpen(false);
    setActionLoading(true);
    setActionError(null);
    setNotice(null);
    setLastRetryAction(() => () => executeLegalGraphChange());
    try {
      const res = await fetch('/api/v1/legal-graph/trigger-change', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          newDocNumber: newDocNumber.trim(),
          newDocTitle: newDocNumber.trim(),
          targetNodeCode,
          relationType,
          effectiveDate,
          changeSummary: changeSummary.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setCascadeResult(data);
        setNotice(
          `Đã tự động truy vết và gắn nhãn "${TERM_LABELS.needsReview}" cho ${
            data.affectedHandbooks?.length || 0
          } bài cẩm nang (Kho 4) và ${data.affectedQaRecords?.length || 0} bản ghi hỏi đáp (Kho 3).`
        );
        loadAdminData();
      } else {
        setActionError(data.error || 'Không thể cập nhật hiệu lực văn bản.');
      }
    } catch {
      setActionError('Không thể kết nối tới máy chủ để cập nhật hiệu lực văn bản.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleApproveFlywheelJob = async (jobCode: string) => {
    setPendingApproveJob(null);
    setActionLoading(true);
    setActionError(null);
    setNotice(null);
    setLastRetryAction(() => () => handleApproveFlywheelJob(jobCode));
    try {
      const res = await fetch('/api/v1/flywheel/approve-publish', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ jobCode }),
      });
      const data = await res.json();
      if (res.ok) {
        setNotice(
          `Đã phê duyệt và xuất bản thành công bản nháp thành bài cẩm nang thực hành chính thức [${data.publishedHandbookCode}] trong Kho 4.`
        );
        loadAdminData();
      } else {
        setActionError(data.error || 'Không thể phê duyệt xuất bản.');
      }
    } catch {
      setActionError('Không thể kết nối tới máy chủ để xuất bản bài cẩm nang.');
    } finally {
      setActionLoading(false);
    }
  };

  const headerMeta = SECTION_META[section];

  // Breadcrumb 2 cấp cho chi tiết nội dung CMS (C3)
  const cmsBreadcrumb: BreadcrumbItem[] | undefined =
    section === 'SYSTEM_ADMIN' && systemSubTab === 'PHASE0_DOCS' && selectedDoc
      ? [
          { label: 'Quản trị hệ thống', onClick: () => setSystemSubTab('AUDIT_TRAIL') },
          { label: 'Hồ sơ kiến trúc hệ thống', onClick: () => setSelectedDoc(null) },
          { label: selectedDoc.title },
        ]
      : section === 'DRAFT_CONTENT' ||
        section === 'APPROVE_CONTENT' ||
        section === 'LEGAL_UPDATE'
      ? [{ label: 'Quản trị nội dung' }, { label: headerMeta.title }]
      : undefined;

  return (
    <div className="max-w-6xl mx-auto space-y-[var(--density-section-gap)] min-w-0">
      <Toast message={notice} variant="success" onClose={() => setNotice(null)} />

      {/* Yêu cầu D6: Mỗi mục menu có PageHeader và tiêu đề H1 riêng biệt */}
      <PageHeader
        title={headerMeta.title}
        description={headerMeta.description}
        breadcrumb={cmsBreadcrumb}
        action={
          <Badge tone="neutral">{formatRoleLabel(user.role)}</Badge>
        }
      />

      <ConfirmDialog
        open={Boolean(pendingApproveJob)}
        title="Xác nhận phê duyệt và xuất bản bài cẩm nang"
        description={
          pendingApproveJob
            ? `Bạn sắp xuất bản bản nháp [${pendingApproveJob.jobCode}] ("${pendingApproveJob.topicCluster}"). Hệ quả: Bài cẩm nang này sẽ hiển thị công khai ngay lập tức trong Kho 4 - Cẩm nang thực hành cho mọi người dùng thuộc nhóm "${formatAudienceLabel(
                pendingApproveJob.audience
              )}" và được hệ thống dùng làm nguồn trích dẫn chính thức khi trả lời hỏi đáp thuế.`
            : ''
        }
        confirmLabel="Xác nhận xuất bản công khai"
        cancelLabel="Hủy bỏ"
        loading={actionLoading}
        onConfirm={() => {
          if (pendingApproveJob) {
            handleApproveFlywheelJob(pendingApproveJob.jobCode);
          }
        }}
        onCancel={() => setPendingApproveJob(null)}
      />

      <ConfirmDialog
        open={isConfirmLegalUpdateOpen}
        title="Xác nhận cập nhật hiệu lực văn bản pháp luật"
        description={`Bạn sắp áp dụng văn bản "${newDocNumber}" (${formatLegalRelationLabel(
          relationType
        ).toLowerCase()}) lên điều khoản gốc [${targetNodeCode}] từ ngày ${effectiveDate}. Hệ quả: Điều khoản gốc trong Kho 1 sẽ chuyển sang trạng thái hiệu lực mới, đồng thời hệ thống sẽ tự động gắn nhãn "${
          TERM_LABELS.needsReview
        }" lên toàn bộ bài cẩm nang thực hành (Kho 4) và lịch sử hỏi đáp (Kho 3) có viện dẫn điều khoản này để cảnh báo người dùng và chờ biên tập lại.`}
        confirmLabel="Xác nhận cập nhật hiệu lực"
        cancelLabel="Hủy bỏ"
        loading={actionLoading}
        onConfirm={executeLegalGraphChange}
        onCancel={() => setIsConfirmLegalUpdateOpen(false)}
      />

      {loadError && (
        <Alert
          variant="danger"
          title="Không thể tải dữ liệu quản trị"
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={loadAdminData}
              icon={<RotateCcw className="w-4 h-4" />}
            >
              Thử lại
            </Button>
          }
        >
          {loadError}
        </Alert>
      )}

      {actionError && (
        <Alert
          variant="danger"
          title="Thao tác chưa hoàn tất"
          action={
            lastRetryAction ? (
              <Button
                variant="outline"
                size="sm"
                disabled={actionLoading}
                onClick={() => lastRetryAction()}
                icon={<RotateCcw className="w-4 h-4" />}
              >
                Thử lại
              </Button>
            ) : undefined
          }
        >
          {actionError}
        </Alert>
      )}

      {/* 1. MÀN HÌNH SOẠN NỘI DUNG (EDITOR / ADMIN) */}
      {section === 'DRAFT_CONTENT' && (
        <Card
          title="Khởi tạo bản nháp cẩm nang mới"
          subtitle="Nhập tiêu đề và nội dung tình huống thực tế để hệ thống tự động ẩn thông tin cá nhân"
        >
          <div className="space-y-6">
            <form
              onSubmit={handleCreateDraftFromEditorForm}
              className="grid grid-cols-1 md:grid-cols-3 gap-4"
            >
              <div className="md:col-span-2">
                <Input
                  id="editor-draft-topic"
                  label="Tiêu đề chủ đề cẩm nang cần biên soạn *"
                  type="text"
                  value={newCallTopic}
                  onChange={(e) => setNewCallTopic(e.target.value)}
                  placeholder="Nhập tiêu đề bài cẩm nang cần soạn..."
                />
              </div>
              <Select
                id="editor-draft-audience"
                label="Đối tượng áp dụng cẩm nang"
                value={newCallAudience}
                onChange={(e) => setNewCallAudience(e.target.value as any)}
                options={[
                  { value: 'SME', label: 'Doanh nghiệp vừa và nhỏ' },
                  { value: 'HKD', label: 'Hộ kinh doanh' },
                  { value: 'INDIVIDUAL', label: 'Cá nhân nộp thuế thu nhập cá nhân' },
                ]}
              />
              <div className="md:col-span-3">
                <Textarea
                  id="raw-call-transcript"
                  label="Nội dung tình huống thực tế (hệ thống tự động ẩn mã số thuế, số điện thoại và tên riêng) *"
                  rows={3}
                  value={newCallTranscript}
                  onChange={(e) => setNewCallTranscript(e.target.value)}
                  placeholder="Nhập câu hỏi thực tế và hướng dẫn xử lý để hệ thống ẩn thông tin cá nhân và tạo bản nháp..."
                />
              </div>
              <div className="md:col-span-3 flex justify-end">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={actionLoading}
                  icon={<Sparkles className="w-4 h-4" />}
                >
                  {actionLoading
                    ? 'Đang ẩn thông tin & tạo bản nháp...'
                    : 'Ẩn thông tin cá nhân & tạo bản nháp cẩm nang'}
                </Button>
              </div>
            </form>

            <div className="pt-4 border-t border-border space-y-3">
              <h3 className="text-base font-bold text-text-primary">
                Danh sách bản nháp đã khởi tạo ({flywheelJobs.length})
              </h3>
              {loadingData ? (
                <Skeleton lines={3} />
              ) : flywheelJobs.length === 0 ? (
                <EmptyState
                  title="Chưa có bản nháp cẩm nang nào"
                  description="Hãy nhập tiêu đề và tình huống ở biểu mẫu phía trên để tạo bản nháp đầu tiên."
                />
              ) : (
                <div className="divide-y divide-border">
                  {flywheelJobs.map((job) => (
                    <div key={job.jobCode} className="py-3.5 first:pt-0 last:pb-0 text-sm space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-text-primary flex items-center gap-2">
                          <FileAudio
                            className="w-4 h-4 text-primary shrink-0"
                            aria-hidden="true"
                          />
                          <span>
                            [<span className="font-mono">{job.jobCode}</span>] Đối tượng:{' '}
                            {formatAudienceLabel(job.audience)} · Chủ đề: {job.topicCluster}
                          </span>
                        </span>
                        <Badge
                          tone={
                            job.pipelineStage === 'EXPERT_APPROVED_PUBLISHED'
                              ? 'success'
                              : 'primary'
                          }
                        >
                          {formatPipelineStageLabel(job.pipelineStage)}
                        </Badge>
                      </div>
                      <div className="text-sm text-text-secondary break-words">
                        <strong className="text-text-primary">
                          Nội dung ({TERM_LABELS.piiMasking.toLowerCase()}):
                        </strong>{' '}
                        {job.piiMaskedTranscript}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* 2. MÀN HÌNH DUYỆT NỘI DUNG (EXPERT / ADMIN) */}
      {section === 'APPROVE_CONTENT' && (
        <Card
          title={`Danh sách bản nháp chờ duyệt (${flywheelJobs.length})`}
          subtitle="Chỉ xuất bản bản nháp ra Kho 4 sau khi được Chuyên gia thuế hoặc Quản trị viên phê duyệt"
        >
          {loadingData ? (
            <Skeleton lines={4} />
          ) : flywheelJobs.length === 0 ? (
            <EmptyState
              title="Chưa có bản nháp cẩm nang nào chờ duyệt"
              description="Các bản nháp do biên tập viên khởi tạo từ tình huống tư vấn sẽ hiển thị tại đây."
            />
          ) : (
            <div className="divide-y divide-border">
              {flywheelJobs.map((job, idx) => {
                let draft: any = {};
                try {
                  draft = JSON.parse(job.aiHandbookDraftJson);
                } catch {
                  draft = {};
                }
                const isFirstUnpublished =
                  job.pipelineStage !== 'EXPERT_APPROVED_PUBLISHED' &&
                  flywheelJobs.findIndex(
                    (j) => j.pipelineStage !== 'EXPERT_APPROVED_PUBLISHED'
                  ) === idx;

                return (
                  <div key={job.jobCode} className="py-5 first:pt-0 last:pb-0 space-y-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-text-primary">
                        Mã hồ sơ: <span className="font-mono">{job.jobCode}</span> · Đối tượng:{' '}
                        {formatAudienceLabel(job.audience)} · Tần suất hỏi:{' '}
                        <span className="tabular-nums">{job.weeklyCallCount}</span> cuộc gọi/tuần
                      </span>
                      <Badge
                        tone={
                          job.pipelineStage === 'EXPERT_APPROVED_PUBLISHED'
                            ? 'success'
                            : 'warning'
                        }
                      >
                        {formatPipelineStageLabel(job.pipelineStage)}
                      </Badge>
                    </div>
                    <div className="text-lg font-bold text-text-primary">
                      Dự thảo: {draft.title || job.topicCluster}
                    </div>
                    <div className="p-4 bg-surface-muted border border-border rounded-md text-base text-text-primary whitespace-pre-line leading-relaxed break-words">
                      {draft.stepByStepGuide}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <span className="text-text-secondary">
                        Biên tập sơ bộ: {job.editorReviewer || 'Biên tập viên'} · Phê duyệt:{' '}
                        {job.expertApprover || 'Đang chờ chuyên gia thuế duyệt'}
                      </span>
                      {job.pipelineStage !== 'EXPERT_APPROVED_PUBLISHED' ? (
                        <Button
                          variant={isFirstUnpublished ? 'primary' : 'outline'}
                          disabled={actionLoading}
                          onClick={() => setPendingApproveJob(job)}
                          icon={<CheckCircle2 className="w-4 h-4" />}
                        >
                          Phê duyệt & xuất bản vào Kho 4
                        </Button>
                      ) : (
                        <Badge tone="success">
                          Đã xuất bản (<span className="font-mono">{job.publishedHandbookCode}</span>)
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* 3. MÀN HÌNH CẬP NHẬT LUẬT (EDITOR / ADMIN) */}
      {section === 'LEGAL_UPDATE' && (
        <Card
          title="Thông tin văn bản pháp luật mới ban hành"
          subtitle="Điền thông tin văn bản sửa đổi/thay thế và điều khoản chịu tác động trong Kho 1"
        >
          <div className="space-y-6">
            <form
              onSubmit={handleRequestLegalGraphChange}
              className="grid grid-cols-1 md:grid-cols-2 gap-4"
            >
              <Input
                id="legal-new-doc-number"
                label="Số hiệu và tên văn bản pháp luật mới ban hành *"
                type="text"
                value={newDocNumber}
                onChange={(e) => setNewDocNumber(e.target.value)}
                placeholder="Nhập số hiệu và tên văn bản mới..."
              />

              <Select
                id="legal-target-node"
                label="Điều khoản văn bản cũ bị tác động (trong Kho 1)"
                value={targetNodeCode}
                onChange={(e) => setTargetNodeCode(e.target.value)}
                options={[
                  {
                    value: 'TT40-2021-C1-D4-K2',
                    label: 'TT40-2021-C1-D4-K2 (Ngưỡng doanh thu miễn thuế hộ kinh doanh)',
                  },
                  {
                    value: 'TT96-2015-D4-CP-THUE-TNDN',
                    label:
                      'TT96-2015-D4-CP-THUE-TNDN (Điều kiện chi phí được trừ & thanh toán không dùng tiền mặt)',
                  },
                  {
                    value: 'ND72-2024-D1-GIAM-GTGT-8',
                    label: 'ND72-2024-D1-GIAM-GTGT-8 (Chính sách giảm thuế suất GTGT xuống 8%)',
                  },
                ]}
              />

              <Select
                id="legal-relation-type"
                label="Loại tác động hiệu lực"
                value={relationType}
                onChange={(e) => setRelationType(e.target.value)}
                options={[
                  { value: 'AMENDS', label: formatLegalRelationLabel('AMENDS') },
                  { value: 'REPLACES', label: formatLegalRelationLabel('REPLACES') },
                  { value: 'SUPERSEDES', label: formatLegalRelationLabel('SUPERSEDES') },
                ]}
              />

              <Input
                id="legal-effective-date"
                label="Ngày bắt đầu có hiệu lực của quy định mới *"
                type="date"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
              />

              <div className="md:col-span-2">
                <Textarea
                  id="legal-change-summary"
                  label="Tóm tắt nội dung điều khoản thay đổi *"
                  rows={2}
                  value={changeSummary}
                  onChange={(e) => setChangeSummary(e.target.value)}
                  placeholder="Nhập tóm tắt nội dung điều khoản sửa đổi hoặc thay thế..."
                />
              </div>

              <div className="md:col-span-2 flex justify-end">
                <Button type="submit" variant="primary" size="lg" loading={actionLoading}>
                  {actionLoading
                    ? 'Đang cập nhật & rà soát...'
                    : 'Cập nhật văn bản & rà soát bài viết liên quan'}
                </Button>
              </div>
            </form>

            {cascadeResult && (
              <Alert
                variant="warning"
                title={`Kết quả rà soát: Điều khoản ${cascadeResult.updatedTargetNode} đã chuyển sang trạng thái "${formatDocStatusLabel(
                  cascadeResult.newTargetStatus
                )}"`}
              >
                <div className="space-y-2">
                  <div>
                    <strong>
                      Các bài cẩm nang thực hành (Kho 4) đã gắn nhãn &ldquo;
                      {TERM_LABELS.needsReview}&rdquo;:
                    </strong>
                    <ul className="list-disc pl-5 mt-1">
                      {cascadeResult.affectedHandbooks?.map((h: string, i: number) => (
                        <li key={i}>{h}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <strong>
                      Các bản ghi lịch sử hỏi đáp (Kho 3) đã gắn nhãn &ldquo;
                      {TERM_LABELS.needsReview}&rdquo;:
                    </strong>{' '}
                    {(cascadeResult.affectedQaRecords || []).join(', ') || 'Không có'}
                  </div>
                </div>
              </Alert>
            )}
          </div>
        </Card>
      )}

      {/* 4. MÀN HÌNH QUẢN TRỊ HỆ THỐNG (ADMIN) */}
      {section === 'SYSTEM_ADMIN' && (
        <div className="space-y-5 min-w-0">
          <Tabs<SystemAdminSubTab>
            activeId={systemSubTab}
            onChange={setSystemSubTab}
            ariaLabel="Chức năng quản trị hệ thống"
            items={[
              { id: 'AUDIT_TRAIL', label: '1. Nhật ký tra cứu', count: auditLogs.length },
              { id: 'PHASE0_DOCS', label: '2. Hồ sơ kiến trúc', count: phase0Docs.length },
              { id: 'TAX_UNIT_TESTS', label: '3. Kiểm thử công thức thuế' },
              { id: 'CALL_PIPELINE_SIMULATOR', label: '4. Giả lập xử lý cuộc gọi' },
              ...(user.role === 'ADMIN'
                ? [
                    { id: 'PLANS_AND_REVENUE' as const, label: '5. Gói dịch vụ' },
                    { id: 'TRANSACTIONS' as const, label: '6. Giao dịch' },
                    { id: 'ADS_MANAGER' as const, label: '7. Quảng cáo' },
                  ]
                : []),
            ]}
          />

          {(systemSubTab === 'PLANS_AND_REVENUE' ||
            systemSubTab === 'TRANSACTIONS' ||
            systemSubTab === 'ADS_MANAGER') &&
            user.role === 'ADMIN' && (
              <React.Suspense fallback={<Skeleton lines={6} />}>
                <AdminMonetizationTabs
                  token={token}
                  section={systemSubTab}
                  onNotify={(msg) => setNotice(msg)}
                />
              </React.Suspense>
            )}

          {systemSubTab === 'AUDIT_TRAIL' && (
            <Card
              title="Nhật ký tra cứu và tư vấn của hệ thống"
              subtitle="Lưu vết câu hỏi đã ẩn thông tin cá nhân, đối tượng áp dụng, ngày giao dịch và kết quả kiểm tra"
            >
              {loadingData ? (
                <Skeleton lines={4} />
              ) : adminOnlyError ? (
                <Alert variant="warning">{adminOnlyError}</Alert>
              ) : auditLogs.length === 0 ? (
                <EmptyState
                  title="Chưa có bản ghi nhật ký"
                  description="Các phiên tra cứu và tính thuế sẽ được ghi nhận tự động tại đây."
                />
              ) : (
                /* Yêu cầu D6: Bảng dữ liệu có hàng tiêu đề cố định khi cuộn (sticky header) */
                <div className="overflow-auto max-h-[540px] border border-border rounded-md">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 z-10 bg-surface-muted border-b border-border shadow-level-1">
                      <tr className="text-sm font-semibold text-text-secondary">
                        <th className="py-[var(--density-table-py)] px-3 whitespace-nowrap">
                          Mã nhật ký
                        </th>
                        <th className="py-[var(--density-table-py)] px-3 whitespace-nowrap">
                          Người dùng & vai trò
                        </th>
                        <th className="py-[var(--density-table-py)] px-3 whitespace-nowrap">
                          Đối tượng / Ngày giao dịch
                        </th>
                        <th className="py-[var(--density-table-py)] px-3">
                          Nội dung ({TERM_LABELS.piiMasking.toLowerCase()})
                        </th>
                        <th className="py-[var(--density-table-py)] px-3 whitespace-nowrap">
                          Căn cứ / Quy tắc thuế
                        </th>
                        <th className="py-[var(--density-table-py)] px-3 whitespace-nowrap">
                          Kết quả kiểm tra
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-sm bg-surface">
                      {auditLogs.map((log) => (
                        <tr key={log.auditCode} className="hover:bg-surface-hover">
                          <td className="py-[var(--density-table-py)] px-3 font-mono font-semibold text-text-primary whitespace-nowrap">
                            {log.auditCode}
                          </td>
                          <td className="py-[var(--density-table-py)] px-3">
                            <div className="font-medium text-text-primary">{log.userEmail}</div>
                            <div className="text-text-secondary">
                              {formatRoleLabel(log.userRole)}
                            </div>
                          </td>
                          <td className="py-[var(--density-table-py)] px-3 whitespace-nowrap">
                            <div className="font-medium text-text-primary">
                              {formatAudienceLabel(log.audienceContext)}
                            </div>
                            <div className="text-text-secondary tabular-nums">
                              {log.transactionDate}
                            </div>
                          </td>
                          <td className="py-[var(--density-table-py)] px-3 max-w-xs">
                            <div className="text-text-primary line-clamp-2">{log.rawInputMasked}</div>
                            <div className="text-text-secondary">
                              {TERM_LABELS.piiMasking}: {log.piiMaskedCount} mục
                            </div>
                          </td>
                          <td className="py-[var(--density-table-py)] px-3 text-text-secondary whitespace-nowrap">
                            <div>
                              Cẩm nang:{' '}
                              <span className="font-mono text-text-primary">
                                {log.citedHandbookVersion}
                              </span>
                            </div>
                            <div>
                              Quy tắc:{' '}
                              <span className="font-mono text-text-primary">
                                {log.taxRuleVersionUsed}
                              </span>
                            </div>
                          </td>
                          <td className="py-[var(--density-table-py)] px-3 whitespace-nowrap">
                            <Badge
                              tone={
                                log.guardrailDecision === 'BLOCKED_NAMESPACE'
                                  ? 'danger'
                                  : log.guardrailDecision === 'ESCALATED_HIGH_RISK'
                                  ? 'warning'
                                  : 'success'
                              }
                            >
                              {formatGuardrailDecisionLabel(log.guardrailDecision)}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {systemSubTab === 'PHASE0_DOCS' && (
            loadingData ? (
              <Card>
                <Skeleton lines={5} />
              </Card>
            ) : adminOnlyError ? (
              <Card>
                <Alert variant="warning">{adminOnlyError}</Alert>
              </Card>
            ) : phase0Docs.length === 0 ? (
              <Card>
                <EmptyState
                  title="Chưa có tài liệu kiến trúc hệ thống"
                  description="Danh mục hồ sơ thiết kế và nghiệm thu hiện đang trống."
                />
              </Card>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-w-0">
                <Card
                  className="lg:col-span-4 min-w-0"
                  title="Danh mục tài liệu thiết kế"
                >
                  <div className="space-y-1.5">
                    {phase0Docs.map((doc) => {
                      const isSelected = selectedDoc?.id === doc.id;
                      return (
                        <Button
                          key={doc.id}
                          variant={isSelected ? 'primary' : 'ghost'}
                          size="sm"
                          fullWidth
                          onClick={() => setSelectedDoc(doc)}
                          className="!justify-start !min-h-[40px]"
                          icon={<FileText className="w-4 h-4" />}
                        >
                          <span className="truncate">{doc.title}</span>
                        </Button>
                      );
                    })}
                  </div>
                </Card>

                {selectedDoc && (
                  <Card
                    className="lg:col-span-8 min-w-0"
                    title={selectedDoc.title}
                    subtitle={`Tệp tài liệu: /${selectedDoc.filename}`}
                  >
                    <pre className="text-sm font-mono text-text-primary whitespace-pre-wrap break-words leading-relaxed bg-surface-muted p-4 rounded-md border border-border max-h-[540px] overflow-y-auto">
                      {selectedDoc.content}
                    </pre>
                  </Card>
                )}
              </div>
            )
          )}

          {systemSubTab === 'TAX_UNIT_TESTS' && (
            <Card
              title="Kiểm thử tự động công thức tính thuế"
              subtitle="Đối chiếu các kịch bản chuẩn cho Doanh nghiệp vừa và nhỏ, Hộ kinh doanh và Cá nhân"
              headerAction={
                <div className="flex flex-wrap items-center gap-3">
                  {unitTestReport && (
                    <Badge tone="success">
                      Đạt: {unitTestReport.passedCount}/{unitTestReport.totalTests} kịch bản chuẩn
                    </Badge>
                  )}
                  <Button
                    variant="primary"
                    loading={unitTestLoading}
                    onClick={handleRunUnitTests}
                    icon={<Play className="w-4 h-4" />}
                  >
                    {unitTestLoading ? 'Đang chạy kiểm thử...' : 'Chạy bộ kiểm thử chuẩn'}
                  </Button>
                </div>
              }
            >
              <div className="space-y-4">
                {unitTestError && (
                  <Alert
                    variant="danger"
                    title="Không thể chạy bộ kiểm thử"
                    action={
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={unitTestLoading}
                        onClick={handleRunUnitTests}
                        icon={<RotateCcw className="w-4 h-4" />}
                      >
                        Thử lại
                      </Button>
                    }
                  >
                    {unitTestError}
                  </Alert>
                )}

                {unitTestLoading ? (
                  <Skeleton lines={4} />
                ) : !unitTestReport ? (
                  <EmptyState
                    title="Chưa chạy bộ kiểm thử trong phiên này"
                    description='Bấm nút "Chạy bộ kiểm thử chuẩn" ở góc trên bên phải để đối chiếu kết quả thực tế với kết quả kỳ vọng.'
                  />
                ) : (
                  <div className="overflow-auto max-h-[540px] border border-border rounded-md">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 z-10 bg-surface-muted border-b border-border shadow-level-1">
                        <tr className="text-sm font-semibold text-text-secondary">
                          <th className="py-[var(--density-table-py)] px-3 whitespace-nowrap">
                            Mã kiểm thử
                          </th>
                          <th className="py-[var(--density-table-py)] px-3">Kịch bản kiểm thử</th>
                          <th className="py-[var(--density-table-py)] px-3 text-right whitespace-nowrap">
                            Kỳ vọng (VNĐ)
                          </th>
                          <th className="py-[var(--density-table-py)] px-3 text-right whitespace-nowrap">
                            Thực tế (VNĐ)
                          </th>
                          <th className="py-[var(--density-table-py)] px-3 whitespace-nowrap">
                            Phiên bản quy tắc
                          </th>
                          <th className="py-[var(--density-table-py)] px-3 whitespace-nowrap">
                            Kết quả
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border text-sm bg-surface">
                        {unitTestReport.results.map((r: any) => (
                          <tr key={r.testId} className="hover:bg-surface-hover">
                            <td className="py-[var(--density-table-py)] px-3 font-mono font-semibold text-text-primary whitespace-nowrap">
                              {r.testId}
                            </td>
                            <td className="py-[var(--density-table-py)] px-3 text-text-primary">
                              {r.name}
                            </td>
                            <td className="py-[var(--density-table-py)] px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              {r.expectedVnd.toLocaleString('vi-VN')}
                            </td>
                            <td className="py-[var(--density-table-py)] px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                              {r.actualVnd.toLocaleString('vi-VN')}
                            </td>
                            <td className="py-[var(--density-table-py)] px-3 font-mono text-text-secondary whitespace-nowrap">
                              {r.ruleVersion}
                            </td>
                            <td className="py-[var(--density-table-py)] px-3 whitespace-nowrap">
                              {r.passed ? (
                                <Badge tone="success">Đạt</Badge>
                              ) : (
                                <Badge tone="danger">Không đạt</Badge>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </Card>
          )}

          {systemSubTab === 'CALL_PIPELINE_SIMULATOR' && (
            <Card
              title="Công cụ giả lập xử lý cuộc gọi tổng đài"
              subtitle="Kiểm thử quy trình ẩn thông tin cá nhân từ bản ghi cuộc gọi và sinh bản nháp cẩm nang thực hành"
            >
              <div className="space-y-6">
                <form
                  onSubmit={handleRunSimulatorPipeline}
                  className="grid grid-cols-1 md:grid-cols-2 gap-4"
                >
                  <Input
                    id="sim-call-topic"
                    label="Chủ đề tình huống cuộc gọi *"
                    type="text"
                    value={simCallTopic}
                    onChange={(e) => setSimCallTopic(e.target.value)}
                    placeholder="Nhập chủ đề cuộc gọi cần giả lập..."
                  />
                  <Select
                    id="sim-call-audience"
                    label="Đối tượng áp dụng"
                    value={simCallAudience}
                    onChange={(e) => setSimCallAudience(e.target.value as any)}
                    options={[
                      { value: 'SME', label: 'Doanh nghiệp vừa và nhỏ' },
                      { value: 'HKD', label: 'Hộ kinh doanh' },
                      { value: 'INDIVIDUAL', label: 'Cá nhân nộp thuế thu nhập cá nhân' },
                    ]}
                  />
                  <Input
                    id="sim-ticket-code"
                    label="Mã phiếu tham chiếu (tùy chọn)"
                    type="text"
                    monoCode
                    value={simTicketCode}
                    onChange={(e) => setSimTicketCode(e.target.value)}
                    placeholder="Ví dụ: TCK-2026-0001"
                  />
                  <Input
                    id="sim-weekly-count"
                    label="Số cuộc gọi trùng chủ đề trong tuần"
                    type="text"
                    inputMode="numeric"
                    monoCode
                    value={simWeeklyCallCount}
                    onChange={(e) => setSimWeeklyCallCount(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder="Nhập số lượng cuộc gọi..."
                  />
                  <div className="md:col-span-2">
                    <Textarea
                      id="sim-call-transcript"
                      label="Bản ghi hội thoại cuộc gọi cần ẩn thông tin cá nhân *"
                      rows={3}
                      value={simCallTranscript}
                      onChange={(e) => setSimCallTranscript(e.target.value)}
                      placeholder="Nhập nội dung cuộc gọi để kiểm thử bộ lọc ẩn mã số thuế, số điện thoại và sinh bản nháp..."
                    />
                  </div>
                  <div className="md:col-span-2 flex justify-end">
                    <Button
                      type="submit"
                      variant="primary"
                      loading={actionLoading}
                      icon={<Sparkles className="w-4 h-4" />}
                    >
                      {actionLoading ? 'Đang chạy giả lập...' : 'Chạy giả lập xử lý cuộc gọi'}
                    </Button>
                  </div>
                </form>

                <div className="pt-4 border-t border-border space-y-3">
                  <h3 className="text-base font-bold text-text-primary">
                    Kết quả các bản nháp trong hệ thống ({flywheelJobs.length})
                  </h3>
                  {loadingData ? (
                    <Skeleton lines={3} />
                  ) : flywheelJobs.length === 0 ? (
                    <EmptyState
                      title="Chưa có bản ghi giả lập"
                      description="Các bản nháp sinh từ công cụ giả lập cuộc gọi sẽ hiển thị tại đây."
                    />
                  ) : (
                    <div className="divide-y divide-border">
                      {flywheelJobs.map((job) => (
                        <div
                          key={job.jobCode}
                          className="py-3.5 first:pt-0 last:pb-0 text-sm space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-text-primary">
                              [<span className="font-mono">{job.jobCode}</span>] {job.topicCluster}{' '}
                              ({formatAudienceLabel(job.audience)})
                            </span>
                            <Badge
                              tone={
                                job.pipelineStage === 'EXPERT_APPROVED_PUBLISHED'
                                  ? 'success'
                                  : 'primary'
                              }
                            >
                              {formatPipelineStageLabel(job.pipelineStage)}
                            </Badge>
                          </div>
                          <div className="text-text-secondary break-words">
                            <strong className="text-text-primary">
                              {TERM_LABELS.piiMasking}:
                            </strong>{' '}
                            {job.piiMaskedTranscript}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
};

export default AdminCmsView;
