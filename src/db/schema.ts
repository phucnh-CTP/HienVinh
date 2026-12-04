// src/db/schema.ts
import { integer, pgTable, serial, text, timestamp, boolean } from 'drizzle-orm/pg-core';

// 1. IAM & RBAC/ABAC Users Table
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase UID or internal account UID
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull(), // 'SME_USER' | 'HKD_USER' | 'AGENT' | 'EDITOR' | 'EXPERT' | 'ADMIN'
  audienceLock: text('audience_lock').notNull(), // 'SME' | 'HKD' | 'ALL'
  organizationName: text('organization_name').notNull(),
  taxCode: text('tax_code').notNull(),
  allowedVaults: text('allowed_vaults').notNull(), // JSON array e.g. "[1,4]" or "[1,2,3,4]"
  createdAt: timestamp('created_at').defaultNow(),
});

// 2. KHO 1: Văn bản Pháp luật (Phân cấp Văn bản -> Chương -> Điều -> Khoản -> Điểm)
export const vault1LegalNodes = pgTable('vault1_legal_nodes', {
  id: serial('id').primaryKey(),
  nodeCode: text('node_code').notNull().unique(), // e.g., 'TT40-2021-D4-K2'
  docNumber: text('doc_number').notNull(), // e.g., '40/2021/TT-BTC'
  docTitle: text('doc_title').notNull(),
  docType: text('doc_type').notNull(), // 'LUAT' | 'NGHI_DINH' | 'THONG_TU' | 'CONG_VAN'
  issuingBody: text('issuing_body').notNull(), // 'Quốc hội', 'Chính phủ', 'Bộ Tài chính', 'Tổng cục Thuế'
  levelType: text('level_type').notNull(), // 'DOCUMENT' | 'CHAPTER' | 'ARTICLE' | 'CLAUSE' | 'POINT'
  chapterRef: text('chapter_ref').notNull(),
  articleRef: text('article_ref').notNull(),
  clauseRef: text('clause_ref').notNull(),
  pointRef: text('point_ref').notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  issuedDate: text('issued_date').notNull(), // YYYY-MM-DD
  effectiveFrom: text('effective_from').notNull(), // YYYY-MM-DD
  effectiveTo: text('effective_to'), // null if still active, or YYYY-MM-DD
  audienceScope: text('audience_scope').notNull(), // 'SME' | 'HKD' | 'BOTH'
  geographicScope: text('geographic_scope').notNull(), // 'TOAN_QUOC' | 'DIA_PHUONG'
  status: text('status').notNull(), // 'ACTIVE' | 'AMENDED' | 'EXPIRED'
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 3. ĐỒ THỊ QUAN HỆ HIỆU LỰC VĂN BẢN (Legal Dependency Graph)
export const legalDependencyEdges = pgTable('legal_dependency_edges', {
  id: serial('id').primaryKey(),
  sourceNodeCode: text('source_node_code').notNull(), // Văn bản mới
  targetNodeCode: text('target_node_code').notNull(), // Văn bản bị sửa đổi/thay thế/hướng dẫn
  relationType: text('relation_type').notNull(), // 'SUPERSEDES' | 'AMENDS' | 'REPLACES' | 'IMPLEMENTS' | 'REFERENCES'
  description: text('description').notNull(),
  effectiveDate: text('effective_date').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

// 4. KHO 2: Tài liệu Chuyên gia (Bắt buộc sensitivity = 'internal_only')
export const vault2ExpertDocs = pgTable('vault2_expert_docs', {
  id: serial('id').primaryKey(),
  docCode: text('doc_code').notNull().unique(),
  title: text('title').notNull(),
  category: text('category').notNull(), // 'KINH_NGHIEM_QUYET_TOAN' | 'SLIDE_DAO_TAO' | 'LUU_Y_THANH_TRA' | 'TINH_HUONG_CHUYEN_SAU'
  audienceScope: text('audience_scope').notNull(), // 'SME' | 'HKD' | 'BOTH'
  summary: text('summary').notNull(),
  detailedGuidance: text('detailed_guidance').notNull(),
  riskWarning: text('risk_warning').notNull(),
  authorExpert: text('author_expert').notNull(),
  sensitivity: text('sensitivity').notNull().default('internal_only'), // Hard invariant: internal_only
  legalNodeCodes: text('legal_node_codes').notNull(), // JSON array of linked legal nodes
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 5. KHO 3: Lịch sử Q&A & Call Transcripts (Nội bộ, đã ẩn danh PII)
export const vault3QaCallHistory = pgTable('vault3_qa_call_history', {
  id: serial('id').primaryKey(),
  recordCode: text('record_code').notNull().unique(),
  audienceScope: text('audience_scope').notNull(), // 'SME' | 'HKD'
  topicTag: text('topic_tag').notNull(),
  anonymizedQuestion: text('anonymized_question').notNull(),
  anonymizedTranscript: text('anonymized_transcript').notNull(),
  expertResolution: text('expert_resolution').notNull(),
  answeredDate: text('answered_date').notNull(), // YYYY-MM-DD
  legalNodeCodes: text('legal_node_codes').notNull(), // JSON array of legal_node_ids
  sensitivity: text('sensitivity').notNull().default('internal_only'),
  reviewStatus: text('review_status').notNull().default('VALID'), // 'VALID' | 'NEEDS_REVIEW'
  handledBy: text('handled_by').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

// 6. KHO 4: Cẩm nang Thực hành (Kho ưu tiên cho Public AI sau khi đã PUBLISHED)
export const vault4Handbooks = pgTable('vault4_handbooks', {
  id: serial('id').primaryKey(),
  handbookCode: text('handbook_code').notNull().unique(),
  title: text('title').notNull(),
  audience: text('audience').notNull(), // 'SME' | 'HKD' (Hard isolated)
  topicCategory: text('topic_category').notNull(), // 'THUE_GTGT' | 'THUE_TNDN' | 'THUE_KHOAN_HKD' | 'HOA_DON_CHUNG_TU' | 'THUE_TNCN' | 'THUE_NHA_THAU'
  summary: text('summary').notNull(),
  stepByStepGuide: text('step_by_step_guide').notNull(), // Hướng dẫn thực hành từng bước
  documentChecklist: text('document_checklist').notNull(), // JSON array checklist chứng từ
  templateForms: text('template_forms').notNull(), // JSON array biểu mẫu đính kèm
  practicalScenario: text('practical_scenario').notNull(), // Tình huống thực tế minh họa
  audioSummaryScript: text('audio_summary_script').notNull(), // Kịch bản audio tóm tắt
  legalNodeCodes: text('legal_node_codes').notNull(), // JSON array nguồn pháp lý liên kết
  editorName: text('editor_name').notNull(),
  approverName: text('approver_name').notNull(),
  approvedAt: text('approved_at').notNull(),
  version: text('version').notNull(), // e.g., 'v2.4'
  publishStatus: text('publish_status').notNull(), // 'PUBLISHED' | 'NEEDS_REVIEW' | 'DRAFT' | 'APPROVED'
  reviewReason: text('review_reason'), // Ghi chú khi Đồ thị Pháp lý đánh dấu NEEDS_REVIEW
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 7. BẢNG QUY TẮC TÍNH THUẾ CÓ PHIÊN BẢN (Versioned Tax Rules for Deterministic Engine)
export const taxRules = pgTable('tax_rules', {
  id: serial('id').primaryKey(),
  ruleCode: text('rule_code').notNull().unique(),
  ruleVersion: text('rule_version').notNull(),
  taxCategory: text('tax_category').notNull(), // 'SME_VAT_CIT' | 'HKD_TT40' | 'LATE_PAYMENT_PIT' | 'FCT_SCT'
  audience: text('audience').notNull(), // 'SME' | 'HKD' | 'BOTH'
  title: text('title').notNull(),
  effectiveFrom: text('effective_from').notNull(), // YYYY-MM-DD
  effectiveTo: text('effective_to'), // YYYY-MM-DD or null
  legalBasis: text('legal_basis').notNull(),
  ruleConfigJson: text('rule_config_json').notNull(), // JSON deterministic parameters
  formulaDescription: text('formula_description').notNull(),
  isActive: boolean('is_active').notNull().default(true),
});

// 8. CALL CENTER TICKETS & CONTEXT CARDS (Định tuyến 2 tầng: Tầng 1 Agent -> Tầng 2 Expert)
export const callCenterTickets = pgTable('call_center_tickets', {
  id: serial('id').primaryKey(),
  ticketCode: text('ticket_code').notNull().unique(),
  createdByEmail: text('created_by_email'),
  createdByUid: text('created_by_uid'),
  customerName: text('customer_name').notNull(),
  customerTaxCode: text('customer_tax_code').notNull(),
  customerPhone: text('customer_phone').notNull(),
  audience: text('audience').notNull(), // 'SME' | 'HKD'
  transactionDate: text('transaction_date').notNull(),
  routingTier: text('routing_tier').notNull(), // 'TIER_1_AGENT' | 'TIER_2_EXPERT'
  priority: text('priority').notNull(), // 'NORMAL' | 'HIGH' | 'CRITICAL_LEGAL_RISK'
  status: text('status').notNull(), // 'QUEUED' | 'IN_PROGRESS' | 'ESCALATED_TO_EXPERT' | 'RESOLVED'
  subject: text('subject').notNull(),
  contextCardJson: text('context_card_json').notNull(), // Phiếu bối cảnh AI (câu hỏi, văn bản đã tra, lý do cảnh báo)
  agentNotes: text('agent_notes').notNull(),
  expertResolution: text('expert_resolution'),
  voipProvider: text('voip_provider').notNull(), // 'STRINGEE_ADAPTER' | 'OMICALL_ADAPTER' | 'FPT_SIP_ADAPTER'
  qualityScore: integer('quality_score'), // 1 - 5
  createdAt: timestamp('created_at').defaultNow(),
});

// 9. AUDIO-TO-KNOWLEDGE PIPELINE (Data Flywheel)
export const audioFlywheelPipeline = pgTable('audio_flywheel_pipeline', {
  id: serial('id').primaryKey(),
  jobCode: text('job_code').notNull().unique(),
  ticketCode: text('ticket_code').notNull(),
  audience: text('audience').notNull(), // 'SME' | 'HKD'
  topicCluster: text('topic_cluster').notNull(),
  weeklyCallCount: integer('weekly_call_count').notNull(), // >= 3 triggers Handbook Draft recommendation
  sttModelUsed: text('stt_model_used').notNull(), // 'Chirp-2 / Whisper Tax Hotwords Adapter'
  rawAudioMeta: text('raw_audio_meta').notNull(),
  piiMaskedTranscript: text('pii_masked_transcript').notNull(),
  piiEntitiesDetected: text('pii_entities_detected').notNull(), // JSON list of masked MST, Phone, Company
  aiHandbookDraftJson: text('ai_handbook_draft_json').notNull(),
  pipelineStage: text('pipeline_stage').notNull(), // 'STT_COMPLETED' | 'PII_MASKED' | 'AI_DRAFT_READY' | 'EDITOR_REVIEWED' | 'EXPERT_APPROVED_PUBLISHED'
  editorReviewer: text('editor_reviewer'),
  expertApprover: text('expert_approver'),
  publishedHandbookCode: text('published_handbook_code'),
  createdAt: timestamp('created_at').defaultNow(),
});

// 10. AUDIT TRAIL BẤT BIẾN (Immutable Legal & AI Consultation Audit Log)
export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  auditCode: text('audit_code').notNull().unique(),
  userEmail: text('user_email').notNull(),
  userRole: text('user_role').notNull(),
  audienceContext: text('audience_context').notNull(), // 'SME' | 'HKD'
  transactionDate: text('transaction_date').notNull(),
  actionType: text('action_type').notNull(), // 'AI_CONSULTATION' | 'TAX_CALCULATION' | 'LEGAL_GRAPH_CASCADE' | 'NAMESPACE_BLOCK' | 'FLYWHEEL_PUBLISH'
  rawInputMasked: text('raw_input_masked').notNull(),
  piiMaskedCount: integer('pii_masked_count').notNull(),
  citedLegalNodes: text('cited_legal_nodes').notNull(), // JSON array
  citedHandbookVersion: text('cited_handbook_version').notNull(),
  taxRuleVersionUsed: text('tax_rule_version_used').notNull(),
  taxCalculationResultJson: text('tax_calculation_result_json'),
  guardrailDecision: text('guardrail_decision').notNull(), // 'SAFE_ANSWER' | 'TRIAGE_CLARIFICATION' | 'ESCALATED_HIGH_RISK' | 'BLOCKED_NAMESPACE'
  finalResponseSummary: text('final_response_summary').notNull(),
  approvedBy: text('approved_by').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

// =========================================================================
// PHÂN HỆ THU PHÍ THEO GÓI DỊCH VỤ, GỌI CHUYÊN GIA & QUẢNG CÁO CÓ QUẢN TRỊ
// =========================================================================

// 11. CẤU HÌNH GÓI DỊCH VỤ (BASIC / ADVANCED / SPECIAL) - Không hard-code giá/hạn mức trong nghiệp vụ
export const servicePlans = pgTable('service_plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // 'BASIC' | 'ADVANCED' | 'SPECIAL'
  name: text('name').notNull(),
  shortDescription: text('short_description').notNull(),
  monthlyPriceVnd: integer('monthly_price_vnd').notNull(),
  yearlyPriceVnd: integer('yearly_price_vnd').notNull(),
  featuresJson: text('features_json').notNull(), // JSON array of feature descriptions
  aiMonthlyLimit: integer('ai_monthly_limit').notNull(), // -1 = không giới hạn
  savedCalcLimit: integer('saved_calc_limit').notNull(), // -1 = không giới hạn
  expertCallMinutesLimit: integer('expert_call_minutes_limit').notNull(),
  priorityTicketLimit: integer('priority_ticket_limit').notNull(), // -1 = không giới hạn
  hasDeepContent: boolean('has_deep_content').notNull().default(false),
  hasExportPdf: boolean('has_export_pdf').notNull().default(false),
  hasDirectExpertCall: boolean('has_direct_expert_call').notNull().default(false),
  hasAdsRemoved: boolean('has_ads_removed').notNull().default(false),
  slaText: text('sla_text').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  displayOrder: integer('display_order').notNull().default(1),
  badgeLabel: text('badge_label'), // VD: 'Phổ biến nhất'
  gracePeriodDays: integer('grace_period_days').notNull().default(3),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 12. LỊCH SỬ THAY ĐỔI GIÁ & CẤU HÌNH GÓI
export const planConfigHistory = pgTable('plan_config_history', {
  id: serial('id').primaryKey(),
  planCode: text('plan_code').notNull(),
  changedByEmail: text('changed_by_email').notNull(),
  changedByName: text('changed_by_name').notNull(),
  reason: text('reason').notNull(),
  beforeJson: text('before_json').notNull(),
  afterJson: text('after_json').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

// 13. THUÊ BAO HIỆN TẠI CỦA NGƯỜI DÙNG
export const userSubscriptions = pgTable('user_subscriptions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull().unique(),
  userEmail: text('user_email').notNull().unique(),
  userUid: text('user_uid').notNull(),
  planCode: text('plan_code').notNull().default('BASIC'),
  billingCycle: text('billing_cycle').notNull().default('MONTHLY'), // 'MONTHLY' | 'YEARLY'
  status: text('status').notNull().default('ACTIVE'), // 'ACTIVE' | 'GRACE_PERIOD' | 'EXPIRED' | 'CANCELLED'
  pendingPlanCode: text('pending_plan_code'),
  pendingBillingCycle: text('pending_billing_cycle'),
  autoRenew: boolean('auto_renew').notNull().default(false),
  autoRenewConsentAt: timestamp('auto_renew_consent_at'),
  startedAt: timestamp('started_at').defaultNow(),
  expiresAt: timestamp('expires_at'),
  graceEndsAt: timestamp('grace_ends_at'),
  cancelledAt: timestamp('cancelled_at'),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 14. GIAO DỊCH THANH TOÁN (Không bao giờ lưu số thẻ/CVV)
export const paymentTransactions = pgTable('payment_transactions', {
  id: serial('id').primaryKey(),
  transactionCode: text('transaction_code').notNull().unique(),
  userId: integer('user_id').notNull(),
  userEmail: text('user_email').notNull(),
  planCode: text('plan_code').notNull(),
  billingCycle: text('billing_cycle').notNull(), // 'MONTHLY' | 'YEARLY'
  provider: text('provider').notNull(), // 'VNPAY' | 'MOMO' | 'VIETQR'
  isMock: boolean('is_mock').notNull().default(true),
  baseAmountVnd: integer('base_amount_vnd').notNull(),
  prorationCreditVnd: integer('proration_credit_vnd').notNull().default(0),
  vatAmountVnd: integer('vat_amount_vnd').notNull().default(0),
  totalAmountVnd: integer('total_amount_vnd').notNull(),
  status: text('status').notNull().default('PENDING'), // 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'EXPIRED' | 'CANCELLED'
  autoRenewRequested: boolean('auto_renew_requested').notNull().default(false),
  expiresAt: timestamp('expires_at').notNull(),
  paidAt: timestamp('paid_at'),
  webhookVerified: boolean('webhook_verified').notNull().default(false),
  webhookEventId: text('webhook_event_id'),
  reconciliationJson: text('reconciliation_json'),
  createdAt: timestamp('created_at').defaultNow(),
});

// 15. BỘ ĐẾM LƯỢT SỬ DỤNG THEO THÁNG (AI, phút gọi chuyên gia, phiếu ưu tiên)
export const monthlyUsageCounters = pgTable('monthly_usage_counters', {
  id: serial('id').primaryKey(),
  counterKey: text('counter_key').notNull().unique(), // `${userEmail}::${yearMonth}`
  userId: integer('user_id').notNull(),
  userEmail: text('user_email').notNull(),
  yearMonth: text('year_month').notNull(), // 'YYYY-MM'
  aiQueriesUsed: integer('ai_queries_used').notNull().default(0),
  expertCallMinutesUsed: integer('expert_call_minutes_used').notNull().default(0),
  priorityTicketsUsed: integer('priority_tickets_used').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 16. BẢNG TÍNH THUẾ ĐÃ LƯU PHÍA MÁY CHỦ (Để kiểm soát hạn mức lưu theo gói)
export const savedTaxCalculations = pgTable('saved_tax_calculations', {
  id: serial('id').primaryKey(),
  calcCode: text('calc_code').notNull().unique(),
  userId: integer('user_id').notNull(),
  userEmail: text('user_email').notNull(),
  label: text('label').notNull(),
  category: text('category').notNull(),
  audience: text('audience').notNull(),
  transactionDate: text('transaction_date').notNull(),
  totalTaxPayableVnd: integer('total_tax_payable_vnd').notNull().default(0),
  payloadJson: text('payload_json').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

// 17. CẤU HÌNH THANH TOÁN, CUỘC GỌI & VỊ TRÍ QUẢNG CÁO
export const billingConfig = pgTable('billing_config', {
  id: serial('id').primaryKey(),
  configKey: text('config_key').notNull().unique(), // 'DEFAULT'
  vnpayEnabled: boolean('vnpay_enabled').notNull().default(true),
  momoEnabled: boolean('momo_enabled').notNull().default(true),
  vietqrEnabled: boolean('vietqr_enabled').notNull().default(true),
  vatEnabled: boolean('vat_enabled').notNull().default(true),
  vatRatePercent: integer('vat_rate_percent').notNull().default(10),
  gracePeriodDays: integer('grace_period_days').notNull().default(3),
  callNowEnabled: boolean('call_now_enabled').notNull().default(true),
  callScheduleEnabled: boolean('call_schedule_enabled').notNull().default(true),
  adSlotsConfigJson: text('ad_slots_config_json').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 18. THÔNG BÁO VÒNG ĐỜI THUÊ BAO & HẠN MỨC TRONG ỨNG DỤNG
export const userNotifications = pgTable('user_notifications', {
  id: serial('id').primaryKey(),
  dedupeKey: text('dedupe_key').notNull().unique(),
  userEmail: text('user_email').notNull(),
  type: text('type').notNull(), // 'EXPIRY_7D' | 'EXPIRY_1D' | 'PAYMENT_SUCCESS' | 'PAYMENT_FAILED' | 'DOWNGRADED_BASIC' | 'QUOTA_80' | 'QUOTA_100' | 'CALL_SCHEDULED'
  title: text('title').notNull(),
  message: text('message').notNull(),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
});

// 19. TRẠNG THÁI TRỰC CỦA CHUYÊN GIA
export const expertPresence = pgTable('expert_presence', {
  id: serial('id').primaryKey(),
  expertEmail: text('expert_email').notNull().unique(),
  expertName: text('expert_name').notNull(),
  status: text('status').notNull().default('ONLINE'), // 'ONLINE' | 'BREAK' | 'OFFLINE'
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 20. PHIÊN GỌI & LỊCH HẸN GỌI TRỰC TIẾP CHUYÊN GIA (Gói Đặc biệt)
export const expertCallSessions = pgTable('expert_call_sessions', {
  id: serial('id').primaryKey(),
  callCode: text('call_code').notNull().unique(),
  customerEmail: text('customer_email').notNull(),
  customerName: text('customer_name').notNull(),
  customerPlanCode: text('customer_plan_code').notNull(),
  expertEmail: text('expert_email'),
  expertName: text('expert_name'),
  mode: text('mode').notNull(), // 'INSTANT' | 'SCHEDULED'
  scheduledSlot: text('scheduled_slot'),
  issueSummary: text('issue_summary').notNull(),
  status: text('status').notNull().default('WAITING'), // 'WAITING' | 'IN_CALL' | 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'MISSED'
  startedAt: timestamp('started_at'),
  endedAt: timestamp('ended_at'),
  durationSeconds: integer('duration_seconds').notNull().default(0),
  billedMinutes: integer('billed_minutes').notNull().default(0),
  rating: integer('rating'),
  notes: text('notes'),
  linkedTicketCode: text('linked_ticket_code'),
  isMock: boolean('is_mock').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow(),
});

// 21. BANNER QUẢNG CÁO CÓ QUẢN TRỊ
export const adBanners = pgTable('ad_banners', {
  id: serial('id').primaryKey(),
  bannerCode: text('banner_code').notNull().unique(),
  internalTitle: text('internal_title').notNull(),
  imageUrl: text('image_url').notNull(),
  imageWidth: integer('image_width').notNull().default(728),
  imageHeight: integer('image_height').notNull().default(90),
  imageSizeBytes: integer('image_size_bytes').notNull().default(0),
  targetUrl: text('target_url').notNull(),
  altText: text('alt_text').notNull(),
  slotCode: text('slot_code').notNull(), // 'LOGIN_SIDE' | 'SIDEBAR_BOTTOM' | 'HOME_TOP' | 'KNOWLEDGE_INLINE' | 'TAX_RESULT_BOTTOM' | 'TICKET_SIDE'
  targetPlansJson: text('target_plans_json').notNull(), // JSON array e.g. ["BASIC","ADVANCED"]
  targetAudiencesJson: text('target_audiences_json').notNull(), // JSON array e.g. ["SME","HKD","INDIVIDUAL"]
  targetScreensJson: text('target_screens_json').notNull(), // JSON array of screens or ["ALL"]
  startAt: text('start_at').notNull(), // YYYY-MM-DD
  endAt: text('end_at').notNull(), // YYYY-MM-DD
  priorityWeight: integer('priority_weight').notNull().default(10),
  status: text('status').notNull().default('DRAFT'), // 'DRAFT' | 'PENDING_APPROVAL' | 'ACTIVE' | 'PAUSED' | 'ENDED'
  isHouseAd: boolean('is_house_ad').notNull().default(false),
  createdByEmail: text('created_by_email').notNull(),
  approvedByEmail: text('approved_by_email'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 22. THỐNG KÊ HIỂN THỊ & LƯỢT NHẤP QUẢNG CÁO THEO NGÀY
export const adMetricsDaily = pgTable('ad_metrics_daily', {
  id: serial('id').primaryKey(),
  metricKey: text('metric_key').notNull().unique(), // `${bannerCode}::${slotCode}::${metricDate}`
  bannerCode: text('banner_code').notNull(),
  slotCode: text('slot_code').notNull(),
  metricDate: text('metric_date').notNull(), // YYYY-MM-DD
  impressions: integer('impressions').notNull().default(0),
  clicks: integer('clicks').notNull().default(0),
});

