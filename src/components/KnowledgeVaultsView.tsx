// src/components/KnowledgeVaultsView.tsx
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Search,
  Lock,
  BookOpen,
  Scale,
  FileText,
  Volume2,
  ChevronLeft,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';
import {
  PlanCode,
  SessionUser,
  PracticeHandbook,
  LegalNode,
  LegalEdge,
  ExpertDoc,
  QaCallRecord,
} from '../types.ts';
import {
  formatAudienceLabel,
  formatDocStatusLabel,
  formatLegalRelationLabel,
  formatSensitivityLabel,
} from '../labels.ts';
import {
  Button,
  SearchInput,
  Select,
  Checkbox,
  Card,
  Badge,
  Alert,
  Tabs,
  EmptyState,
  Skeleton,
  PageHeader,
  BreadcrumbItem,
} from './ui/index.ts';
import { AdBannerSlot } from './AdBannerSlot.tsx';

export interface KnowledgeTargetSelection {
  vault: 1 | 4;
  code: string;
  query?: string;
}

export interface KnowledgeVaultsViewProps {
  token: string;
  user: SessionUser;
  activeAudience: 'SME' | 'HKD' | 'INDIVIDUAL';
  initialVault?: 1 | 2 | 3 | 4;
  targetSelection?: KnowledgeTargetSelection | null;
  onTargetSelectionConsumed?: () => void;
  planCode?: PlanCode;
  onRequireUpgrade?: (featureKey: string, requiredPlanCode: PlanCode, customMessage?: string) => void;
  onNavigateInternal?: (path: string) => void;
}

const CHECKLIST_STORAGE_KEY = 'hv_handbook_checklist_v1';

type VaultTabId = '4' | '1' | '2' | '3';
type ValidityFilter = 'ALL' | 'ACTIVE' | 'NEEDS_REVIEW' | 'AMENDED' | 'EXPIRED';

function getItemValidityGroup(vault: 1 | 2 | 3 | 4, item: any): ValidityFilter {
  const raw =
    vault === 4
      ? item.publishStatus
      : vault === 1
      ? item.status
      : vault === 3
      ? item.reviewStatus
      : 'ACTIVE';
  if (raw === 'EXPIRED') return 'EXPIRED';
  if (raw === 'AMENDED') return 'AMENDED';
  if (raw === 'NEEDS_REVIEW') return 'NEEDS_REVIEW';
  return 'ACTIVE';
}

export const KnowledgeVaultsView: React.FC<KnowledgeVaultsViewProps> = ({
  token,
  user,
  activeAudience,
  initialVault = 4,
  targetSelection,
  onTargetSelectionConsumed,
  planCode,
  onRequireUpgrade,
  onNavigateInternal,
}) => {
  const isCustomerRole = ['SME_USER', 'HKD_USER', 'INDIVIDUAL_USER'].includes(user.role);

  const [selectedVault, setSelectedVault] = useState<1 | 2 | 3 | 4>(() =>
    isCustomerRole && (initialVault === 2 || initialVault === 3) ? 4 : initialVault
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [submittedQuery, setSubmittedQuery] = useState<string>('');
  // Yêu cầu D4: Bộ lọc tình trạng hiệu lực đặt ở vị trí đầu tiên và luôn nhìn thấy
  const [validityFilter, setValidityFilter] = useState<ValidityFilter>('ALL');
  const [selectedTopic, setSelectedTopic] = useState<string>('ALL');

  const [items, setItems] = useState<any[]>([]);
  const [edges, setEdges] = useState<LegalEdge[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedHandbook, setSelectedHandbook] = useState<PracticeHandbook | null>(null);
  const [selectedLegalNode, setSelectedLegalNode] = useState<LegalNode | null>(null);
  const [isDetailMode, setIsDetailMode] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [deepNotes, setDeepNotes] = useState<
    Array<{ title: string; summary: string; riskWarning: string }> | null
  >(null);
  const [deepNotesLoading, setDeepNotesLoading] = useState<boolean>(false);

  useEffect(() => {
    setDeepNotes(null);
  }, [selectedHandbook?.handbookCode]);

  const handleLoadDeepContent = async (handbookCode: string) => {
    setDeepNotesLoading(true);
    try {
      const res = await fetch(`/api/v1/knowledge/deep/${encodeURIComponent(handbookCode)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.status === 403 && data?.code === 'ENTITLEMENT_REQUIRED') {
        onRequireUpgrade?.(
          data.featureKey || 'DEEP_CONTENT',
          (data.requiredPlanCode as PlanCode) || 'ADVANCED',
          data.error
        );
        return;
      }
      if (res.ok) {
        setDeepNotes(data.deepAuditNotes || []);
      }
    } finally {
      setDeepNotesLoading(false);
    }
  };

  // Yêu cầu C3: Ghi nhớ vị trí cuộn trước khi mở chi tiết để khôi phục khi quay lại danh sách
  const savedScrollYRef = useRef<number>(0);
  const pendingTargetCodeRef = useRef<string | null>(null);

  const [checkedDocs, setCheckedDocs] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(CHECKLIST_STORAGE_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const toggleChecklistItem = (key: string) => {
    setCheckedDocs((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  // Xử lý khi người dùng chọn kết quả từ Tìm kiếm toàn cục (C2)
  useEffect(() => {
    if (!targetSelection) return;
    setSelectedVault(targetSelection.vault);
    setValidityFilter('ALL');
    setSelectedTopic('ALL');
    if (targetSelection.query !== undefined) {
      setSearchQuery(targetSelection.query);
      setSubmittedQuery(targetSelection.query);
    }
    pendingTargetCodeRef.current = targetSelection.code;
    onTargetSelectionConsumed?.();
  }, [targetSelection, onTargetSelectionConsumed]);

  const fetchVaultData = useCallback(
    async (vaultNum: 1 | 2 | 3 | 4, q: string) => {
      setLoadError(null);
      setLoading(true);
      try {
        const params = new URLSearchParams({
          vault: String(vaultNum),
          audience: activeAudience,
          q,
        });
        const response = await fetch(`/api/v1/knowledge/vaults?${params.toString()}`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        const data = await response.json();
        if (!response.ok) {
          setItems([]);
          setLoadError(data.error || 'Không thể tải dữ liệu từ kho tri thức.');
        } else {
          const loadedItems = data.items || [];
          setItems(loadedItems);
          if (data.edges) setEdges(data.edges);

          const pendingCode = pendingTargetCodeRef.current;
          if (pendingCode) {
            if (vaultNum === 4) {
              const targetHb = loadedItems.find(
                (x: PracticeHandbook) => x.handbookCode === pendingCode
              );
              if (targetHb) {
                setSelectedHandbook(targetHb);
                setIsDetailMode(true);
              }
            } else if (vaultNum === 1) {
              const targetLn = loadedItems.find((x: LegalNode) => x.nodeCode === pendingCode);
              if (targetLn) {
                setSelectedLegalNode(targetLn);
                setIsDetailMode(true);
              }
            }
            pendingTargetCodeRef.current = null;
          } else if (vaultNum === 4 && loadedItems.length > 0) {
            setSelectedHandbook((prev) => {
              const found = prev
                ? loadedItems.find((x: PracticeHandbook) => x.handbookCode === prev.handbookCode)
                : null;
              return found || loadedItems[0];
            });
          } else if (vaultNum === 4) {
            setSelectedHandbook(null);
          }
        }
      } catch {
        setLoadError('Không thể kết nối tới máy chủ để tải dữ liệu cẩm nang và văn bản.');
      } finally {
        setLoading(false);
      }
    },
    [token, activeAudience]
  );

  useEffect(() => {
    setSelectedTopic('ALL');
    if (!pendingTargetCodeRef.current) {
      setIsDetailMode(false);
      setSelectedLegalNode(null);
    }
    fetchVaultData(selectedVault, submittedQuery);
  }, [selectedVault, activeAudience, submittedQuery, fetchVaultData]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsDetailMode(false);
    setSelectedLegalNode(null);
    setSubmittedQuery(searchQuery);
  };

  const getItemTopic = (item: any): string => {
    if (selectedVault === 4) return item.topicCategory || 'Cẩm nang thực hành';
    if (selectedVault === 1) return item.chapterRef || item.docNumber || 'Văn bản pháp luật';
    if (selectedVault === 2) return item.category || 'Tài liệu chuyên gia';
    return item.topicTag || 'Lịch sử hỏi đáp';
  };

  const topicOptions = useMemo(() => {
    const uniqueTopics = Array.from(
      new Set(items.map((item) => getItemTopic(item)).filter(Boolean))
    );
    return [
      { value: 'ALL', label: 'Tất cả chủ đề' },
      ...uniqueTopics.map((tp) => ({ value: tp, label: tp })),
    ];
  }, [items, selectedVault]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (validityFilter !== 'ALL' && getItemValidityGroup(selectedVault, item) !== validityFilter) {
        return false;
      }
      if (selectedTopic !== 'ALL' && getItemTopic(item) !== selectedTopic) {
        return false;
      }
      return true;
    });
  }, [items, validityFilter, selectedTopic, selectedVault]);

  useEffect(() => {
    if (selectedVault === 4) {
      if (filteredItems.length === 0) {
        setSelectedHandbook(null);
      } else if (
        !selectedHandbook ||
        !filteredItems.some((h: PracticeHandbook) => h.handbookCode === selectedHandbook.handbookCode)
      ) {
        setSelectedHandbook(filteredItems[0]);
      }
    }
  }, [filteredItems, selectedVault, selectedHandbook]);

  const openHandbookDetail = (hb: PracticeHandbook) => {
    savedScrollYRef.current = window.scrollY;
    setSelectedHandbook(hb);
    setIsDetailMode(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openLegalDetail = (ln: LegalNode) => {
    savedScrollYRef.current = window.scrollY;
    setSelectedLegalNode(ln);
    setIsDetailMode(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleReturnToList = () => {
    setIsDetailMode(false);
    setSelectedLegalNode(null);
    const restoreY = savedScrollYRef.current;
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: restoreY, behavior: 'auto' });
    });
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setSubmittedQuery('');
    setValidityFilter('ALL');
    setSelectedTopic('ALL');
  };

  const vaultTabs: Array<{ id: VaultTabId; label: string }> = [
    { id: '4', label: 'Cẩm nang thực hành' },
    { id: '1', label: 'Văn bản pháp luật' },
    ...(!isCustomerRole
      ? [
          { id: '2' as const, label: 'Tài liệu chuyên gia (Kho 2)' },
          { id: '3' as const, label: 'Lịch sử hỏi đáp (Kho 3)' },
        ]
      : []),
  ];

  // Breadcrumb 2 cấp cho màn chi tiết văn bản / chi tiết cẩm nang (C3)
  const detailBreadcrumb: BreadcrumbItem[] | undefined =
    isDetailMode && selectedVault === 4 && selectedHandbook
      ? [
          { label: 'Cẩm nang và văn bản', onClick: handleReturnToList },
          { label: 'Cẩm nang thực hành', onClick: handleReturnToList },
          { label: selectedHandbook.title },
        ]
      : isDetailMode && selectedVault === 1 && selectedLegalNode
      ? [
          { label: 'Cẩm nang và văn bản', onClick: handleReturnToList },
          { label: 'Văn bản pháp luật', onClick: handleReturnToList },
          { label: `${selectedLegalNode.docNumber} · ${selectedLegalNode.nodeCode}` },
        ]
      : undefined;

  return (
    <div className="max-w-6xl mx-auto space-y-[var(--density-section-gap)]">
      <PageHeader
        title="Cẩm nang và văn bản"
        description={`Tra cứu hướng dẫn thực hành, biểu mẫu và điều khoản pháp luật thuế cho nhóm ${formatAudienceLabel(
          activeAudience
        )}.`}
        breadcrumb={detailBreadcrumb}
      />

      {/* Thanh bộ lọc: Tình trạng hiệu lực đặt đầu tiên và luôn nhìn thấy (D4) */}
      <Card>
        <div className="space-y-4">
          <Tabs<VaultTabId>
            activeId={String(selectedVault) as VaultTabId}
            ariaLabel="Chọn danh mục tài liệu"
            onChange={(nextId) => {
              setSelectedVault(Number(nextId) as 1 | 2 | 3 | 4);
              setIsDetailMode(false);
              setSelectedLegalNode(null);
            }}
            items={vaultTabs}
          />

          <form
            onSubmit={handleSearchSubmit}
            className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            {/* Yêu cầu D4: Bộ lọc theo tình trạng hiệu lực đặt ở vị trí lọc đầu tiên */}
            <div className="md:col-span-3">
              <Select
                label="Tình trạng hiệu lực"
                value={validityFilter}
                onChange={(e) => {
                  setValidityFilter(e.target.value as ValidityFilter);
                  setIsDetailMode(false);
                }}
                options={[
                  { value: 'ALL', label: 'Tất cả tình trạng' },
                  { value: 'ACTIVE', label: formatDocStatusLabel('ACTIVE') },
                  { value: 'NEEDS_REVIEW', label: formatDocStatusLabel('NEEDS_REVIEW') },
                  { value: 'AMENDED', label: formatDocStatusLabel('AMENDED') },
                  { value: 'EXPIRED', label: formatDocStatusLabel('EXPIRED') },
                ]}
              />
            </div>

            <div className="md:col-span-4">
              <SearchInput
                label="Tìm kiếm cẩm nang hoặc văn bản"
                value={searchQuery}
                onChange={setSearchQuery}
                onClear={() => setSubmittedQuery('')}
                placeholder="Nhập từ khóa, số hiệu văn bản..."
              />
            </div>

            <div className="md:col-span-3">
              <Select
                label="Lọc theo chủ đề"
                value={selectedTopic}
                onChange={(e) => {
                  setSelectedTopic(e.target.value);
                  setIsDetailMode(false);
                }}
                options={topicOptions}
              />
            </div>

            <div className="md:col-span-2">
              <Button
                type="submit"
                variant="primary"
                fullWidth
                loading={loading}
                icon={<Search className="w-4 h-4" />}
              >
                Tìm kiếm
              </Button>
            </div>
          </form>
        </div>
      </Card>

      {loading && (
        <Card>
          <div className="space-y-3" role="status" aria-live="polite">
            <p className="text-sm font-medium text-text-secondary">
              Đang tải dữ liệu cẩm nang và văn bản...
            </p>
            <Skeleton lines={4} />
          </div>
        </Card>
      )}

      {!loading && loadError && (
        <Alert
          variant="danger"
          title="Không thể tải dữ liệu"
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchVaultData(selectedVault, submittedQuery)}
              icon={<RotateCcw className="w-4 h-4" />}
            >
              Thử lại
            </Button>
          }
        >
          {loadError}
        </Alert>
      )}

      {/* KHO 4: CẨM NANG THỰC HÀNH */}
      {!loading && !loadError && selectedVault === 4 && (
        filteredItems.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="w-6 h-6" />}
            title="Chưa có bài cẩm nang phù hợp"
            description="Không tìm thấy bài cẩm nang thực hành nào khớp với tình trạng hiệu lực, từ khóa hoặc chủ đề đang chọn."
            actionLabel="Xóa bộ lọc"
            onAction={handleResetFilters}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div
              className={`${
                isDetailMode ? 'hidden lg:block' : 'block'
              } lg:col-span-4 space-y-3`}
            >
              <div className="text-sm font-bold text-text-secondary">
                Danh sách bài cẩm nang ({filteredItems.length} bài)
              </div>
              {filteredItems.map((hb: PracticeHandbook) => {
                const isSelected = selectedHandbook?.handbookCode === hb.handbookCode;
                const isExpired = String(hb.publishStatus) === 'EXPIRED';
                return (
                  <Button
                    key={hb.handbookCode}
                    variant="outline"
                    fullWidth
                    onClick={() => openHandbookDetail(hb)}
                    className={`!h-auto !p-4 !block !whitespace-normal text-left space-y-2 ${
                      isExpired
                        ? '!border-dashed !border-danger-border !bg-danger-soft/40'
                        : isSelected
                        ? '!bg-primary-soft !border-primary'
                        : '!bg-surface !border-border hover:!bg-surface-muted'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-semibold text-primary-text">{hb.topicCategory}</span>
                      <Badge
                        tone={
                          isExpired
                            ? 'danger'
                            : hb.publishStatus === 'NEEDS_REVIEW'
                            ? 'warning'
                            : 'success'
                        }
                      >
                        {formatDocStatusLabel(hb.publishStatus)}
                      </Badge>
                    </div>
                    <div
                      className={`text-base font-bold text-text-primary ${
                        isExpired ? 'line-through decoration-danger' : ''
                      }`}
                    >
                      {hb.title}
                    </div>
                    <p className="text-sm font-normal text-text-secondary line-clamp-2">
                      {hb.summary}
                    </p>
                  </Button>
                );
              })}

              {/* Vị trí quảng cáo KNOWLEDGE_INLINE: tối đa 1 vị trí trong danh sách cẩm nang, không xen vào nội dung văn bản luật */}
              <AdBannerSlot
                slot="KNOWLEDGE_INLINE"
                screen="HANDBOOK_DOCS"
                authToken={token}
                userRole={user.role}
                planCode={planCode}
                onNavigateInternal={onNavigateInternal}
              />
            </div>

            {selectedHandbook && (
              <div
                className={`${
                  isDetailMode ? 'block' : 'hidden lg:block'
                } lg:col-span-8 space-y-4 min-w-0`}
              >
                <div className="lg:hidden">
                  <Button
                    variant="outline"
                    onClick={handleReturnToList}
                    icon={<ChevronLeft className="w-4 h-4" />}
                  >
                    Quay lại danh sách cẩm nang
                  </Button>
                </div>

                <Card className="space-y-5">
                  <div className="pb-4 border-b border-border space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-secondary">
                      <span>
                        Chủ đề:{' '}
                        <strong className="text-text-primary">
                          {selectedHandbook.topicCategory}
                        </strong>{' '}
                        · Mã bài:{' '}
                        <span className="font-mono text-text-primary">
                          {selectedHandbook.handbookCode}
                        </span>
                      </span>
                      <Badge
                        tone={
                          String(selectedHandbook.publishStatus) === 'EXPIRED'
                            ? 'danger'
                            : selectedHandbook.publishStatus === 'NEEDS_REVIEW'
                            ? 'warning'
                            : 'success'
                        }
                      >
                        {formatDocStatusLabel(selectedHandbook.publishStatus)}
                      </Badge>
                    </div>
                    <h2 className="text-xl font-bold text-text-primary font-display">
                      {selectedHandbook.title}
                    </h2>
                    {String(selectedHandbook.publishStatus) === 'EXPIRED' && (
                      <Alert variant="danger" title="Tài liệu đã hết hiệu lực">
                        Hướng dẫn này đã hết hiệu lực áp dụng. Vui lòng chỉ tham khảo để đối chiếu kỳ
                        tính thuế cũ.
                      </Alert>
                    )}
                    {selectedHandbook.reviewReason && (
                      <Alert variant="warning">{selectedHandbook.reviewReason}</Alert>
                    )}
                  </div>

                  <div className="p-4 bg-surface-muted border border-border rounded-md space-y-1.5">
                    <div className="flex items-center gap-2 text-sm font-bold text-text-primary">
                      <Volume2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                      <span>Tóm tắt nhanh (60 giây):</span>
                    </div>
                    <p className="text-base text-text-secondary leading-relaxed">
                      &ldquo;{selectedHandbook.audioSummaryScript}&rdquo;
                    </p>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-base font-bold text-text-primary">1. Các bước thực hiện</h3>
                    <div className="text-base text-text-primary whitespace-pre-line leading-relaxed pt-1">
                      {selectedHandbook.stepByStepGuide}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-border">
                    {(() => {
                      let checklistItems: string[] = [];
                      try {
                        checklistItems = JSON.parse(selectedHandbook.documentChecklist || '[]');
                      } catch {
                        checklistItems = [];
                      }
                      const checkedCount = checklistItems.filter(
                        (_, idx) => checkedDocs[`${selectedHandbook.handbookCode}_${idx}`]
                      ).length;

                      return (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-base font-bold text-text-primary">
                              2. Hồ sơ cần chuẩn bị
                            </h3>
                            {checklistItems.length > 0 && (
                              <Badge
                                tone={
                                  checkedCount === checklistItems.length ? 'success' : 'neutral'
                                }
                              >
                                Đã chuẩn bị {checkedCount}/{checklistItems.length}
                              </Badge>
                            )}
                          </div>
                          <div className="space-y-2">
                            {checklistItems.map((ck: string, i: number) => {
                              const itemKey = `${selectedHandbook.handbookCode}_${i}`;
                              const isChecked = Boolean(checkedDocs[itemKey]);
                              return (
                                <Checkbox
                                  key={itemKey}
                                  id={`chk-${itemKey}`}
                                  boxed
                                  checked={isChecked}
                                  onChange={() => toggleChecklistItem(itemKey)}
                                  label={ck}
                                />
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}

                    <div className="space-y-3">
                      <h3 className="text-base font-bold text-text-primary">
                        3. Biểu mẫu tờ khai và sổ sách
                      </h3>
                      <ul className="space-y-2 text-sm text-text-primary">
                        {JSON.parse(selectedHandbook.templateForms || '[]').map(
                          (fm: string, i: number) => (
                            <li
                              key={i}
                              className="p-3 rounded-md bg-surface-muted border border-border flex items-start gap-2.5"
                            >
                              <FileText
                                className="w-4 h-4 text-primary shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                              <span>{fm}</span>
                            </li>
                          )
                        )}
                      </ul>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-border space-y-2">
                    <h3 className="text-base font-bold text-text-primary">
                      4. Tình huống thực tế và căn cứ pháp lý
                    </h3>
                    <p className="text-base text-text-secondary leading-relaxed">
                      {selectedHandbook.practicalScenario}
                    </p>
                    <div className="pt-1 text-sm text-text-secondary">
                      Căn cứ văn bản pháp luật:{' '}
                      <span className="font-mono text-text-primary break-all sm:break-normal">
                        {JSON.parse(selectedHandbook.legalNodeCodes || '[]').join(' · ')}
                      </span>
                    </div>
                  </div>

                  {/* Phần lưu ý quyết toán chuyên sâu (kiểm soát quyền lợi theo gói phía máy chủ) */}
                  <div className="pt-4 border-t border-border space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-text-primary">
                        5. Lưu ý chuyên sâu & kinh nghiệm quyết toán
                      </h3>
                      {deepNotes === null && (
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={deepNotesLoading}
                          icon={<Lock className="w-4 h-4" />}
                          onClick={() => handleLoadDeepContent(selectedHandbook.handbookCode)}
                        >
                          Xem phân tích chuyên sâu
                        </Button>
                      )}
                    </div>
                    {deepNotes === null ? (
                      <p className="text-sm text-text-secondary">
                        Tổng hợp các điểm thường bị cơ quan thuế lưu ý khi kiểm tra hồ sơ thực tế (mở khóa từ Gói Nâng cao trở lên).
                      </p>
                    ) : deepNotes.length === 0 ? (
                      <p className="text-sm text-text-secondary">
                        Chưa có lưu ý quyết toán bổ sung nào cho chuyên đề này.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {deepNotes.map((note, idx) => (
                          <div
                            key={idx}
                            className="p-3.5 rounded-md border border-border bg-surface-muted/50 space-y-1.5 text-sm"
                          >
                            <div className="font-bold text-text-primary">{note.title}</div>
                            <p className="text-text-secondary leading-relaxed">{note.summary}</p>
                            {note.riskWarning && (
                              <p className="text-warning-text font-medium">
                                Lưu ý rủi ro: {note.riskWarning}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </Card>
              </div>
            )}
          </div>
        )
      )}

      {/* KHO 1: VĂN BẢN PHÁP LUẬT (có màn chi tiết + Breadcrumb + phân biệt rõ văn bản hết hiệu lực) */}
      {!loading && !loadError && selectedVault === 1 && (
        isDetailMode && selectedLegalNode ? (
          <div className="space-y-4">
            <div>
              <Button
                variant="outline"
                onClick={handleReturnToList}
                icon={<ChevronLeft className="w-4 h-4" />}
              >
                Quay lại danh sách văn bản
              </Button>
            </div>
            <Card className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-border">
                <div className="text-sm text-text-secondary">
                  Số hiệu:{' '}
                  <span className="font-mono font-bold text-primary-text">
                    {selectedLegalNode.docNumber}
                  </span>{' '}
                  · Mã điều khoản:{' '}
                  <span className="font-mono font-semibold text-text-primary">
                    {selectedLegalNode.nodeCode}
                  </span>
                </div>
                <Badge
                  tone={
                    selectedLegalNode.status === 'ACTIVE'
                      ? 'success'
                      : selectedLegalNode.status === 'AMENDED' ||
                        String(selectedLegalNode.status) === 'NEEDS_REVIEW'
                      ? 'warning'
                      : 'danger'
                  }
                >
                  {formatDocStatusLabel(selectedLegalNode.status)}
                </Badge>
              </div>

              {selectedLegalNode.status === 'EXPIRED' && (
                <Alert variant="danger" title="Điều khoản đã hết hiệu lực">
                  Điều khoản này đã hết hiệu lực áp dụng
                  {selectedLegalNode.effectiveTo
                    ? ` kể từ ngày ${selectedLegalNode.effectiveTo}`
                    : ''}
                  . Chỉ dùng để tra cứu hồ sơ thuộc kỳ tính thuế trước thời điểm hết hiệu lực.
                </Alert>
              )}

              <h2 className="text-xl font-bold text-text-primary font-display">
                {selectedLegalNode.title}
              </h2>

              <div className="text-sm text-text-secondary">
                {selectedLegalNode.chapterRef} · {selectedLegalNode.articleRef} ·{' '}
                {selectedLegalNode.clauseRef} · Hiệu lực từ: {selectedLegalNode.effectiveFrom}{' '}
                {selectedLegalNode.effectiveTo
                  ? `đến ${selectedLegalNode.effectiveTo}`
                  : '(Hiện hành)'}
              </div>

              <div className="p-4 rounded-md bg-surface-muted border border-border text-base text-text-primary leading-relaxed whitespace-pre-line">
                {selectedLegalNode.content}
              </div>
            </Card>
          </div>
        ) : (
          <div className="space-y-6">
            <Card
              title={`Văn bản pháp luật thuế (${filteredItems.length} điều khoản)`}
              subtitle="Bấm vào từng điều khoản để xem chi tiết đầy đủ và lịch sử hiệu lực"
            >
              {filteredItems.length === 0 ? (
                <EmptyState
                  icon={<Scale className="w-6 h-6" />}
                  title="Không tìm thấy điều khoản pháp luật"
                  description="Không có điều khoản nào khớp với tình trạng hiệu lực, từ khóa hoặc chủ đề đang chọn."
                  actionLabel="Xóa bộ lọc"
                  onAction={handleResetFilters}
                />
              ) : (
                <div className="divide-y divide-border">
                  {filteredItems.map((ln: LegalNode) => {
                    const isExpired = ln.status === 'EXPIRED';
                    return (
                      <div
                        key={ln.nodeCode}
                        className={`py-4 first:pt-0 last:pb-0 space-y-2 ${
                          isExpired
                            ? 'bg-danger-soft/35 -mx-3 px-3 rounded-md border border-dashed border-danger-border my-2'
                            : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span
                            className={`font-bold ${
                              isExpired
                                ? 'text-danger-text line-through decoration-danger'
                                : 'text-primary-text'
                            }`}
                          >
                            Số hiệu: <span className="font-mono">{ln.docNumber}</span> · Mã:{' '}
                            <span className="font-mono">{ln.nodeCode}</span>
                          </span>
                          <Badge
                            tone={
                              ln.status === 'ACTIVE'
                                ? 'success'
                                : ln.status === 'AMENDED' || String(ln.status) === 'NEEDS_REVIEW'
                                ? 'warning'
                                : 'danger'
                            }
                          >
                            {formatDocStatusLabel(ln.status)}
                          </Badge>
                        </div>

                        {isExpired && (
                          <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-danger-text">
                            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>
                              Văn bản đã hết hiệu lực — chỉ dùng để tra cứu kỳ tính thuế cũ
                            </span>
                          </div>
                        )}

                        <div className="text-sm text-text-secondary">
                          {ln.chapterRef} · {ln.articleRef} · {ln.clauseRef} · Hiệu lực từ:{' '}
                          {ln.effectiveFrom}{' '}
                          {ln.effectiveTo ? `đến ${ln.effectiveTo}` : '(Hiện hành)'}
                        </div>
                        <div className="text-base font-bold text-text-primary">{ln.title}</div>
                        <p className="text-base text-text-secondary leading-relaxed line-clamp-3">
                          {ln.content}
                        </p>
                        <div className="pt-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openLegalDetail(ln)}
                          >
                            Xem chi tiết điều khoản
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            {edges.length > 0 && (
              <Card title="Quan hệ sửa đổi, bổ sung và thay thế giữa các văn bản">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {edges.map((ed) => (
                    <div
                      key={ed.id}
                      className="p-4 rounded-md bg-surface-muted border border-border text-sm space-y-1.5"
                    >
                      <div className="font-bold text-text-primary break-words">
                        <span className="font-mono">{ed.sourceNodeCode}</span> —{' '}
                        {formatLegalRelationLabel(ed.relationType)} →{' '}
                        <span className="font-mono">{ed.targetNodeCode}</span>
                      </div>
                      <p className="text-text-secondary leading-relaxed">{ed.description}</p>
                      <div className="text-text-secondary tabular-nums">
                        Hiệu lực từ: {ed.effectiveDate}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </div>
        )
      )}

      {/* KHO 2: TÀI LIỆU CHUYÊN GIA (CHỈ NHÂN SỰ NỘI BỘ) */}
      {!loading && !loadError && !isCustomerRole && selectedVault === 2 && (
        <Card title="Kho 2 – Tài liệu chuyên gia và kinh nghiệm quyết toán (Lưu hành nội bộ)">
          {filteredItems.length === 0 ? (
            <EmptyState
              icon={<Lock className="w-6 h-6" />}
              title="Không có tài liệu chuyên gia phù hợp"
              description="Không tìm thấy tài liệu chuyên gia nào khớp với từ khóa hoặc bộ lọc đang chọn."
              actionLabel="Xóa bộ lọc"
              onAction={handleResetFilters}
            />
          ) : (
            <div className="divide-y divide-border">
              {filteredItems.map((doc: ExpertDoc) => (
                <div key={doc.docCode} className="py-5 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-secondary">
                    <span>
                      Mã tài liệu:{' '}
                      <span className="font-mono font-semibold text-text-primary">
                        {doc.docCode}
                      </span>{' '}
                      · Chủ đề: {doc.category} · Đối tượng: {formatAudienceLabel(doc.audienceScope)}
                    </span>
                    <Badge tone="warning">{formatSensitivityLabel(doc.sensitivity)}</Badge>
                  </div>
                  <h3 className="text-lg font-bold text-text-primary">{doc.title}</h3>
                  <p className="text-base text-text-secondary">{doc.summary}</p>
                  <div className="p-4 bg-surface-muted border border-border rounded-md text-base text-text-primary whitespace-pre-line leading-relaxed">
                    {doc.detailedGuidance}
                  </div>
                  <Alert variant="warning" title="Lưu ý rủi ro thanh tra">
                    {doc.riskWarning}
                  </Alert>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* KHO 3: LỊCH SỬ HỎI ĐÁP (CHỈ NHÂN SỰ NỘI BỘ) */}
      {!loading && !loadError && !isCustomerRole && selectedVault === 3 && (
        <Card title="Kho 3 – Lịch sử hỏi đáp đã ẩn thông tin cá nhân (Lưu hành nội bộ)">
          {filteredItems.length === 0 ? (
            <EmptyState
              icon={<Lock className="w-6 h-6" />}
              title="Không có bản ghi lịch sử tư vấn"
              description="Chưa có bản ghi hỏi đáp nào khớp với điều kiện tìm kiếm."
              actionLabel="Xóa bộ lọc"
              onAction={handleResetFilters}
            />
          ) : (
            <div className="divide-y divide-border">
              {filteredItems.map((qa: QaCallRecord) => (
                <div key={qa.recordCode} className="py-5 first:pt-0 last:pb-0 space-y-2.5 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-text-secondary">
                    <span>
                      Mã bản ghi:{' '}
                      <span className="font-mono font-semibold text-text-primary">
                        {qa.recordCode}
                      </span>{' '}
                      · Ngày giải đáp: {qa.answeredDate} · Đối tượng:{' '}
                      {formatAudienceLabel(qa.audienceScope)}
                    </span>
                    <Badge tone={qa.reviewStatus === 'NEEDS_REVIEW' ? 'warning' : 'success'}>
                      {formatDocStatusLabel(qa.reviewStatus)}
                    </Badge>
                  </div>
                  <div className="text-base font-bold text-text-primary">{qa.topicTag}</div>
                  <div className="p-3.5 bg-surface-muted border border-border rounded-md text-base text-text-primary">
                    <strong>Câu hỏi (đã ẩn thông tin cá nhân):</strong> {qa.anonymizedQuestion}
                  </div>
                  <div className="p-3.5 bg-surface-muted border border-border rounded-md text-base text-text-primary">
                    <strong>Nội dung trao đổi:</strong> {qa.anonymizedTranscript}
                  </div>
                  <div className="text-base text-text-primary">
                    <strong>Kết luận chuyên gia ({qa.handledBy}):</strong> {qa.expertResolution}
                  </div>
                  <div className="text-sm text-text-secondary">
                    Mã điều khoản liên kết:{' '}
                    <span className="font-mono text-text-primary break-all sm:break-normal">
                      {JSON.parse(qa.legalNodeCodes || '[]').join(', ')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
};

export default KnowledgeVaultsView;
