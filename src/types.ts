// src/types.ts
export type UserRole =
  | 'SME_USER'
  | 'HKD_USER'
  | 'INDIVIDUAL_USER'
  | 'AGENT'
  | 'EDITOR'
  | 'EXPERT'
  | 'ADMIN';

export type AudienceType = 'SME' | 'HKD' | 'INDIVIDUAL' | 'ALL';

export { formatAudienceLabel } from './labels.ts';

export interface SessionUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  audienceLock: AudienceType;
  organizationName: string;
  taxCode: string;
  allowedVaults: number[];
}

export interface RoleDirectoryAccount {
  email: string;
  fullName: string;
  role: UserRole;
  audienceLock: AudienceType;
  organizationName: string;
  taxCode: string;
  allowedVaults: number[];
}

export interface LegalNode {
  id: number;
  nodeCode: string;
  docNumber: string;
  docTitle: string;
  docType: string;
  issuingBody: string;
  levelType: string;
  chapterRef: string;
  articleRef: string;
  clauseRef: string;
  pointRef: string;
  title: string;
  content: string;
  issuedDate: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  audienceScope: string;
  geographicScope: string;
  status: 'ACTIVE' | 'AMENDED' | 'EXPIRED';
}

export interface LegalEdge {
  id: number;
  sourceNodeCode: string;
  targetNodeCode: string;
  relationType: string;
  description: string;
  effectiveDate: string;
}

export interface ExpertDoc {
  id: number;
  docCode: string;
  title: string;
  category: string;
  audienceScope: string;
  summary: string;
  detailedGuidance: string;
  riskWarning: string;
  authorExpert: string;
  sensitivity: string;
  legalNodeCodes: string;
}

export interface QaCallRecord {
  id: number;
  recordCode: string;
  audienceScope: string;
  topicTag: string;
  anonymizedQuestion: string;
  anonymizedTranscript: string;
  expertResolution: string;
  answeredDate: string;
  legalNodeCodes: string;
  sensitivity: string;
  reviewStatus: string;
  handledBy: string;
}

export interface PracticeHandbook {
  id: number;
  handbookCode: string;
  title: string;
  audience: 'SME' | 'HKD' | 'INDIVIDUAL';
  topicCategory: string;
  summary: string;
  stepByStepGuide: string;
  documentChecklist: string;
  templateForms: string;
  practicalScenario: string;
  audioSummaryScript: string;
  legalNodeCodes: string;
  editorName: string;
  approverName: string;
  approvedAt: string;
  version: string;
  publishStatus: 'PUBLISHED' | 'NEEDS_REVIEW' | 'DRAFT' | 'APPROVED';
  reviewReason: string | null;
}

export interface CallCenterTicket {
  id: number;
  ticketCode: string;
  createdByEmail?: string | null;
  createdByUid?: string | null;
  customerName: string;
  customerTaxCode: string;
  customerPhone: string;
  audience: 'SME' | 'HKD' | 'INDIVIDUAL';
  transactionDate: string;
  routingTier: 'TIER_1_AGENT' | 'TIER_2_EXPERT';
  priority: string;
  status: string;
  subject: string;
  contextCardJson: string;
  agentNotes: string;
  expertResolution: string | null;
  voipProvider: string;
  qualityScore: number | null;
}

export interface FlywheelJob {
  id: number;
  jobCode: string;
  ticketCode: string;
  audience: 'SME' | 'HKD' | 'INDIVIDUAL';
  topicCluster: string;
  weeklyCallCount: number;
  sttModelUsed: string;
  rawAudioMeta: string;
  piiMaskedTranscript: string;
  piiEntitiesDetected: string;
  aiHandbookDraftJson: string;
  pipelineStage: string;
  editorReviewer: string | null;
  expertApprover: string | null;
  publishedHandbookCode: string | null;
}

export interface AuditLogItem {
  id: number;
  auditCode: string;
  userEmail: string;
  userRole: string;
  audienceContext: string;
  transactionDate: string;
  actionType: string;
  rawInputMasked: string;
  piiMaskedCount: number;
  citedLegalNodes: string;
  citedHandbookVersion: string;
  taxRuleVersionUsed: string;
  taxCalculationResultJson: string | null;
  guardrailDecision: string;
  finalResponseSummary: string;
  approvedBy: string;
  createdAt: string;
}

export type PlanCode = 'BASIC' | 'ADVANCED' | 'SPECIAL';
export type BillingCycle = 'MONTHLY' | 'YEARLY';
export type PaymentProviderCode = 'VNPAY' | 'MOMO' | 'VIETQR';
export type AdSlotCode =
  | 'LOGIN_SIDE'
  | 'SIDEBAR_BOTTOM'
  | 'HOME_TOP'
  | 'KNOWLEDGE_INLINE'
  | 'TAX_RESULT_BOTTOM'
  | 'TICKET_SIDE';

export interface ServicePlan {
  id: number;
  code: PlanCode;
  name: string;
  shortDescription: string;
  monthlyPriceVnd: number;
  yearlyPriceVnd: number;
  features: string[];
  aiMonthlyLimit: number;
  savedCalcLimit: number;
  expertCallMinutesLimit: number;
  priorityTicketLimit: number;
  hasDeepContent: boolean;
  hasExportPdf: boolean;
  hasDirectExpertCall: boolean;
  hasAdsRemoved: boolean;
  slaText: string;
  isActive: boolean;
  displayOrder: number;
  badgeLabel: string | null;
  gracePeriodDays: number;
}

export interface UserSubscriptionInfo {
  planCode: PlanCode;
  planName: string;
  billingCycle: BillingCycle;
  status: 'ACTIVE' | 'GRACE_PERIOD' | 'EXPIRED' | 'CANCELLED';
  pendingPlanCode: PlanCode | null;
  pendingBillingCycle: BillingCycle | null;
  autoRenew: boolean;
  startedAt: string | null;
  expiresAt: string | null;
  graceEndsAt: string | null;
  cancelledAt: string | null;
  isInternalBypass: boolean;
}

export interface MonthlyUsageInfo {
  yearMonth: string;
  aiQueriesUsed: number;
  aiMonthlyLimit: number;
  savedCalcsUsed: number;
  savedCalcLimit: number;
  expertCallMinutesUsed: number;
  expertCallMinutesLimit: number;
  priorityTicketsUsed: number;
  priorityTicketLimit: number;
}

export interface AdSlotsConfig {
  enabledSlots: Record<AdSlotCode, boolean>;
  advancedAllowedSlot: AdSlotCode;
  loginSideMode: 'BRAND' | 'AD';
  frequencyCapPerDay: number;
}

export interface BillingConfigInfo {
  vnpayEnabled: boolean;
  momoEnabled: boolean;
  vietqrEnabled: boolean;
  vatEnabled: boolean;
  vatRatePercent: number;
  gracePeriodDays: number;
  callNowEnabled: boolean;
  callScheduleEnabled: boolean;
  adSlotsConfig: AdSlotsConfig;
  gatewayModes: Record<PaymentProviderCode, { configured: boolean; isMock: boolean }>;
  voipConfigured: boolean;
}

export interface UserNotificationItem {
  id: number;
  dedupeKey: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface PaymentTransactionItem {
  id: number;
  transactionCode: string;
  userId: number;
  userEmail: string;
  planCode: PlanCode;
  billingCycle: BillingCycle;
  provider: PaymentProviderCode;
  isMock: boolean;
  baseAmountVnd: number;
  prorationCreditVnd: number;
  vatAmountVnd: number;
  totalAmountVnd: number;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'EXPIRED' | 'CANCELLED';
  autoRenewRequested: boolean;
  expiresAt: string;
  paidAt: string | null;
  webhookVerified: boolean;
  createdAt: string;
}

export interface BillingMeResponse {
  subscription: UserSubscriptionInfo;
  plan: ServicePlan;
  usage: MonthlyUsageInfo;
  config: BillingConfigInfo;
  notifications: UserNotificationItem[];
  recentTransactions: PaymentTransactionItem[];
}

export interface EntitlementRequiredError {
  code: 'ENTITLEMENT_REQUIRED';
  requiredPlanCode: PlanCode;
  featureKey: string;
  error: string;
  currentPlanCode?: PlanCode;
}

export type ExpertPresenceStatus = 'ONLINE' | 'BREAK' | 'OFFLINE';

export interface ExpertCallSessionItem {
  id: number;
  callCode: string;
  customerEmail: string;
  customerName: string;
  customerPlanCode: string;
  expertEmail: string | null;
  expertName: string | null;
  mode: 'INSTANT' | 'SCHEDULED';
  scheduledSlot: string | null;
  issueSummary: string;
  status: 'WAITING' | 'IN_CALL' | 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'MISSED';
  startedAt: string | null;
  endedAt: string | null;
  durationSeconds: number;
  billedMinutes: number;
  rating: number | null;
  notes: string | null;
  linkedTicketCode: string | null;
  isMock: boolean;
  createdAt: string;
  customerRemainingMinutes?: number;
}

export interface AdBannerItem {
  id: number;
  bannerCode: string;
  internalTitle: string;
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  imageSizeBytes: number;
  targetUrl: string;
  altText: string;
  slotCode: AdSlotCode;
  targetPlans: string[];
  targetAudiences: string[];
  targetScreens: string[];
  startAt: string;
  endAt: string;
  priorityWeight: number;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'ACTIVE' | 'PAUSED' | 'ENDED';
  isHouseAd: boolean;
  createdByEmail: string;
  approvedByEmail: string | null;
  createdAt: string;
}

