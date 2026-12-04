// src/components/GlobalSearchModal.tsx
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { BookOpen, Scale, Ticket, ArrowRight, RotateCcw } from 'lucide-react';
import {
  formatDocStatusLabel,
  formatTicketStatusLabel,
} from '../labels.ts';
import {
  Modal,
  SearchInput,
  Badge,
  Skeleton,
  EmptyState,
  Alert,
  Button,
} from './ui/index.ts';

export type GlobalSearchSelection =
  | { type: 'HANDBOOK'; code: string; query: string }
  | { type: 'LEGAL'; code: string; query: string }
  | { type: 'TICKET'; code: string; query: string };

interface GlobalSearchItem {
  id: string;
  group: 'HANDBOOK' | 'LEGAL' | 'TICKET';
  code: string;
  title: string;
  subtitle: string;
  statusLabel: string;
  statusTone: 'primary' | 'warning' | 'danger' | 'neutral';
}

export interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  token: string;
  activeAudience: 'SME' | 'HKD' | 'INDIVIDUAL';
  isStaffRole: boolean;
  onSelect: (selection: GlobalSearchSelection) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  onClose,
  token,
  activeAudience,
  isStaffRole,
  onSelect,
}) => {
  const [query, setQuery] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [results, setResults] = useState<GlobalSearchItem[]>([]);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [retryCounter, setRetryCounter] = useState<number>(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const debounceId = window.setTimeout(async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const trimmed = query.trim();
        const lower = trimmed.toLowerCase();
        const [hbRes, legalRes, ticketRes] = await Promise.all([
          fetch(
            `/api/v1/knowledge/vaults?${new URLSearchParams({
              vault: '4',
              audience: activeAudience,
              q: trimmed,
            }).toString()}`,
            { headers: { Authorization: `Bearer ${token}` } }
          ),
          fetch(
            `/api/v1/knowledge/vaults?${new URLSearchParams({
              vault: '1',
              audience: activeAudience,
              q: trimmed,
            }).toString()}`,
            { headers: { Authorization: `Bearer ${token}` } }
          ),
          fetch('/api/v1/call-center/tickets', {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);

        if (cancelled) return;

        if (!hbRes.ok && !legalRes.ok && !ticketRes.ok) {
          setErrorMsg('Không thể tìm kiếm dữ liệu từ máy chủ lúc này.');
          setResults([]);
          return;
        }

        const [hbData, legalData, ticketData] = await Promise.all([
          hbRes.ok ? hbRes.json() : Promise.resolve({ items: [] }),
          legalRes.ok ? legalRes.json() : Promise.resolve({ items: [] }),
          ticketRes.ok ? ticketRes.json() : Promise.resolve({ tickets: [] }),
        ]);

        if (cancelled) return;

        const handbooks: GlobalSearchItem[] = (hbData.items || [])
          .slice(0, 5)
          .map((hb: any) => ({
            id: `hb-${hb.handbookCode}`,
            group: 'HANDBOOK' as const,
            code: hb.handbookCode,
            title: hb.title,
            subtitle: `${hb.topicCategory || 'Cẩm nang thực hành'} · ${hb.handbookCode}`,
            statusLabel: formatDocStatusLabel(hb.publishStatus),
            statusTone: hb.publishStatus === 'NEEDS_REVIEW' ? 'warning' : 'primary',
          }));

        const legals: GlobalSearchItem[] = (legalData.items || [])
          .slice(0, 5)
          .map((ln: any) => ({
            id: `lg-${ln.nodeCode}`,
            group: 'LEGAL' as const,
            code: ln.nodeCode,
            title: ln.title,
            subtitle: `${ln.docNumber} · ${ln.articleRef || ln.nodeCode}`,
            statusLabel: formatDocStatusLabel(ln.status),
            statusTone:
              ln.status === 'ACTIVE'
                ? 'primary'
                : ln.status === 'AMENDED' || ln.status === 'NEEDS_REVIEW'
                ? 'warning'
                : 'danger',
          }));

        const rawTickets: any[] = ticketData.tickets || [];
        const filteredTickets = trimmed
          ? rawTickets.filter((t) => {
              const haystack = `${t.ticketCode || ''} ${t.subject || ''} ${
                t.expertResolution || ''
              }`.toLowerCase();
              return haystack.includes(lower);
            })
          : rawTickets;

        const tickets: GlobalSearchItem[] = filteredTickets.slice(0, 4).map((t: any) => ({
          id: `tk-${t.ticketCode}`,
          group: 'TICKET' as const,
          code: t.ticketCode,
          title: t.subject,
          subtitle: `Mã phiếu ${t.ticketCode} · Ngày ${t.transactionDate}`,
          statusLabel: formatTicketStatusLabel(t.status),
          statusTone: t.status === 'RESOLVED' || t.status === 'CLOSED' ? 'primary' : 'warning',
        }));

        const combined = [...handbooks, ...legals, ...tickets];
        setResults(combined);
        setActiveIndex(0);
      } catch {
        if (!cancelled) {
          setErrorMsg('Không thể kết nối tới máy chủ tìm kiếm.');
          setResults([]);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(debounceId);
    };
  }, [open, query, token, activeAudience, retryCounter]);

  const groupedSections = useMemo(() => {
    const groups: Array<{
      key: 'HANDBOOK' | 'LEGAL' | 'TICKET';
      label: string;
      Icon: React.ComponentType<{ className?: string }>;
      items: Array<GlobalSearchItem & { flatIndex: number }>;
    }> = [];

    let idx = 0;
    const definitions: Array<{
      key: 'HANDBOOK' | 'LEGAL' | 'TICKET';
      label: string;
      Icon: React.ComponentType<{ className?: string }>;
    }> = [
      { key: 'HANDBOOK', label: 'Cẩm nang thực hành', Icon: BookOpen },
      { key: 'LEGAL', label: 'Văn bản pháp luật', Icon: Scale },
      {
        key: 'TICKET',
        label: isStaffRole ? 'Phiếu hỗ trợ' : 'Yêu cầu hỗ trợ của tôi',
        Icon: Ticket,
      },
    ];

    for (const def of definitions) {
      const matched = results.filter((r) => r.group === def.key);
      if (matched.length > 0) {
        groups.push({
          ...def,
          items: matched.map((item) => ({ ...item, flatIndex: idx++ })),
        });
      }
    }
    return groups;
  }, [results, isStaffRole]);

  const selectItem = (item: GlobalSearchItem) => {
    onSelect({
      type: item.group,
      code: item.code,
      query: query.trim(),
    });
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = results[activeIndex];
      if (chosen) selectItem(chosen);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Tìm kiếm nhanh"
      description="Tìm cùng lúc trên cẩm nang thực hành, văn bản pháp luật và phiếu hỗ trợ"
      size="lg"
    >
      <div className="space-y-4" onKeyDown={handleKeyDown}>
        <SearchInput
          ref={inputRef}
          value={query}
          onChange={setQuery}
          placeholder="Nhập từ khóa, số hiệu văn bản hoặc mã phiếu..."
          aria-label="Từ khóa tìm kiếm toàn cục"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
          <span>Dùng phím mũi tên lên/xuống để chọn, Enter để mở, Esc để đóng.</span>
          {!loading && results.length > 0 && (
            <span className="tabular-nums font-medium">{results.length} kết quả phù hợp</span>
          )}
        </div>

        <div className="max-h-[55vh] overflow-y-auto space-y-4 pr-1">
          {loading ? (
            <Skeleton lines={4} />
          ) : errorMsg ? (
            <Alert
              variant="danger"
              title="Tìm kiếm chưa hoàn tất"
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setRetryCounter((c) => c + 1)}
                  icon={<RotateCcw className="w-4 h-4" />}
                >
                  Thử lại
                </Button>
              }
            >
              {errorMsg}
            </Alert>
          ) : groupedSections.length === 0 ? (
            <EmptyState
              title="Không tìm thấy kết quả phù hợp"
              description="Thử nhập từ khóa ngắn hơn như tên loại thuế, số thông tư hoặc mã phiếu."
              actionLabel={query ? 'Xóa từ khóa tìm kiếm' : undefined}
              onAction={query ? () => setQuery('') : undefined}
            />
          ) : (
            groupedSections.map((section) => {
              const IconComp = section.Icon;
              return (
                <div key={section.key} className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-text-secondary px-1">
                    <IconComp className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>{section.label}</span>
                  </div>
                  <ul role="listbox" aria-label={section.label} className="space-y-1.5">
                    {section.items.map((item) => {
                      const isActive = item.flatIndex === activeIndex;
                      return (
                        <li key={item.id} role="option" aria-selected={isActive}>
                          <Button
                            variant="ghost"
                            fullWidth
                            onMouseEnter={() => setActiveIndex(item.flatIndex)}
                            onClick={() => selectItem(item)}
                            className={`!h-auto !py-2.5 !px-3.5 !justify-between !whitespace-normal text-left border ${
                              isActive
                                ? '!bg-primary-soft !border-primary !text-text-primary'
                                : '!bg-surface !border-border hover:!bg-surface-muted'
                            }`}
                          >
                            <span className="min-w-0 flex-1 space-y-1 pr-2">
                              <span className="block text-sm font-bold text-text-primary line-clamp-1">
                                {item.title}
                              </span>
                              <span className="block text-xs font-normal text-text-secondary truncate">
                                {item.subtitle}
                              </span>
                            </span>
                            <span className="flex items-center gap-2 shrink-0">
                              <Badge tone={item.statusTone}>{item.statusLabel}</Badge>
                              <ArrowRight
                                className="w-4 h-4 text-text-secondary hidden sm:block"
                                aria-hidden="true"
                              />
                            </span>
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
};

export default GlobalSearchModal;
