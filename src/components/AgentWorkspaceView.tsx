// src/components/AgentWorkspaceView.tsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  MessageSquareReply,
  Clock,
  RotateCcw,
  ChevronLeft,
  Ticket,
  Phone,
  CalendarClock,
  XCircle,
} from 'lucide-react';
import {
  SessionUser,
  CallCenterTicket,
  PlanCode,
  ExpertCallSessionItem,
} from '../types.ts';
import { formatAudienceLabel, formatTicketStatusLabel } from '../labels.ts';
import {
  CALL_MODE_LABELS,
  CALL_STATUS_LABELS,
  PLAN_CODE_LABELS,
} from '../billingLabels.ts';
import {
  Button,
  Card,
  Badge,
  Alert,
  EmptyState,
  Skeleton,
  PageHeader,
  BreadcrumbItem,
  Modal,
  Select,
  ConfirmDialog,
  Toast,
} from './ui/index.ts';
import { AdBannerSlot } from './AdBannerSlot.tsx';

export interface AgentWorkspaceViewProps {
  token: string;
  user: SessionUser;
  viewMode?: 'CUSTOMER' | 'STAFF';
  initialTicketCode?: string | null;
  onInitialTicketConsumed?: () => void;
  planCode?: PlanCode;
  hasDirectExpertCall?: boolean;
  slaText?: string;
  onOpenExpertCall?: (issueSummary?: string) => void;
  onRequireUpgrade?: (
    featureKey: string,
    requiredPlanCode: PlanCode,
    customMessage?: string
  ) => void;
  onNavigateInternal?: (path: string) => void;
}

/**
 * Làm sạch tiêu đề phiếu khi hiển thị ở chế độ khách hàng
 * để không lộ mã nội bộ (ví dụ tiền tố "[Tóm tắt gửi chuyên gia CTX-...]").
 */
function formatCustomerTicketSubject(rawSubject: string): string {
  return rawSubject.replace(/^\[[^\]]+\]\s*/, '').trim() || rawSubject;
}

/**
 * Nhãn trạng thái thân thiện với khách hàng (không lộ mã điều phối nội bộ).
 */
function formatCustomerStatusLabel(status?: string | null): string {
  if (status === 'ESCALATED_TO_EXPERT') return 'Đang được chuyên gia thuế xem xét';
  return formatTicketStatusLabel(status);
}

/**
 * Màn hình "Yêu cầu hỗ trợ của tôi" dành cho khách hàng (chỉ chứa mã nguồn phía khách hàng;
 * chế độ STAFF xử lý phiếu được tách thành chunk độc lập AgentStaffWorkspaceView).
 */
export const AgentWorkspaceView: React.FC<AgentWorkspaceViewProps> = ({
  token,
  user,
  initialTicketCode,
  onInitialTicketConsumed,
  planCode = 'BASIC',
  hasDirectExpertCall = false,
  slaText,
  onOpenExpertCall,
  onRequireUpgrade,
  onNavigateInternal,
}) => {
  const [tickets, setTickets] = useState<CallCenterTicket[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<CallCenterTicket | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState<boolean>(false);

  const [loading, setLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Lịch hẹn & nhật ký gọi chuyên gia của khách hàng
  const [myCalls, setMyCalls] = useState<ExpertCallSessionItem[]>([]);
  const [callsLoading, setCallsLoading] = useState<boolean>(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<ExpertCallSessionItem | null>(null);
  const [availableSlots, setAvailableSlots] = useState<string[]>([]);
  const [newSlot, setNewSlot] = useState<string>('');
  const [cancelTarget, setCancelTarget] = useState<ExpertCallSessionItem | null>(null);
  const [callActionBusy, setCallActionBusy] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<{
    message: string;
    variant: 'success' | 'danger' | 'info';
  } | null>(null);

  const savedScrollYRef = useRef<number>(0);

  const isInternalUser = ['AGENT', 'EDITOR', 'EXPERT', 'ADMIN'].includes(user.role);
  const canCallExpert = hasDirectExpertCall || isInternalUser;

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const tRes = await fetch('/api/v1/call-center/tickets', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const tData = await tRes.json();
      if (!tRes.ok) {
        setLoadError(tData.error || 'Không thể tải danh sách yêu cầu hỗ trợ.');
      } else {
        const loadedTickets: CallCenterTicket[] = tData.tickets || [];
        setTickets(loadedTickets);
        if (loadedTickets.length > 0) {
          setSelectedTicket((prev) => {
            const match = prev
              ? loadedTickets.find((item) => item.ticketCode === prev.ticketCode)
              : null;
            return match || loadedTickets[0];
          });
        } else {
          setSelectedTicket(null);
        }
      }
    } catch {
      setLoadError('Không thể kết nối tới máy chủ để tải danh sách yêu cầu hỗ trợ.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  const loadMyCalls = useCallback(async () => {
    setCallsLoading(true);
    try {
      const res = await fetch('/api/v1/calls/my-logs', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setMyCalls(data.calls || []);
      }
    } catch {
      // silent fail
    } finally {
      setCallsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadTickets();
    loadMyCalls();
  }, [loadTickets, loadMyCalls]);

  // Mở đúng phiếu khi chọn từ Tìm kiếm toàn cục (C2)
  useEffect(() => {
    if (!initialTicketCode || tickets.length === 0) return;
    const found = tickets.find((t) => t.ticketCode === initialTicketCode);
    if (found) {
      setSelectedTicket(found);
      setIsDetailOpen(true);
      onInitialTicketConsumed?.();
    }
  }, [initialTicketCode, tickets, onInitialTicketConsumed]);

  const handleOpenDetail = (t: CallCenterTicket) => {
    savedScrollYRef.current = window.scrollY;
    setSelectedTicket(t);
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

  const handleTriggerExpertCall = () => {
    if (canCallExpert) {
      onOpenExpertCall?.();
    } else {
      onRequireUpgrade?.(
        'DIRECT_EXPERT_CALL',
        'SPECIAL',
        'Tính năng gọi trực tiếp chuyên gia thuế (gọi ngay hoặc đặt lịch) dành riêng cho Gói Đặc biệt.'
      );
    }
  };

  const openRescheduleDialog = async (callItem: ExpertCallSessionItem) => {
    setRescheduleTarget(callItem);
    setNewSlot(callItem.scheduledSlot || '');
    try {
      const res = await fetch('/api/v1/calls/availability', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        const slots: string[] = data.timeSlots || [];
        setAvailableSlots(slots);
        if (slots.length > 0) setNewSlot(slots[0]);
      }
    } catch {
      // fallback keep current slot
    }
  };

  const handleConfirmReschedule = async () => {
    if (!rescheduleTarget || !newSlot) return;
    setCallActionBusy(true);
    try {
      const res = await fetch(
        `/api/v1/calls/${encodeURIComponent(rescheduleTarget.callCode)}/reschedule`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ scheduledSlot: newSlot }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể đổi lịch cuộc gọi.');
      setToastMsg({
        message: `Đã đổi lịch gọi ${rescheduleTarget.callCode} sang khung giờ ${newSlot}.`,
        variant: 'success',
      });
      setRescheduleTarget(null);
      loadMyCalls();
    } catch (err) {
      setToastMsg({
        message: err instanceof Error ? err.message : 'Lỗi khi đổi lịch cuộc gọi.',
        variant: 'danger',
      });
    } finally {
      setCallActionBusy(false);
    }
  };

  const handleConfirmCancelCall = async () => {
    if (!cancelTarget) return;
    setCallActionBusy(true);
    try {
      const res = await fetch(
        `/api/v1/calls/${encodeURIComponent(cancelTarget.callCode)}/cancel`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể hủy lịch gọi.');
      setToastMsg({
        message: `Đã hủy lịch gọi ${cancelTarget.callCode}.`,
        variant: 'info',
      });
      setCancelTarget(null);
      loadMyCalls();
    } catch (err) {
      setToastMsg({
        message: err instanceof Error ? err.message : 'Lỗi khi hủy lịch gọi.',
        variant: 'danger',
      });
    } finally {
      setCallActionBusy(false);
    }
  };

  const customerBreadcrumb: BreadcrumbItem[] | undefined =
    isDetailOpen && selectedTicket
      ? [
          { label: 'Yêu cầu hỗ trợ của tôi', onClick: handleBackToList },
          { label: `Phiếu ${selectedTicket.ticketCode}` },
        ]
      : undefined;

  return (
    <div className="max-w-6xl mx-auto space-y-[var(--density-section-gap)]">
      <Toast
        message={toastMsg?.message || null}
        variant={toastMsg?.variant || 'info'}
        onClose={() => setToastMsg(null)}
      />

      <PageHeader
        title="Yêu cầu hỗ trợ của tôi"
        description="Theo dõi tiến độ xử lý, lịch hẹn gọi chuyên gia và đọc lời giải đáp chính thức từ đội ngũ hỗ trợ Hiển Vinh."
        breadcrumb={customerBreadcrumb}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              onClick={handleTriggerExpertCall}
              icon={<Phone className="w-4 h-4" />}
            >
              Gọi trực tiếp chuyên gia
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                loadTickets();
                loadMyCalls();
              }}
              loading={loading}
              icon={<RotateCcw className="w-4 h-4" />}
            >
              Làm mới
            </Button>
          </div>
        }
      />

      {!isInternalUser && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={
                planCode === 'SPECIAL'
                  ? 'accent'
                  : planCode === 'ADVANCED'
                    ? 'primary'
                    : 'neutral'
              }
            >
              {PLAN_CODE_LABELS[planCode] || planCode}
            </Badge>
            <span className="text-text-secondary">
              {slaText ||
                'Phiếu hỗ trợ được tiếp nhận và phân tuyến theo quyền lợi gói dịch vụ hiện tại.'}
            </span>
          </div>
          {!canCallExpert && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigateInternal?.('/goi-dich-vu?highlight=SPECIAL')}
            >
              Xem đặc quyền Gói Đặc biệt
            </Button>
          )}
        </div>
      )}

      <Card>
        {loading ? (
          <div className="space-y-3" role="status" aria-live="polite">
            <p className="text-sm font-medium text-text-secondary">
              Đang tải danh sách yêu cầu hỗ trợ...
            </p>
            <Skeleton lines={4} />
          </div>
        ) : loadError ? (
          <Alert
            variant="danger"
            title="Không thể tải danh sách yêu cầu hỗ trợ"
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
        ) : tickets.length === 0 ? (
          <EmptyState
            icon={<Ticket className="w-6 h-6" />}
            title="Bạn chưa có yêu cầu hỗ trợ nào"
            description="Khi bạn gửi yêu cầu hỗ trợ từ màn hình Hỏi đáp thuế hoặc hoàn tất cuộc gọi chuyên gia, danh sách phiếu và lời giải đáp sẽ hiển thị tại đây."
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div
              className={`${
                isDetailOpen ? 'hidden lg:block' : 'block'
              } lg:col-span-5 space-y-3`}
            >
              <div className="text-sm font-bold text-text-secondary">
                Danh sách phiếu đã gửi ({tickets.length})
              </div>
              {tickets.map((t) => {
                const isSelected = selectedTicket?.ticketCode === t.ticketCode;
                const cleanSubject = formatCustomerTicketSubject(t.subject);
                return (
                  <Button
                    key={t.ticketCode}
                    variant="outline"
                    fullWidth
                    onClick={() => handleOpenDetail(t)}
                    className={`!h-auto !p-4 !block !whitespace-normal text-left space-y-2 ${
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
                          t.status === 'RESOLVED' || t.status === 'CLOSED'
                            ? 'success'
                            : 'warning'
                        }
                      >
                        {formatCustomerStatusLabel(t.status)}
                      </Badge>
                    </div>
                    <div className="text-base font-bold text-text-primary line-clamp-2">
                      {cleanSubject}
                    </div>
                    <div className="text-sm font-normal text-text-secondary tabular-nums">
                      Ngày gửi: {t.transactionDate}
                    </div>
                  </Button>
                );
              })}
            </div>

            {selectedTicket && (
              <div
                className={`${
                  isDetailOpen ? 'block' : 'hidden lg:block'
                } lg:col-span-7 space-y-5 lg:pl-6 lg:border-l border-border min-w-0`}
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

                <div className="pb-4 border-b border-border space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-secondary">
                    <span>
                      Mã phiếu:{' '}
                      <span className="font-mono font-semibold text-text-primary">
                        {selectedTicket.ticketCode}
                      </span>{' '}
                      · Ngày giao dịch:{' '}
                      <span className="tabular-nums">{selectedTicket.transactionDate}</span>
                    </span>
                    <Badge
                      tone={
                        selectedTicket.status === 'RESOLVED' ||
                        selectedTicket.status === 'CLOSED'
                          ? 'success'
                          : 'warning'
                      }
                    >
                      {formatCustomerStatusLabel(selectedTicket.status)}
                    </Badge>
                  </div>
                  <h2 className="text-lg font-bold text-text-primary font-display">
                    {formatCustomerTicketSubject(selectedTicket.subject)}
                  </h2>
                  <div className="text-sm text-text-secondary">
                    Nhóm áp dụng:{' '}
                    <strong className="text-text-primary">
                      {formatAudienceLabel(selectedTicket.audience)}
                    </strong>
                  </div>
                </div>

                {(() => {
                  let card: any = {};
                  try {
                    card = JSON.parse(selectedTicket.contextCardJson);
                  } catch {
                    card = {};
                  }
                  return (
                    <div className="space-y-2 text-sm">
                      <div className="font-bold text-text-primary">
                        Nội dung yêu cầu bạn đã gửi:
                      </div>
                      <p className="text-base text-text-primary bg-surface-muted border border-border p-4 rounded-md leading-relaxed">
                        {card.maskedQuestion ||
                          card.issueSummary ||
                          formatCustomerTicketSubject(selectedTicket.subject)}
                      </p>
                    </div>
                  );
                })()}

                <div className="space-y-2.5 pt-2 border-t border-border">
                  <div className="flex items-center gap-2 text-base font-bold text-text-primary">
                    <MessageSquareReply
                      className="w-5 h-5 text-primary shrink-0"
                      aria-hidden="true"
                    />
                    <span>Lời giải đáp từ đội ngũ hỗ trợ Hiển Vinh</span>
                  </div>

                  {selectedTicket.expertResolution &&
                  selectedTicket.expertResolution.trim().length > 0 ? (
                    <div className="p-4 rounded-md bg-success-soft border border-success-border text-base text-text-primary whitespace-pre-line leading-relaxed">
                      {selectedTicket.expertResolution}
                    </div>
                  ) : (
                    <div className="p-4 rounded-md bg-surface-muted border border-border text-base text-text-secondary flex items-start gap-3">
                      <Clock
                        className="w-5 h-5 text-text-secondary shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>
                        Yêu cầu của bạn đang được bộ phận chuyên môn xem xét. Lời giải đáp sẽ hiển
                        thị tại đây ngay khi hoàn tất.
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Lịch hẹn và nhật ký gọi trực tiếp chuyên gia */}
      {(myCalls.length > 0 || canCallExpert) && (
        <Card
          title="Lịch hẹn và nhật ký gọi trực tiếp chuyên gia"
          subtitle="Quản lý các phiên gọi ngay, lịch hẹn sắp tới và phiếu hỗ trợ liên kết tự động sau cuộc gọi."
        >
          {callsLoading ? (
            <Skeleton lines={3} />
          ) : myCalls.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-text-secondary">
              <span>Bạn chưa có cuộc gọi hoặc lịch hẹn nào với chuyên gia thuế.</span>
              <Button
                variant="secondary"
                size="sm"
                icon={<Phone className="w-4 h-4" />}
                onClick={handleTriggerExpertCall}
              >
                Gọi hoặc đặt lịch ngay
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {myCalls.map((callItem) => (
                <div
                  key={callItem.callCode}
                  className="rounded-md border border-border bg-surface-muted/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-mono font-bold text-text-primary">
                        {callItem.callCode}
                      </span>
                      <Badge
                        tone={
                          callItem.status === 'COMPLETED'
                            ? 'success'
                            : callItem.status === 'SCHEDULED' || callItem.status === 'IN_CALL'
                              ? 'primary'
                              : callItem.status === 'CANCELLED'
                                ? 'neutral'
                                : 'warning'
                        }
                      >
                        {CALL_STATUS_LABELS[callItem.status] || callItem.status}
                      </Badge>
                      <span className="text-xs text-text-secondary">
                        {CALL_MODE_LABELS[callItem.mode] || callItem.mode}
                        {callItem.isMock ? ' · Mô phỏng' : ''}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-text-primary">
                      {callItem.issueSummary}
                    </p>
                    <div className="text-xs text-text-secondary flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>Chuyên gia: {callItem.expertName || 'Đang phân công'}</span>
                      {callItem.scheduledSlot && (
                        <span className="font-mono">Khung giờ: {callItem.scheduledSlot}</span>
                      )}
                      {callItem.billedMinutes > 0 && (
                        <span className="font-mono">
                          Thời lượng: {callItem.billedMinutes} phút
                        </span>
                      )}
                      {callItem.linkedTicketCode && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="!h-auto !min-h-0 !px-1.5 !py-0.5 text-xs text-primary"
                          onClick={() => {
                            const found = tickets.find(
                              (t) => t.ticketCode === callItem.linkedTicketCode
                            );
                            if (found) handleOpenDetail(found);
                          }}
                        >
                          Phiếu {callItem.linkedTicketCode}
                        </Button>
                      )}
                    </div>
                  </div>

                  {callItem.status === 'SCHEDULED' && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        icon={<CalendarClock className="w-4 h-4" />}
                        onClick={() => openRescheduleDialog(callItem)}
                      >
                        Đổi lịch
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={<XCircle className="w-4 h-4" />}
                        onClick={() => setCancelTarget(callItem)}
                      >
                        Hủy lịch
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Vị trí quảng cáo TICKET_SIDE (tự động tắt với Gói Đặc biệt và vai trò nội bộ) */}
      <AdBannerSlot
        slot="TICKET_SIDE"
        screen="MY_TICKETS"
        authToken={token}
        userRole={user.role}
        planCode={planCode}
        onNavigateInternal={onNavigateInternal}
      />

      {/* Hộp thoại đổi lịch gọi */}
      <Modal
        open={Boolean(rescheduleTarget)}
        onClose={() => setRescheduleTarget(null)}
        title="Đổi khung giờ gọi chuyên gia"
        description={
          rescheduleTarget
            ? `Mã lịch gọi: ${rescheduleTarget.callCode} · Khung giờ hiện tại: ${rescheduleTarget.scheduledSlot || '—'}`
            : undefined
        }
        size="sm"
      >
        <div className="space-y-4">
          <Select
            id="customer-reschedule-slot"
            label="Chọn khung giờ mới"
            value={newSlot}
            onChange={(e) => setNewSlot(e.target.value)}
            options={
              availableSlots.length > 0
                ? availableSlots.map((slot) => ({ value: slot, label: slot }))
                : newSlot
                  ? [{ value: newSlot, label: newSlot }]
                  : []
            }
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button variant="secondary" onClick={() => setRescheduleTarget(null)}>
              Hủy
            </Button>
            <Button
              variant="primary"
              loading={callActionBusy}
              disabled={!newSlot}
              onClick={handleConfirmReschedule}
            >
              Lưu khung giờ mới
            </Button>
          </div>
        </div>
      </Modal>

      {/* Hộp xác nhận hủy lịch gọi */}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Xác nhận hủy lịch gọi chuyên gia?"
        description={
          cancelTarget
            ? `Lịch gọi ${cancelTarget.callCode} (${cancelTarget.scheduledSlot || ''}) sẽ bị hủy và không bị trừ phút gọi.`
            : ''
        }
        confirmLabel="Xác nhận hủy lịch"
        variant="danger"
        loading={callActionBusy}
        onConfirm={handleConfirmCancelCall}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
};

export default AgentWorkspaceView;

