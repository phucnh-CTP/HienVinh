// src/components/ExpertCallModal.tsx
// Hộp thoại gọi trực tiếp chuyên gia thuế dành cho Gói Đặc biệt (C1–C3).
// Hỗ trợ: Gọi ngay (kiểm tra chuyên gia đang trực), Đặt lịch gọi, màn hình đang gọi với bộ đếm phút thật,
// cảnh báo khi còn dưới 5 phút, và tóm tắt + đánh giá sau cuộc gọi tự gắn với phiếu hỗ trợ.

import React, { useEffect, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Star,
  UserCheck,
} from 'lucide-react';
import { Alert, Badge, Button, Modal, Select, Tabs, Textarea } from './ui/index.ts';
import type { ExpertCallSessionItem } from '../types.ts';
import { EXPERT_PRESENCE_LABELS } from '../billingLabels.ts';

interface ExpertAvailability {
  eligible: boolean;
  planCode: string;
  remainingMinutes: number;
  limitMinutes: number;
  usedMinutes: number;
  callNowEnabled: boolean;
  callScheduleEnabled: boolean;
  voipConfigured: boolean;
  experts: Array<{ email: string; name: string; status: string }>;
  onlineCount: number;
  timeSlots: string[];
}

interface ExpertCallModalProps {
  open: boolean;
  token: string;
  initialIssueSummary?: string;
  onClose: () => void;
  onCallFinished?: () => void;
  onOpenTicketPage?: () => void;
  onNotify?: (message: string, tone?: 'success' | 'warning' | 'danger' | 'info') => void;
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const ExpertCallModal: React.FC<ExpertCallModalProps> = ({
  open,
  token,
  initialIssueSummary = '',
  onClose,
  onCallFinished,
  onOpenTicketPage,
  onNotify,
}) => {
  const [modeTab, setModeTab] = useState<'INSTANT' | 'SCHEDULED'>('INSTANT');
  const [availability, setAvailability] = useState<ExpertAvailability | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [issueSummary, setIssueSummary] = useState(initialIssueSummary);
  const [selectedExpert, setSelectedExpert] = useState('ANY');
  const [selectedSlot, setSelectedSlot] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Active call state
  const [activeCall, setActiveCall] = useState<ExpertCallSessionItem | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [muted, setMuted] = useState(false);

  // Post-call summary state
  const [completedSummary, setCompletedSummary] = useState<{
    callCode: string;
    billedMinutes: number;
    linkedTicketCode: string | null;
    expertName: string;
  } | null>(null);
  const [rating, setRating] = useState<number>(5);
  const [postNotes, setPostNotes] = useState('');
  const [savingFeedback, setSavingFeedback] = useState(false);

  useEffect(() => {
    if (!open) return;
    setIssueSummary(initialIssueSummary || '');
    setError(null);
    setCompletedSummary(null);
    setActiveCall(null);
    setElapsedSeconds(0);
    setLoading(true);

    fetch('/api/v1/calls/availability', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không kiểm tra được trạng thái chuyên gia.');
        setAvailability(data);
        if (data.timeSlots?.length > 0) setSelectedSlot(data.timeSlots[0]);
        if (!data.callNowEnabled || data.onlineCount === 0) {
          setModeTab('SCHEDULED');
        } else {
          setModeTab('INSTANT');
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Lỗi tải lịch trực chuyên gia.'))
      .finally(() => setLoading(false));
  }, [open, initialIssueSummary, token]);

  // Bộ đếm thời gian gọi thật từng giây
  useEffect(() => {
    if (!activeCall) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeCall]);

  const handleStartInstantCall = async () => {
    if (!issueSummary.trim()) {
      setError('Vui lòng mô tả ngắn vấn đề thuế cần trao đổi trước khi bấm gọi.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/calls/instant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ issueSummary: issueSummary.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Không thể kết nối cuộc gọi ngay.');
      }
      if (data.noExpertOnline) {
        setError(data.message || 'Hiện không có chuyên gia đang trực. Hãy chuyển sang Đặt lịch gọi.');
        setModeTab('SCHEDULED');
        return;
      }
      setActiveCall(data.session);
      setElapsedSeconds(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không khởi tạo được cuộc gọi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleScheduleCall = async () => {
    if (!issueSummary.trim() || !selectedSlot) {
      setError('Vui lòng chọn khung giờ và nhập mô tả vấn đề cần tư vấn.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/calls/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          expertEmail: selectedExpert,
          scheduledSlot: selectedSlot,
          issueSummary: issueSummary.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không đặt được lịch gọi.');
      onNotify?.(`Đã đặt lịch gọi chuyên gia thành công (${data.session.callCode}).`, 'success');
      onCallFinished?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi đặt lịch gọi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEndCall = async () => {
    if (!activeCall) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/calls/${encodeURIComponent(activeCall.callCode)}/end`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          durationSeconds: Math.max(1, elapsedSeconds),
          notes: postNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể kết thúc cuộc gọi.');
      setCompletedSummary({
        callCode: activeCall.callCode,
        billedMinutes: data.session?.billedMinutes ?? Math.max(1, Math.ceil(elapsedSeconds / 60)),
        linkedTicketCode: data.linkedTicketCode || null,
        expertName: activeCall.expertName || 'Chuyên gia thuế Hiển Vinh',
      });
      setActiveCall(null);
      onCallFinished?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi ghi nhận cuộc gọi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveFeedback = async () => {
    if (!completedSummary) return;
    setSavingFeedback(true);
    try {
      await fetch(`/api/v1/calls/${encodeURIComponent(completedSummary.callCode)}/end`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ rating, notes: postNotes.trim() }),
      });
      onNotify?.('Đã lưu đánh giá và ghi chú sau cuộc gọi.', 'success');
      onClose();
    } finally {
      setSavingFeedback(false);
    }
  };

  const remainingBeforeCall = availability?.remainingMinutes ?? 60;
  const liveMinutesUsed = Math.ceil(elapsedSeconds / 60);
  const liveMinutesRemaining =
    remainingBeforeCall < 0 ? -1 : Math.max(0, remainingBeforeCall - liveMinutesUsed);
  const lowMinutesWarning = remainingBeforeCall >= 0 && liveMinutesRemaining <= 5;

  return (
    <Modal
      open={open}
      onClose={activeCall ? () => undefined : onClose}
      title={
        activeCall
          ? 'Đang kết nối với chuyên gia thuế'
          : completedSummary
            ? 'Tóm tắt cuộc gọi chuyên gia'
            : 'Gọi trực tiếp chuyên gia thuế'
      }
      description={
        activeCall
          ? 'Hệ thống tự động ghi nhận thời lượng và tạo phiếu hỗ trợ lưu hồ sơ sau khi kết thúc.'
          : 'Đặc quyền dành cho Gói Đặc biệt: gọi ngay khi có chuyên gia trực hoặc đặt lịch theo khung giờ.'
      }
      size="md"
    >
      <div className="space-y-4">
        {error && (
          <Alert variant="danger" title="Không thể tiếp tục">
            {error}
          </Alert>
        )}

        {availability && !availability.voipConfigured && (
          <Alert variant="warning" title="Chế độ mô phỏng cuộc gọi trên trình duyệt">
            Hệ thống chưa kết nối nhà cung cấp tổng đài thoại/WebRTC thật. Phiên gọi hiện tại chạy mô phỏng luồng đặt gọi, đếm phút thật, trừ hạn mức và tự động gắn phiếu hỗ trợ.
          </Alert>
        )}

        {loading && (
          <p className="text-sm text-text-secondary py-6 text-center">
            Đang kiểm tra trạng thái trực của chuyên gia thuế...
          </p>
        )}

        {/* MÀN HÌNH ĐANG GỌI */}
        {!loading && activeCall && (
          <div className="space-y-4">
            <div className="rounded-lg border border-primary-border bg-primary-soft/50 p-5 text-center space-y-2">
              <Badge tone="success">Đang trong cuộc gọi</Badge>
              <h3 className="text-lg font-bold text-text-primary">
                {activeCall.expertName || 'Chuyên gia thuế Hiển Vinh'}
              </h3>
              <p className="text-xs text-text-secondary">Mã phiên: {activeCall.callCode}</p>
              <div className="text-3xl font-bold font-mono tabular-nums text-primary-text pt-1">
                {formatTimer(elapsedSeconds)}
              </div>
              <p className="text-xs text-text-secondary">
                {remainingBeforeCall < 0
                  ? 'Hạn mức gọi: Không giới hạn (tài khoản nội bộ)'
                  : `Ước tính còn lại khoảng ${liveMinutesRemaining} phút trong hạn mức tháng`}
              </p>
            </div>

            {lowMinutesWarning && (
              <Alert variant="warning" title="Sắp hết số phút gọi trong tháng">
                Số phút gọi còn lại của bạn đang dưới 5 phút. Bạn có thể ghi chú lại các ý chính để chuyên gia tiếp tục phản hồi qua phiếu hỗ trợ.
              </Alert>
            )}

            <Textarea
              id="active-call-notes"
              label="Ghi chú nhanh trong cuộc gọi (không bắt buộc)"
              rows={3}
              value={postNotes}
              onChange={(e) => setPostNotes(e.target.value)}
              placeholder="Ghi lại kết luận hoặc chứng từ cần chuẩn bị..."
            />

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Button
                variant="secondary"
                icon={muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                onClick={() => setMuted((m) => !m)}
              >
                {muted ? 'Bật lại micro' : 'Tắt tiếng micro'}
              </Button>
              <Button
                variant="danger"
                loading={submitting}
                icon={<PhoneOff className="w-4 h-4" />}
                onClick={handleEndCall}
              >
                Kết thúc cuộc gọi
              </Button>
            </div>
          </div>
        )}

        {/* MÀN HÌNH TÓM TẮT SAU CUỘC GỌI */}
        {!loading && !activeCall && completedSummary && (
          <div className="space-y-4">
            <Alert variant="success" title="Đã kết thúc cuộc gọi và lưu hồ sơ">
              <div className="space-y-1 text-sm">
                <p>Chuyên gia tư vấn: <strong>{completedSummary.expertName}</strong></p>
                <p>Thời lượng đã trừ vào hạn mức tháng: <strong>{completedSummary.billedMinutes} phút</strong></p>
                {completedSummary.linkedTicketCode && (
                  <p>
                    Phiếu hỗ trợ liên kết tự động: <strong className="font-mono">{completedSummary.linkedTicketCode}</strong>
                  </p>
                )}
              </div>
            </Alert>

            <div className="space-y-2">
              <span className="block text-sm font-semibold text-text-primary">
                Đánh giá mức độ hài lòng với cuộc gọi
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Button
                    key={star}
                    variant={rating === star ? 'primary' : 'secondary'}
                    size="sm"
                    icon={<Star className="w-3.5 h-3.5" />}
                    onClick={() => setRating(star)}
                  >
                    {star} sao
                  </Button>
                ))}
              </div>
            </div>

            <Textarea
              id="post-call-notes"
              label="Ghi chú lưu vào phiếu hỗ trợ"
              rows={3}
              value={postNotes}
              onChange={(e) => setPostNotes(e.target.value)}
              placeholder="Ghi nhận nội dung trao đổi hoặc câu hỏi bổ sung..."
            />

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border">
              {onOpenTicketPage && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    onClose();
                    onOpenTicketPage();
                  }}
                >
                  Xem phiếu hỗ trợ
                </Button>
              )}
              <Button variant="primary" loading={savingFeedback} onClick={handleSaveFeedback}>
                Lưu đánh giá và đóng
              </Button>
            </div>
          </div>
        )}

        {/* MÀN HÌNH KHỞI TẠO GỌI NGAY HOẶC ĐẶT LỊCH */}
        {!loading && !activeCall && !completedSummary && availability && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-muted/60 px-3.5 py-2.5 text-sm">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                <span>
                  Chuyên gia đang trực: <strong>{availability.onlineCount}</strong>
                </span>
              </div>
              <div className="font-mono tabular-nums text-xs sm:text-sm text-text-secondary">
                {availability.remainingMinutes < 0
                  ? 'Hạn mức phút gọi: Không giới hạn'
                  : `Còn ${availability.remainingMinutes}/${availability.limitMinutes} phút tháng này`}
              </div>
            </div>

            <Tabs
              activeId={modeTab}
              onChange={setModeTab}
              ariaLabel="Chọn hình thức gọi chuyên gia"
              items={[
                { id: 'INSTANT', label: 'Gọi ngay', count: availability.onlineCount },
                { id: 'SCHEDULED', label: 'Đặt lịch gọi' },
              ]}
            />

            {modeTab === 'INSTANT' ? (
              <div className="space-y-3">
                {availability.onlineCount === 0 ? (
                  <Alert variant="info" title="Hiện chưa có chuyên gia đang trực">
                    Toàn bộ chuyên gia đang bận hoặc ngoài giờ trực. Vui lòng chuyển sang tab Đặt lịch gọi để chọn khung giờ phù hợp.
                  </Alert>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {availability.experts
                      .filter((e) => e.status === 'ONLINE')
                      .map((exp) => (
                        <Badge key={exp.email} tone="success">
                          {exp.name} · {EXPERT_PRESENCE_LABELS[exp.status] || exp.status}
                        </Badge>
                      ))}
                  </div>
                )}

                <Textarea
                  id="instant-call-issue"
                  label="Tóm tắt ngắn vấn đề thuế cần trao đổi"
                  rows={3}
                  value={issueSummary}
                  onChange={(e) => setIssueSummary(e.target.value)}
                  placeholder="Ví dụ: Rà soát hồ sơ hoàn thuế GTGT quý 2 và chi phí được trừ khi thanh tra..."
                />

                <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-border">
                  <Button variant="secondary" onClick={onClose}>
                    Đóng
                  </Button>
                  {availability.onlineCount > 0 && availability.callNowEnabled ? (
                    <Button
                      variant="primary"
                      loading={submitting}
                      icon={<Phone className="w-4 h-4" />}
                      onClick={handleStartInstantCall}
                    >
                      Bắt đầu gọi chuyên gia
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      icon={<CalendarClock className="w-4 h-4" />}
                      onClick={() => setModeTab('SCHEDULED')}
                    >
                      Chuyển sang đặt lịch gọi
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <Select
                  id="schedule-expert-select"
                  label="Chọn chuyên gia thuế"
                  value={selectedExpert}
                  onChange={(e) => setSelectedExpert(e.target.value)}
                  options={[
                    { value: 'ANY', label: 'Chuyên gia bất kỳ phù hợp lịch' },
                    ...availability.experts.map((exp) => ({
                      value: exp.email,
                      label: `${exp.name} (${EXPERT_PRESENCE_LABELS[exp.status] || exp.status})`,
                    })),
                  ]}
                />

                <Select
                  id="schedule-slot-select"
                  label="Chọn khung giờ gọi lại"
                  value={selectedSlot}
                  onChange={(e) => setSelectedSlot(e.target.value)}
                  options={availability.timeSlots.map((slot) => ({ value: slot, label: slot }))}
                />

                <Textarea
                  id="schedule-call-issue"
                  label="Nội dung cần chuyên gia chuẩn bị trước"
                  rows={3}
                  value={issueSummary}
                  onChange={(e) => setIssueSummary(e.target.value)}
                  placeholder="Mô tả ngắn sắc thuế, kỳ kê khai và vướng mắc chính..."
                />

                <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-border">
                  <Button variant="secondary" onClick={onClose}>
                    Hủy
                  </Button>
                  <Button
                    variant="primary"
                    loading={submitting}
                    icon={<CheckCircle2 className="w-4 h-4" />}
                    onClick={handleScheduleCall}
                  >
                    Xác nhận đặt lịch gọi
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
