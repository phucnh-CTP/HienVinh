// src/labels.ts
/**
 * Tập trung toàn bộ chuỗi trạng thái, nhãn vai trò, đối tượng và thuật ngữ tiếng Việt
 * Quy tắc:
 * - Tiếng Việt đời thường, viết hoa kiểu câu (sentence case), không viết in hoa toàn bộ.
 * - Chuẩn hóa thuật ngữ:
 *   + Diagnostic Triage -> "Cần thêm vài thông tin"
 *   + Context Card -> "Tóm tắt gửi chuyên gia"
 *   + TIER_1_AGENT -> "Tư vấn viên"
 *   + TIER_2_EXPERT -> "Chuyên gia thuế"
 *   + Guardrail -> "Cảnh báo rủi ro"
 *   + PII Masking -> "Đã ẩn thông tin cá nhân"
 *   + NEEDS_REVIEW -> "Đang rà soát do luật thay đổi"
 */

export const TERM_LABELS = {
  diagnosticTriage: 'Cần thêm vài thông tin',
  contextCard: 'Tóm tắt gửi chuyên gia',
  tier1Agent: 'Tư vấn viên',
  tier2Expert: 'Chuyên gia thuế',
  guardrail: 'Cảnh báo rủi ro',
  piiMasking: 'Đã ẩn thông tin cá nhân',
  needsReview: 'Đang rà soát do luật thay đổi',
} as const;

export const AUDIENCE_LABELS: Record<string, string> = {
  SME: 'Doanh nghiệp vừa và nhỏ',
  HKD: 'Hộ kinh doanh',
  INDIVIDUAL: 'Cá nhân nộp thuế thu nhập cá nhân',
  BOTH: 'Nhiều nhóm đối tượng',
  ALL: 'Tất cả đối tượng',
};

export function formatAudienceLabel(audience?: string | null): string {
  if (!audience) return 'Doanh nghiệp vừa và nhỏ';
  return AUDIENCE_LABELS[audience] || 'Doanh nghiệp vừa và nhỏ';
}

export const ROLE_LABELS: Record<string, string> = {
  SME_USER: 'Kế toán doanh nghiệp vừa và nhỏ',
  HKD_USER: 'Chủ hộ kinh doanh',
  INDIVIDUAL_USER: 'Cá nhân nộp thuế',
  AGENT: 'Tư vấn viên',
  EDITOR: 'Biên tập viên nội dung',
  EXPERT: 'Chuyên gia thuế',
  ADMIN: 'Quản trị viên hệ thống',
};

export function formatRoleLabel(role?: string | null): string {
  if (!role) return 'Người dùng';
  return ROLE_LABELS[role] || 'Người dùng';
}

export const ROUTING_TIER_LABELS: Record<string, string> = {
  TIER_1_AGENT: 'Tư vấn viên',
  TIER_2_EXPERT: 'Chuyên gia thuế',
};

export function formatRoutingTierLabel(tier?: string | null): string {
  if (!tier) return 'Tư vấn viên';
  return ROUTING_TIER_LABELS[tier] || 'Tư vấn viên';
}

export const VAULT_LABELS: Record<string | number, string> = {
  1: 'Kho 1 - Văn bản pháp luật',
  2: 'Kho 2 - Tài liệu chuyên gia',
  3: 'Kho 3 - Lịch sử tư vấn',
  4: 'Kho 4 - Cẩm nang thực hành',
  VAULT_1_LEGAL: 'Kho 1 - Văn bản pháp luật',
  VAULT_2_EXPERT: 'Kho 2 - Tài liệu chuyên gia',
  VAULT_3_QA: 'Kho 3 - Lịch sử tư vấn',
  VAULT_4_HANDBOOK: 'Kho 4 - Cẩm nang thực hành',
};

export function formatVaultLabel(vault: string | number): string {
  return VAULT_LABELS[vault] || `Kho ${vault}`;
}

export const DOC_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Đang có hiệu lực',
  PUBLISHED: 'Đã xuất bản',
  NEEDS_REVIEW: 'Đang rà soát do luật thay đổi',
  AMENDED: 'Đã sửa đổi, bổ sung',
  EXPIRED: 'Hết hiệu lực',
  DRAFT: 'Bản nháp',
  APPROVED: 'Đã phê duyệt',
  INTERNAL_ONLY: 'Tài liệu nội bộ',
  VERIFIED: 'Đã kiểm chứng',
};

export function formatDocStatusLabel(status?: string | null): string {
  if (!status) return 'Đang có hiệu lực';
  return DOC_STATUS_LABELS[status] || 'Đang có hiệu lực';
}

export const STEP_STATUS_LABELS: Record<string, string> = {
  COMPLETED: 'Hoàn tất',
  WARNING: 'Cảnh báo rủi ro',
  ACTION_REQUIRED: 'Cần thêm vài thông tin',
  BLOCKED: 'Không đủ quyền truy cập',
};

export function formatStepStatusLabel(status?: string | null): string {
  if (!status) return 'Hoàn tất';
  return STEP_STATUS_LABELS[status] || 'Hoàn tất';
}

export const CONSULTATION_STATE_LABELS: Record<string, string> = {
  NEEDS_TRIAGE: 'Cần thêm vài thông tin',
  ANSWERED_WITH_CITATION: 'Đã trả lời kèm căn cứ pháp lý',
  GUARDRAIL_ESCALATED: 'Cảnh báo rủi ro - Đề xuất chuyển chuyên gia thuế',
};

export function formatConsultationStateLabel(state?: string | null): string {
  if (!state) return 'Đã trả lời kèm căn cứ pháp lý';
  return CONSULTATION_STATE_LABELS[state] || 'Đã trả lời kèm căn cứ pháp lý';
}

export const TICKET_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Đang chờ tiếp nhận',
  IN_PROGRESS: 'Đang tư vấn',
  ESCALATED_TO_EXPERT: 'Đã chuyển chuyên gia thuế',
  RESOLVED: 'Đã hoàn tất tư vấn',
  CLOSED: 'Đã đóng phiếu',
};

export function formatTicketStatusLabel(status?: string | null): string {
  if (!status) return 'Đang chờ tiếp nhận';
  return TICKET_STATUS_LABELS[status] || 'Đang chờ tiếp nhận';
}

export const TICKET_PRIORITY_LABELS: Record<string, string> = {
  LOW: 'Bình thường',
  NORMAL: 'Bình thường',
  MEDIUM: 'Quan trọng',
  HIGH: 'Ưu tiên cao',
  CRITICAL_LEGAL_RISK: 'Cảnh báo rủi ro cao',
};

export function formatTicketPriorityLabel(priority?: string | null): string {
  if (!priority) return 'Bình thường';
  return TICKET_PRIORITY_LABELS[priority] || 'Bình thường';
}

export const PIPELINE_STAGE_LABELS: Record<string, string> = {
  STT_TRANSCRIBED: 'Đã gỡ băng cuộc gọi',
  PII_MASKED: 'Đã ẩn thông tin cá nhân',
  PENDING_EDITOR_REVIEW: 'Đang chờ biên tập viên rà soát',
  PENDING_EXPERT_APPROVAL: 'Đang chờ chuyên gia thuế phê duyệt',
  EXPERT_APPROVED_PUBLISHED: 'Đã phê duyệt và xuất bản cẩm nang',
};

export function formatPipelineStageLabel(stage?: string | null): string {
  if (!stage) return 'Đang chờ biên tập viên rà soát';
  return PIPELINE_STAGE_LABELS[stage] || 'Đang chờ biên tập viên rà soát';
}

export const LEGAL_RELATION_LABELS: Record<string, string> = {
  AMENDS: 'Sửa đổi, bổ sung một phần',
  REPLACES: 'Thay thế điều khoản',
  SUPERSEDES: 'Thay thế toàn bộ hiệu lực',
  GUIDES: 'Hướng dẫn thi hành',
};

export function formatLegalRelationLabel(relation?: string | null): string {
  if (!relation) return 'Sửa đổi, bổ sung một phần';
  return LEGAL_RELATION_LABELS[relation] || 'Sửa đổi, bổ sung một phần';
}

export const GUARDRAIL_DECISION_LABELS: Record<string, string> = {
  SAFE_ANSWER: 'Đủ căn cứ trả lời',
  ESCALATED_HIGH_RISK: 'Cảnh báo rủi ro - Chuyển chuyên gia thuế',
  BLOCKED_NAMESPACE: 'Từ chối truy cập ngoài phạm vi',
};

export function formatGuardrailDecisionLabel(decision?: string | null): string {
  if (!decision) return 'Đủ căn cứ trả lời';
  return GUARDRAIL_DECISION_LABELS[decision] || 'Đủ căn cứ trả lời';
}

export const SENSITIVITY_LABELS: Record<string, string> = {
  internal_only: 'Lưu hành nội bộ',
  INTERNAL_ONLY: 'Lưu hành nội bộ',
  public: 'Công khai',
  PUBLIC: 'Công khai',
};

export function formatSensitivityLabel(sensitivity?: string | null): string {
  if (!sensitivity) return 'Lưu hành nội bộ';
  return SENSITIVITY_LABELS[sensitivity] || 'Lưu hành nội bộ';
}
