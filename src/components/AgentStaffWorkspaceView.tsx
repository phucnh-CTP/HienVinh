// src/components/AgentStaffWorkspaceView.tsx
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  RotateCcw,
  ChevronLeft,
  Ticket,
  PhoneIncoming,
  PhoneOff,
  Radio,
} from 'lucide-react';
import {
  SessionUser,
  CallCenterTicket,
  ExpertCallSessionItem,
  ExpertPresenceStatus,
} from '../types.ts';
import {
  TERM_LABELS,
  formatAudienceLabel,
  formatRoutingTierLabel,
  formatTicketStatusLabel,
  formatTicketPriorityLabel,
} from '../labels.ts';
import {
  CALL_MODE_LABELS,
  CALL_STATUS_LABELS,
  EXPERT_PRESENCE_LABELS,
  PLAN_CODE_LABELS,
} from '../billingLabels.ts';
import {
  Button,
  Select,
  Textarea,
  Card,
  Badge,
  Alert,
  EmptyState,
  Skeleton,
  Toast,
  PageHeader,
  BreadcrumbItem,
  Tabs,
  Modal,
} from './ui/index.ts';

export interface AgentStaffWorkspaceViewProps {
  token: string;
  user: SessionUser;
  initialTicketCode?: string | null;
  onInitialTicketConsumed?: () => void;
}

interface StaffCallQueueItem extends ExpertCallSessionItem {
  customerRemainingMinutes?: number;
}

export const AgentStaffWorkspaceView: React.FC<AgentStaffWorkspaceViewProps> = ({
  token,
  user,
  initialTicketCode,
  onInitialTicketConsumed,
}) => {
  const [workspaceTab, setWorkspaceTab] = useState<'TICKETS' | 'EXPERT_CALLS'>('TICKETS');

  const [tickets, setTickets] = useState<CallCenterTicket[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<CallCenterTicket | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState<boolean>(false);
  const [resolutionText, setResolutionText] = useState<string>('');

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<string>('ALL');

  const [loading, setLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [updating, setUpdating] = useState<boolean>(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Phân hệ Cuộc gọi chuyên gia (C4)
  const canAcceptCalls = user.role === 'EXPERT' || user.role === 'ADMIN';
  const [presence, setPresence] = useState<ExpertPresenceStatus>('ONLINE');
  const [presenceUpdating, setPresenceUpdating] = useState<boolean>(false);
  const [voipConfigured, setVoipConfigured] = useState<boolean>(false);
  const [callQueue, setCallQueue] = useState<StaffCallQueueItem[]>([]);
  const [callLogs, setCallLogs] = useState<ExpertCallSessionItem[]>([]);
  const [callsLoading, setCallsLoading] = useState<boolean>(false);
  const [callsError, setCallsError] = useState<string | null>(null);
  const [callActionCode, setCallActionCode] = useState<string | null>(null);
  const [endingCallTarget, setEndingCallTarget] = useState<StaffCallQueueItem | null>(null);
  const [expertCallNotes, setExpertCallNotes] = useState<string>('');

  const savedScrollYRef = useRef<number>(0);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const tRes = await fetch('/api/v1/call-center/tickets', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const tData = await tRes.json();
      if (!tRes.ok) {
        setLoadError(tData.error || 'Không thể tải danh sách phiếu hỗ trợ.');
      } else {
        const loadedTickets: CallCenterTicket[] = tData.tickets || [];
        setTickets(loadedTickets);
        if (loadedTickets.length > 0) {
          setSelectedTicket((prev) => {
            const match = prev
              ? loadedTickets.find((item) => item.ticketCode === prev.ticketCode)
              : null;
            const chosen = match || loadedTickets[0];
            setResolutionText(chosen.expertResolution || '');
            return chosen;
          });
        } else {
          setSelectedTicket(null);
          setResolutionText('');
        }
      }
    } catch {
      setLoadError('Không thể kết nối tới máy chủ để tải danh sách phiếu hỗ trợ.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  const loadCallData = useCallback(async () => {
    setCallsLoading(true);
    setCallsError(null);
    try {
      const requests: Promise<Response>[] = [
        fetch('/api/v1/expert/call-logs', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ];
      if (canAcceptCalls) {
        requests.push(
          fetch('/api/v1/expert/call-queue', {
            headers: { Authorization: `Bearer ${token}` },
          })
        );
      }

      const [logsRes, queueRes] = await Promise.all(requests);
      if (logsRes.ok) {
        const logsData = await logsRes.json();
        setCallLogs(logsData.logs || []);
      } else {
        const errData = await logsRes.json().catch(() => ({}));
        setCallsError(errData.error || 'Không tải được nhật ký cuộc gọi chuyên gia.');
      }

      if (canAcceptCalls && queueRes) {
        if (queueRes.ok) {
          const queueData = await queueRes.json();
          setPresence((queueData.presence || 'ONLINE') as ExpertPresenceStatus);
          setVoipConfigured(Boolean(queueData.voipConfigured));
          setCallQueue(queueData.queue || []);
        } else {
          const errData = await queueRes.json().catch(() => ({}));
          setCallsError(errData.error || 'Không tải được hàng đợi cuộc gọi chuyên gia.');
        }
      }
    } catch {
      setCallsError('Không thể kết nối tới máy chủ để tải dữ liệu cuộc gọi chuyên gia.');
    } finally {
      setCallsLoading(false);
    }
  }, [token, canAcceptCalls]);

  useEffect(() => {
    loadTickets();
    loadCallData();
  }, [loadTickets, loadCallData]);

  // Mở đúng phiếu khi chọn từ Tìm kiếm toàn cục (C2)
  useEffect(() => {
    if (!initialTicketCode || tickets.length === 0) return;
    const found = tickets.find((t) => t.ticketCode === initialTicketCode);
    if (found) {
      setWorkspaceTab('TICKETS');
      setStatusFilter('ALL');
      setPriorityFilter('ALL');
      setSelectedTicket(found);
      setResolutionText(found.expertResolution || '');
      setIsDetailOpen(true);
      onInitialTicketConsumed?.();
    }
  }, [initialTicketCode, tickets, onInitialTicketConsumed]);

  const filteredTickets = useMemo(() => {
    return tickets.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) return false;
      return true;
    });
  }, [tickets, statusFilter, priorityFilter]);

  useEffect(() => {
    if (filteredTickets.length === 0) {
      setSelectedTicket(null);
      setResolutionText('');
    } else if (
      !selectedTicket ||
      !filteredTickets.some((t) => t.ticketCode === selectedTicket.ticketCode)
    ) {
      const first = filteredTickets[0];
      setSelectedTicket(first);
      setResolutionText(first.expertResolution || '');
    }
  }, [filteredTickets, selectedTicket]);

  const handleOpenDetail = (t: CallCenterTicket) => {
    savedScrollYRef.current = window.scrollY;
    setSelectedTicket(t);
    setResolutionText(t.expertResolution || '');
    setUpdateError(null);
    setIsDetailOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToList = () => {
    setIsDetailOpen(false);
    const restoreY = savedScrollYRef.current;
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: restoreY, behavior: 'auto' });
    });
  };

  const handleUpdateTicket = async (
    ticketCode: string,
    newStatus: string,
    newRoutingTier?: string
  ) => {
    setStatusMessage(null);
    setUpdateError(null);

    if (newStatus === 'RESOLVED' && !resolutionText.trim()) {
      setUpdateError(
        'Vui lòng nhập nội dung lời giải đáp gửi khách hàng trước khi đánh dấu hoàn tất tư vấn.'
      );
      return;
    }

    setUpdating(true);
    try {
      const res = await fetch('/api/v1/call-center/update-ticket', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ticketCode,
          status: newStatus,
          routingTier: newRoutingTier,
          expertResolution: resolutionText.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setUpdateError(data.error || 'Không thể cập nhật trạng thái phiếu hỗ trợ.');
      } else {
        setStatusMessage(
          `Đã cập nhật trạng thái phiếu ${ticketCode} thành "${formatTicketStatusLabel(newStatus)}".`
        );
        loadTickets();
      }
    } catch {
      setUpdateError('Không thể kết nối tới máy chủ để cập nhật phiếu hỗ trợ.');
    } finally {
      setUpdating(false);
    }
  };

  const handleChangePresence = async (nextStatus: ExpertPresenceStatus) => {
    setPresenceUpdating(true);
    setCallsError(null);
    try {
      const res = await fetch('/api/v1/expert/presence', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không cập nhật được trạng thái trực.');
      setPresence(nextStatus);
      setStatusMessage(
        `Đã chuyển trạng thái trực chuyên gia sang "${EXPERT_PRESENCE_LABELS[nextStatus] || nextStatus}".`
      );
    } catch (err) {
      setCallsError(err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái trực.');
    } finally {
      setPresenceUpdating(false);
    }
  };

  const handleAcceptCall = async (callCode: string) => {
    setCallActionCode(callCode);
    setCallsError(null);
    try {
      const res = await fetch(`/api/v1/expert/calls/${encodeURIComponent(callCode)}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không tiếp nhận được cuộc gọi.');
      setStatusMessage(`Đã tiếp nhận cuộc gọi ${callCode}.`);
      loadCallData();
    } catch (err) {
      setCallsError(err instanceof Error ? err.message : 'Lỗi khi tiếp nhận cuộc gọi.');
    } finally {
      setCallActionCode(null);
    }
  };

  const handleFinishCallFromStaff = async () => {
    if (!endingCallTarget) return;
    setCallActionCode(endingCallTarget.callCode);
    setCallsError(null);
    try {
      const res = await fetch(
        `/api/v1/calls/${encodeURIComponent(endingCallTarget.callCode)}/end`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            notes: expertCallNotes.trim(),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể kết thúc cuộc gọi.');
      setStatusMessage(
        `Đã kết thúc cuộc gọi ${endingCallTarget.callCode} và lưu phiếu ${data.linkedTicketCode || ''}.`
      );
      setEndingCallTarget(null);
      setExpertCallNotes('');
      await Promise.all([loadCallData(), loadTickets()]);
    } catch (err) {
      setCallsError(err instanceof Error ? err.message : 'Lỗi khi kết thúc cuộc gọi.');
    } finally {
      setCallActionCode(null);
    }
  };

  const handleJumpToLinkedTicket = (ticketCode: string) => {
    const found = tickets.find((t) => t.ticketCode === ticketCode);
    setWorkspaceTab('TICKETS');
    if (found) {
      setStatusFilter('ALL');
      setPriorityFilter('ALL');
      handleOpenDetail(found);
    }
  };

  const staffBreadcrumb: BreadcrumbItem[] | undefined =
    workspaceTab === 'TICKETS' && isDetailOpen && selectedTicket
      ? [
          { label: 'Xử lý phiếu hỗ trợ', onClick: handleBackToList },
          { label: `Phiếu ${selectedTicket.ticketCode}` },
        ]
      : undefined;

  return (
    <div className="max-w-6xl mx-auto space-y-[var(--density-section-gap)]">
      <Toast
        message={statusMessage}
        variant="success"
        onClose={() => setStatusMessage(null)}
      />

      <PageHeader
        title="Xử lý phiếu hỗ trợ và cuộc gọi chuyên gia"
        description={`Tiếp nhận, phân tuyến, gọi trực tiếp chuyên gia và gửi lời giải đáp cho khách hàng (${filteredTickets.length}/${tickets.length} phiếu).`}
        breadcrumb={staffBreadcrumb}
        action={
          <Button
            variant="outline"
            size="sm"
            loading={loading || callsLoading}
            onClick={() => {
              setStatusFilter('ALL');
              setPriorityFilter('ALL');
              loadTickets();
              loadCallData();
            }}
            icon={<RotateCcw className="w-4 h-4" />}
          >
            Làm mới dữ liệu
          </Button>
        }
      />

      <Tabs
        activeId={workspaceTab}
        onChange={setWorkspaceTab}
        ariaLabel="Chuyển giữa phiếu hỗ trợ và cuộc gọi chuyên gia"
        items={[
          { id: 'TICKETS', label: 'Phiếu hỗ trợ', count: tickets.length },
          {
            id: 'EXPERT_CALLS',
            label: canAcceptCalls
              ? 'Cuộc gọi trực tiếp chuyên gia'
              : 'Nhật ký cuộc gọi chuyên gia',
            count: canAcceptCalls ? callQueue.length : callLogs.length,
          },
        ]}
      />

      {workspaceTab === 'TICKETS' && (
        <>
          <Card>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
              <Select
                label="Lọc theo trạng thái"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setIsDetailOpen(false);
                }}
                options={[
                  { value: 'ALL', label: 'Tất cả trạng thái' },
                  { value: 'QUEUED', label: formatTicketStatusLabel('QUEUED') },
                  { value: 'OPEN', label: formatTicketStatusLabel('OPEN') },
                  { value: 'IN_PROGRESS', label: formatTicketStatusLabel('IN_PROGRESS') },
                  {
                    value: 'ESCALATED_TO_EXPERT',
                    label: formatTicketStatusLabel('ESCALATED_TO_EXPERT'),
                  },
                  { value: 'RESOLVED', label: formatTicketStatusLabel('RESOLVED') },
                ]}
              />

              <Select
                label="Lọc theo mức ưu tiên"
                value={priorityFilter}
                onChange={(e) => {
                  setPriorityFilter(e.target.value);
                  setIsDetailOpen(false);
                }}
                options={[
                  { value: 'ALL', label: 'Tất cả mức ưu tiên' },
                  {
                    value: 'CRITICAL_LEGAL_RISK',
                    label: formatTicketPriorityLabel('CRITICAL_LEGAL_RISK'),
                  },
                  { value: 'HIGH', label: formatTicketPriorityLabel('HIGH') },
                  { value: 'NORMAL', label: formatTicketPriorityLabel('NORMAL') },
                ]}
              />

              <div className="text-sm text-text-secondary pb-2">
                Hiển thị{' '}
                <strong className="text-text-primary tabular-nums">{filteredTickets.length}</strong>{' '}
                / <span className="tabular-nums">{tickets.length}</span> phiếu hỗ trợ
              </div>
            </div>
          </Card>

          {loading && (
            <Card>
              <div className="space-y-3" role="status" aria-live="polite">
                <p className="text-sm font-medium text-text-secondary">
                  Đang tải danh sách phiếu hỗ trợ...
                </p>
                <Skeleton lines={4} />
              </div>
            </Card>
          )}

          {!loading && loadError && (
            <Alert
              variant="danger"
              title="Không thể tải danh sách phiếu"
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={loadTickets}
                  icon={<RotateCcw className="w-4 h-4" />}
                >
                  Thử lại
                </Button>
              }
            >
              {loadError}
            </Alert>
          )}

          {!loading && !loadError && filteredTickets.length === 0 && (
            <EmptyState
              icon={<Ticket className="w-6 h-6" />}
              title="Không có phiếu hỗ trợ nào phù hợp"
              description="Không tìm thấy phiếu hỗ trợ khớp với bộ lọc trạng thái và mức ưu tiên hiện tại."
              actionLabel="Xóa bộ lọc"
              onAction={() => {
                setStatusFilter('ALL');
                setPriorityFilter('ALL');
              }}
            />
          )}

          {!loading && !loadError && filteredTickets.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div
                className={`${
                  isDetailOpen ? 'hidden lg:block' : 'block'
                } lg:col-span-4 space-y-2.5`}
              >
                <Card
                  title={`Danh sách phiếu (${filteredTickets.length})`}
                  subtitle={`${TERM_LABELS.tier1Agent} · ${TERM_LABELS.tier2Expert}`}
                >
                  <div className="space-y-2.5">
                    {filteredTickets.map((t) => {
                      const isSelected = selectedTicket?.ticketCode === t.ticketCode;
                      return (
                        <Button
                          key={t.ticketCode}
                          variant="outline"
                          fullWidth
                          onClick={() => handleOpenDetail(t)}
                          className={`!h-auto !p-3.5 !block !whitespace-normal text-left space-y-1.5 ${
                            isSelected
                              ? '!border-primary !bg-primary-soft'
                              : '!border-border !bg-surface hover:!bg-surface-muted'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                            <span className="font-mono font-bold text-text-primary">
                              {t.ticketCode}
                            </span>
                            <Badge
                              tone={
                                t.priority === 'CRITICAL_LEGAL_RISK'
                                  ? 'danger'
                                  : t.routingTier === 'TIER_2_EXPERT'
                                    ? 'warning'
                                    : 'primary'
                              }
                            >
                              {formatTicketPriorityLabel(t.priority)}
                            </Badge>
                          </div>
                          <div className="text-sm font-bold text-text-primary line-clamp-2">
                            {t.subject}
                          </div>
                          <div className="text-xs font-normal text-text-secondary">
                            {t.customerName} · {formatAudienceLabel(t.audience)} ·{' '}
                            {formatTicketStatusLabel(t.status)}
                          </div>
                        </Button>
                      );
                    })}
                  </div>
                </Card>
              </div>

              {selectedTicket && (
                <div
                  className={`${
                    isDetailOpen ? 'block' : 'hidden lg:block'
                  } lg:col-span-8 space-y-4 min-w-0`}
                >
                  <div className="lg:hidden">
                    <Button
                      variant="outline"
                      onClick={handleBackToList}
                      icon={<ChevronLeft className="w-4 h-4" />}
                    >
                      Quay lại danh sách phiếu
                    </Button>
                  </div>

                  <Card noPadding>
                    <div className="p-[var(--density-card-pad)] space-y-4">
                      <div className="pb-4 border-b border-border space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-secondary">
                          <div className="flex flex-wrap items-center gap-2">
                            <span>
                              Mã phiếu:{' '}
                              <span className="font-mono font-semibold text-text-primary">
                                {selectedTicket.ticketCode}
                              </span>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              Phụ trách:{' '}
                              <strong className="text-text-primary">
                                {formatRoutingTierLabel(selectedTicket.routingTier)}
                              </strong>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              Ưu tiên:{' '}
                              <strong className="text-text-primary">
                                {formatTicketPriorityLabel(selectedTicket.priority)}
                              </strong>
                            </span>
                          </div>
                          <Badge
                            tone={
                              selectedTicket.status === 'RESOLVED' ||
                              selectedTicket.status === 'CLOSED'
                                ? 'success'
                                : 'warning'
                            }
                          >
                            {formatTicketStatusLabel(selectedTicket.status)}
                          </Badge>
                        </div>
                        <h2 className="text-lg font-bold text-text-primary font-display">
                          {selectedTicket.subject}
                        </h2>
                      </div>

                      {(() => {
                        let card: any = {};
                        try {
                          card = JSON.parse(selectedTicket.contextCardJson);
                        } catch {
                          card = {};
                        }
                        return (
                          <div className="p-4 bg-surface-muted border border-border rounded-md space-y-2.5 text-sm">
                            <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-text-primary">
                              <span>
                                {TERM_LABELS.contextCard} (Mã:{' '}
                                <span className="font-mono">
                                  {card.cardId || card.callCode || 'CTX'}
                                </span>
                                )
                              </span>
                              <span>
                                Đối tượng: {formatAudienceLabel(selectedTicket.audience)} · SĐT liên
                                hệ: <span className="font-mono">{selectedTicket.customerPhone}</span>
                              </span>
                            </div>
                            {card.customerPlanCode && (
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <Badge
                                  tone={
                                    card.customerPlanCode === 'SPECIAL'
                                      ? 'accent'
                                      : card.customerPlanCode === 'ADVANCED'
                                        ? 'primary'
                                        : 'neutral'
                                  }
                                >
                                  {PLAN_CODE_LABELS[card.customerPlanCode] || card.customerPlanCode}
                                </Badge>
                                {card.priorityTicketApplied && (
                                  <span className="text-primary-text font-semibold">
                                    Áp dụng định tuyến ưu tiên theo gói
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="text-base text-text-primary">
                              <strong>
                                Nội dung khách hàng ({TERM_LABELS.piiMasking.toLowerCase()}):
                              </strong>{' '}
                              {card.maskedQuestion || card.issueSummary}
                            </div>
                            {card.taxCalculationSummary && (
                              <div className="text-base">
                                <strong>Kết quả tính thuế đính kèm:</strong>{' '}
                                <span className="font-mono tabular-nums font-semibold text-primary-text">
                                  {card.taxCalculationSummary}
                                </span>
                              </div>
                            )}
                            {card.detectedRiskReasons && card.detectedRiskReasons.length > 0 && (
                              <div>
                                <strong>{TERM_LABELS.guardrail}:</strong>
                                <ul className="list-disc pl-5 mt-1 text-warning-text space-y-1">
                                  {card.detectedRiskReasons.map((r: string, idx: number) => (
                                    <li key={idx}>{r}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            <div className="text-text-secondary">
                              Văn bản pháp lý đã đối chiếu:{' '}
                              <span className="font-mono text-text-primary break-all sm:break-normal">
                                {(card.citedLegalCodes || []).join(' · ') || 'Chưa có'}
                              </span>
                            </div>
                          </div>
                        );
                      })()}

                      <Textarea
                        id="ticket-resolution-textarea"
                        label="Lời giải đáp gửi khách hàng (bắt buộc nhập trước khi đánh dấu hoàn tất) *"
                        rows={4}
                        value={resolutionText}
                        onChange={(e) => {
                          setResolutionText(e.target.value);
                          if (updateError) setUpdateError(null);
                        }}
                        placeholder="Nhập lời giải đáp và hướng dẫn hồ sơ cụ thể cho khách hàng..."
                        hint={
                          !resolutionText.trim()
                            ? 'Nút "Đánh dấu hoàn tất tư vấn" chỉ bật sau khi bạn nhập nội dung lời giải đáp.'
                            : undefined
                        }
                      />

                      {updateError && (
                        <Alert
                          variant="danger"
                          title="Không thể cập nhật phiếu hỗ trợ"
                          action={
                            resolutionText.trim() ? (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  handleUpdateTicket(selectedTicket.ticketCode, 'RESOLVED')
                                }
                                icon={<RotateCcw className="w-4 h-4" />}
                              >
                                Thử lại
                              </Button>
                            ) : undefined
                          }
                        >
                          {updateError}
                        </Alert>
                      )}
                    </div>

                    {/* Khối hành động cố định ở cuối chi tiết phiếu */}
                    <div className="sticky bottom-0 z-10 px-[var(--density-card-pad)] py-3.5 bg-surface/95 backdrop-blur-xs border-t border-border rounded-b-lg flex flex-wrap items-center justify-between gap-3">
                      <span className="text-sm text-text-secondary">
                        Phiếu{' '}
                        <span className="font-mono font-semibold text-text-primary">
                          {selectedTicket.ticketCode}
                        </span>
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedTicket.routingTier === 'TIER_1_AGENT' && (
                          <Button
                            variant="outline"
                            disabled={updating}
                            onClick={() =>
                              handleUpdateTicket(
                                selectedTicket.ticketCode,
                                'ESCALATED_TO_EXPERT',
                                'TIER_2_EXPERT'
                              )
                            }
                            icon={<ArrowUpRight className="w-4 h-4" />}
                          >
                            Chuyển chuyên gia thuế
                          </Button>
                        )}
                        <Button
                          variant="primary"
                          loading={updating}
                          disabled={!resolutionText.trim()}
                          onClick={() => handleUpdateTicket(selectedTicket.ticketCode, 'RESOLVED')}
                          icon={<CheckCircle2 className="w-4 h-4" />}
                        >
                          {updating ? 'Đang lưu...' : 'Đánh dấu hoàn tất tư vấn'}
                        </Button>
                      </div>
                    </div>
                  </Card>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* TAB 2: CUỘC GỌI TRỰC TIẾP CHUYÊN GIA & NHẬT KÝ */}
      {workspaceTab === 'EXPERT_CALLS' && (
        <div className="space-y-5">
          {callsError && (
            <Alert
              variant="danger"
              title="Không tải được dữ liệu cuộc gọi chuyên gia"
              action={
                <Button variant="outline" size="sm" onClick={loadCallData}>
                  Thử lại
                </Button>
              }
            >
              {callsError}
            </Alert>
          )}

          {canAcceptCalls ? (
            <>
              <Card
                title="Trạng thái trực tiếp nhận cuộc gọi"
                subtitle="Khách hàng Gói Đặc biệt chỉ bấm Gọi ngay được khi có ít nhất một chuyên gia ở trạng thái Đang trực."
              >
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {(['ONLINE', 'BREAK', 'OFFLINE'] as ExpertPresenceStatus[]).map((st) => (
                      <Button
                        key={st}
                        variant={presence === st ? 'primary' : 'secondary'}
                        size="sm"
                        loading={presenceUpdating && presence !== st}
                        icon={<Radio className="w-4 h-4" />}
                        onClick={() => handleChangePresence(st)}
                      >
                        {EXPERT_PRESENCE_LABELS[st]}
                      </Button>
                    ))}
                  </div>

                  {!voipConfigured && (
                    <Alert variant="warning" title="Chế độ mô phỏng tổng đài thoại">
                      Hệ thống chưa cấu hình khóa VoIP/WebRTC thật. Các thao tác nhận cuộc gọi, ghi chú và tạo phiếu hỗ trợ liên kết vẫn hoạt động đầy đủ trên cơ sở dữ liệu thật.
                    </Alert>
                  )}
                </div>
              </Card>

              <Card
                title={`Hàng đợi & lịch gọi đang chờ (${callQueue.length})`}
                subtitle="Bao gồm các phiên gọi ngay đang kết nối và lịch hẹn gọi từ khách hàng Gói Đặc biệt."
              >
                {callsLoading ? (
                  <Skeleton lines={4} />
                ) : callQueue.length === 0 ? (
                  <EmptyState
                    icon={<PhoneIncoming className="w-6 h-6" />}
                    title="Hiện chưa có cuộc gọi hoặc lịch hẹn nào đang chờ"
                    description="Khi khách hàng Gói Đặc biệt bấm Gọi ngay hoặc Đặt lịch gọi, yêu cầu sẽ xuất hiện tại đây."
                  />
                ) : (
                  <div className="space-y-3">
                    {callQueue.map((callItem) => (
                      <div
                        key={callItem.callCode}
                        className="rounded-md border border-border bg-surface-muted/40 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="font-mono font-bold text-text-primary">
                              {callItem.callCode}
                            </span>
                            <Badge tone="accent">
                              {PLAN_CODE_LABELS[callItem.customerPlanCode] ||
                                callItem.customerPlanCode}
                            </Badge>
                            <Badge
                              tone={callItem.status === 'IN_CALL' ? 'success' : 'warning'}
                            >
                              {CALL_STATUS_LABELS[callItem.status] || callItem.status}
                            </Badge>
                            <span className="text-xs text-text-secondary">
                              {CALL_MODE_LABELS[callItem.mode] || callItem.mode}
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-text-primary">
                            {callItem.customerName}{' '}
                            <span className="font-normal text-text-secondary">
                              ({callItem.customerEmail})
                            </span>
                          </div>
                          <p className="text-sm text-text-primary">{callItem.issueSummary}</p>
                          <div className="text-xs text-text-secondary flex flex-wrap gap-3">
                            {callItem.scheduledSlot && (
                              <span className="font-mono">
                                Khung giờ: {callItem.scheduledSlot}
                              </span>
                            )}
                            {typeof callItem.customerRemainingMinutes === 'number' && (
                              <span className="font-mono">
                                Hạn mức gọi còn lại:{' '}
                                {callItem.customerRemainingMinutes < 0
                                  ? 'Không giới hạn'
                                  : `${callItem.customerRemainingMinutes} phút`}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {callItem.status !== 'IN_CALL' && (
                            <Button
                              variant="primary"
                              size="sm"
                              loading={callActionCode === callItem.callCode}
                              icon={<PhoneIncoming className="w-4 h-4" />}
                              onClick={() => handleAcceptCall(callItem.callCode)}
                            >
                              Tiếp nhận cuộc gọi
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            loading={callActionCode === callItem.callCode}
                            icon={<PhoneOff className="w-4 h-4" />}
                            onClick={() => {
                              setEndingCallTarget(callItem);
                              setExpertCallNotes(callItem.notes || '');
                            }}
                          >
                            Kết thúc & lưu phiếu
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </>
          ) : (
            <Alert variant="info" title="Phạm vi quyền của Tư vấn viên">
              Tư vấn viên chỉ xem được nhật ký các cuộc gọi chuyên gia đã liên kết với phiếu hỗ trợ để phối hợp xử lý. Quyền bật trạng thái trực và tiếp nhận cuộc gọi trực tiếp thuộc Chuyên gia thuế.
            </Alert>
          )}

          <Card
            title={`Nhật ký cuộc gọi chuyên gia (${callLogs.length})`}
            subtitle="Theo dõi lịch sử thời lượng, đánh giá và phiếu hỗ trợ tự động gắn kèm sau mỗi cuộc gọi."
          >
            {callsLoading ? (
              <Skeleton lines={4} />
            ) : callLogs.length === 0 ? (
              <EmptyState
                title="Chưa có nhật ký cuộc gọi chuyên gia"
                description="Các phiên gọi hoàn tất hoặc đặt lịch sẽ hiển thị tại đây."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse min-w-[680px]">
                  <thead>
                    <tr className="border-b border-border bg-surface-muted/70 text-left">
                      <th className="py-2.5 px-3 font-semibold">Mã phiên</th>
                      <th className="py-2.5 px-3 font-semibold">Khách hàng</th>
                      <th className="py-2.5 px-3 font-semibold">Chuyên gia</th>
                      <th className="py-2.5 px-3 font-semibold">Trạng thái</th>
                      <th className="py-2.5 px-3 font-semibold">Thời lượng</th>
                      <th className="py-2.5 px-3 font-semibold">Phiếu liên kết</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {callLogs.map((log) => (
                      <tr key={log.callCode}>
                        <td className="py-2.5 px-3 font-mono text-xs font-semibold">
                          {log.callCode}
                          <span className="block font-sans font-normal text-text-secondary">
                            {CALL_MODE_LABELS[log.mode] || log.mode}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-text-primary">{log.customerName}</div>
                          <div className="text-xs text-text-secondary line-clamp-1">
                            {log.issueSummary}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-text-secondary">
                          {log.expertName || '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge
                            tone={
                              log.status === 'COMPLETED'
                                ? 'success'
                                : log.status === 'CANCELLED'
                                  ? 'neutral'
                                  : 'warning'
                            }
                          >
                            {CALL_STATUS_LABELS[log.status] || log.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-xs">
                          {log.billedMinutes > 0 ? `${log.billedMinutes} phút` : '—'}
                          {log.rating ? ` · ${log.rating}★` : ''}
                        </td>
                        <td className="py-2.5 px-3">
                          {log.linkedTicketCode ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="!h-auto !min-h-0 !px-2 !py-1 font-mono text-xs text-primary"
                              onClick={() => handleJumpToLinkedTicket(log.linkedTicketCode!)}
                            >
                              {log.linkedTicketCode}
                            </Button>
                          ) : (
                            <span className="text-xs text-text-secondary">Chưa có</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Hộp thoại chuyên gia kết thúc cuộc gọi & lưu ghi chú vào phiếu hỗ trợ */}
      <Modal
        open={Boolean(endingCallTarget)}
        onClose={() => setEndingCallTarget(null)}
        title="Kết thúc cuộc gọi và lưu phiếu hỗ trợ"
        description={
          endingCallTarget
            ? `Phiên ${endingCallTarget.callCode} với ${endingCallTarget.customerName}`
            : undefined
        }
        size="md"
      >
        <div className="space-y-4">
          <Textarea
            id="expert-end-call-notes"
            label="Nội dung kết luận tư vấn lưu vào phiếu hỗ trợ"
            rows={4}
            value={expertCallNotes}
            onChange={(e) => setExpertCallNotes(e.target.value)}
            placeholder="Nhập tóm tắt lời khuyên chuyên môn, văn bản pháp lý đã đối chiếu và bước tiếp theo cho khách hàng..."
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button variant="secondary" onClick={() => setEndingCallTarget(null)}>
              Hủy
            </Button>
            <Button
              variant="primary"
              loading={Boolean(endingCallTarget && callActionCode === endingCallTarget.callCode)}
              onClick={handleFinishCallFromStaff}
            >
              Kết thúc cuộc gọi & lưu phiếu
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default AgentStaffWorkspaceView;

