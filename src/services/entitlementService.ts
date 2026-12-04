// src/services/entitlementService.ts
// Nghiệp vụ cấu hình gói dịch vụ, vòng đời thuê bao, tính chênh lệch theo ngày (proration),
// hạn mức sử dụng theo tháng, thông báo trong ứng dụng và kiểm tra quyền lợi phía máy chủ.

import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adBanners,
  auditLogs,
  billingConfig,
  expertPresence,
  monthlyUsageCounters,
  savedTaxCalculations,
  servicePlans,
  userNotifications,
  users,
  userSubscriptions,
} from '../db/schema.ts';
import type {
  AdSlotCode,
  AdSlotsConfig,
  BillingConfigInfo,
  BillingCycle,
  EntitlementRequiredError,
  MonthlyUsageInfo,
  PlanCode,
  ServicePlan,
  UserSubscriptionInfo,
} from '../types.ts';
import { getGatewayModesStatus, isVoipProviderConfigured } from './paymentGateways.ts';
import { maskVietnamesePii } from './piiMasker.ts';

export interface SessionActor {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: string;
  audienceLock: string;
}

const PLAN_RANK: Record<PlanCode, number> = {
  BASIC: 1,
  ADVANCED: 2,
  SPECIAL: 3,
};

export const INTERNAL_ROLES = new Set(['AGENT', 'EDITOR', 'EXPERT', 'ADMIN']);

export function isInternalRole(role: string): boolean {
  return INTERNAL_ROLES.has(role);
}

export function getPlanRank(code: string): number {
  return PLAN_RANK[(code as PlanCode) || 'BASIC'] ?? 1;
}

export function getCurrentYearMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export const DEFAULT_AD_SLOTS_CONFIG: AdSlotsConfig = {
  enabledSlots: {
    LOGIN_SIDE: true,
    SIDEBAR_BOTTOM: true,
    HOME_TOP: true,
    KNOWLEDGE_INLINE: true,
    TAX_RESULT_BOTTOM: true,
    TICKET_SIDE: true,
  },
  advancedAllowedSlot: 'HOME_TOP',
  loginSideMode: 'BRAND',
  frequencyCapPerDay: 3,
};

// =========================================================================
// GIÁ TRỊ KHỞI TẠO BAN ĐẦU (MẪU) — Quản trị viên có thể chỉnh sửa trực tiếp trong CMS.
// Đây là giá trị cấu hình ban đầu, KHÔNG phải giá bán đã chốt.
// =========================================================================
const INITIAL_PLAN_SEEDS = [
  {
    code: 'BASIC',
    name: 'Gói Cơ bản',
    shortDescription: 'Phù hợp tra cứu nhanh quy định thuế phổ biến và tính thuế định kỳ cơ bản.',
    monthlyPriceVnd: 0,
    yearlyPriceVnd: 0,
    featuresJson: JSON.stringify([
      '20 lượt hỏi đáp thuế theo văn bản hiệu lực mỗi tháng',
      'Tra cứu văn bản pháp luật và cẩm nang thực hành cơ bản',
      'Lưu tối đa 3 bảng tính thuế',
      'Gửi phiếu hỗ trợ theo hàng đợi thông thường',
      'Có hiển thị banner quảng cáo tại các vị trí cố định',
    ]),
    aiMonthlyLimit: 20,
    savedCalcLimit: 3,
    expertCallMinutesLimit: 0,
    priorityTicketLimit: 0,
    hasDeepContent: false,
    hasExportPdf: false,
    hasDirectExpertCall: false,
    hasAdsRemoved: false,
    slaText: 'Phản hồi phiếu theo hàng đợi tiêu chuẩn (24–48 giờ làm việc)',
    isActive: true,
    displayOrder: 1,
    badgeLabel: null,
    gracePeriodDays: 3,
  },
  {
    code: 'ADVANCED',
    name: 'Gói Nâng cao',
    shortDescription: 'Dành cho kế toán, hộ kinh doanh và doanh nghiệp cần tra cứu thường xuyên và xuất bảng tính.',
    monthlyPriceVnd: 199000,
    yearlyPriceVnd: 1990000, // 10 tháng giá tháng = tiết kiệm 2 tháng
    featuresJson: JSON.stringify([
      '200 lượt hỏi đáp thuế chuyên sâu mỗi tháng',
      'Mở khóa cẩm nang chuyên sâu, lưu ý quyết toán và biểu mẫu đầy đủ',
      'Lưu không giới hạn bảng tính thuế và xuất/in bảng tính nội bộ',
      'Tối đa 5 phiếu hỗ trợ ưu tiên mỗi tháng',
      'Giảm tối đa banner quảng cáo (chỉ tối đa 1 vị trí cố định mỗi trang)',
    ]),
    aiMonthlyLimit: 200,
    savedCalcLimit: -1,
    expertCallMinutesLimit: 0,
    priorityTicketLimit: 5,
    hasDeepContent: true,
    hasExportPdf: true,
    hasDirectExpertCall: false,
    hasAdsRemoved: false,
    slaText: 'Ưu tiên tiếp nhận phiếu trong vòng 4–8 giờ làm việc',
    isActive: true,
    displayOrder: 2,
    badgeLabel: 'Phổ biến nhất',
    gracePeriodDays: 3,
  },
  {
    code: 'SPECIAL',
    name: 'Gói Đặc biệt',
    shortDescription: 'Trải nghiệm tư vấn thuế toàn diện: gọi trực tiếp chuyên gia, định tuyến chuyên gia và không quảng cáo.',
    monthlyPriceVnd: 999000,
    yearlyPriceVnd: 9990000, // 10 tháng giá tháng = tiết kiệm 2 tháng
    featuresJson: JSON.stringify([
      '1.000 lượt hỏi đáp thuế chuyên sâu mỗi tháng',
      'Gọi trực tiếp chuyên gia thuế (60 phút/tháng — gọi ngay hoặc đặt lịch)',
      'Phiếu hỗ trợ ưu tiên không giới hạn, chuyển thẳng tới chuyên gia thuế',
      'Mở khóa toàn bộ cẩm nang chuyên sâu, lưu & xuất bảng tính không giới hạn',
      'Tắt hoàn toàn quảng cáo (kể cả banner nội bộ)',
    ]),
    aiMonthlyLimit: 1000,
    savedCalcLimit: -1,
    expertCallMinutesLimit: 60,
    priorityTicketLimit: -1,
    hasDeepContent: true,
    hasExportPdf: true,
    hasDirectExpertCall: true,
    hasAdsRemoved: true,
    slaText: 'Định tuyến thẳng Chuyên gia thuế, phản hồi ưu tiên trong 2 giờ làm việc',
    isActive: true,
    displayOrder: 3,
    badgeLabel: 'Toàn diện',
    gracePeriodDays: 3,
  },
] as const;

let monetizationSeeded = false;

export async function ensureMonetizationSeeded(): Promise<void> {
  if (monetizationSeeded) return;
  try {
    for (const plan of INITIAL_PLAN_SEEDS) {
      await db
        .insert(servicePlans)
        .values({
          code: plan.code,
          name: plan.name,
          shortDescription: plan.shortDescription,
          monthlyPriceVnd: plan.monthlyPriceVnd,
          yearlyPriceVnd: plan.yearlyPriceVnd,
          featuresJson: plan.featuresJson,
          aiMonthlyLimit: plan.aiMonthlyLimit,
          savedCalcLimit: plan.savedCalcLimit,
          expertCallMinutesLimit: plan.expertCallMinutesLimit,
          priorityTicketLimit: plan.priorityTicketLimit,
          hasDeepContent: plan.hasDeepContent,
          hasExportPdf: plan.hasExportPdf,
          hasDirectExpertCall: plan.hasDirectExpertCall,
          hasAdsRemoved: plan.hasAdsRemoved,
          slaText: plan.slaText,
          isActive: plan.isActive,
          displayOrder: plan.displayOrder,
          badgeLabel: plan.badgeLabel,
          gracePeriodDays: plan.gracePeriodDays,
        })
        .onConflictDoNothing({ target: servicePlans.code });
    }

    await db
      .insert(billingConfig)
      .values({
        configKey: 'DEFAULT',
        vnpayEnabled: true,
        momoEnabled: true,
        vietqrEnabled: true,
        vatEnabled: true,
        vatRatePercent: 10,
        gracePeriodDays: 3,
        callNowEnabled: true,
        callScheduleEnabled: true,
        adSlotsConfigJson: JSON.stringify(DEFAULT_AD_SLOTS_CONFIG),
      })
      .onConflictDoNothing({ target: billingConfig.configKey });

    // Khởi tạo trạng thái trực cho các tài khoản chuyên gia hiện có
    const experts = await db.select().from(users).where(eq(users.role, 'EXPERT'));
    for (const exp of experts) {
      await db
        .insert(expertPresence)
        .values({
          expertEmail: exp.email,
          expertName: exp.fullName,
          status: 'ONLINE',
        })
        .onConflictDoNothing({ target: expertPresence.expertEmail });
    }

    // Khởi tạo 2 banner nội bộ (house ads) giới thiệu Gói Nâng cao và Gói Đặc biệt
    const existingBanners = await db.select().from(adBanners).limit(1);
    if (existingBanners.length === 0) {
      const today = new Date().toISOString().slice(0, 10);
      const nextYear = `${new Date().getFullYear() + 2}-12-31`;
      await db
        .insert(adBanners)
        .values([
          {
            bannerCode: 'HOUSE-ADV-HOME-01',
            internalTitle: 'Giới thiệu Gói Nâng cao — Đầu trang hỏi đáp',
            imageUrl: '/assets/banners/house_advanced_banner.png',
            imageWidth: 960,
            imageHeight: 160,
            imageSizeBytes: 24500,
            targetUrl: '/goi-dich-vu?highlight=ADVANCED',
            altText: 'Nâng cấp Gói Nâng cao — 200 lượt hỏi đáp thuế mỗi tháng, mở khóa cẩm nang chuyên sâu và xuất bảng tính',
            slotCode: 'HOME_TOP',
            targetPlansJson: JSON.stringify(['BASIC', 'ADVANCED']),
            targetAudiencesJson: JSON.stringify(['SME', 'HKD', 'INDIVIDUAL']),
            targetScreensJson: JSON.stringify(['ALL']),
            startAt: today,
            endAt: nextYear,
            priorityWeight: 10,
            status: 'ACTIVE',
            isHouseAd: true,
            createdByEmail: 'admin@hienvinhtax.vn',
            approvedByEmail: 'admin@hienvinhtax.vn',
          },
          {
            bannerCode: 'HOUSE-SPEC-SIDE-01',
            internalTitle: 'Giới thiệu Gói Đặc biệt — Gọi trực tiếp chuyên gia',
            imageUrl: '/assets/banners/house_special_card.png',
            imageWidth: 320,
            imageHeight: 200,
            imageSizeBytes: 19800,
            targetUrl: '/goi-dich-vu?highlight=SPECIAL',
            altText: 'Gói Đặc biệt — Gọi trực tiếp chuyên gia thuế, ưu tiên xử lý phiếu và không hiển thị quảng cáo',
            slotCode: 'SIDEBAR_BOTTOM',
            targetPlansJson: JSON.stringify(['BASIC']),
            targetAudiencesJson: JSON.stringify(['SME', 'HKD', 'INDIVIDUAL']),
            targetScreensJson: JSON.stringify(['ALL']),
            startAt: today,
            endAt: nextYear,
            priorityWeight: 10,
            status: 'ACTIVE',
            isHouseAd: true,
            createdByEmail: 'admin@hienvinhtax.vn',
            approvedByEmail: 'admin@hienvinhtax.vn',
          },
          {
            bannerCode: 'HOUSE-ADV-KNOW-01',
            internalTitle: 'Giới thiệu Gói Nâng cao — Xen kẽ cẩm nang',
            imageUrl: '/assets/banners/house_advanced_banner.png',
            imageWidth: 960,
            imageHeight: 160,
            imageSizeBytes: 24500,
            targetUrl: '/goi-dich-vu?highlight=ADVANCED',
            altText: 'Mở khóa toàn bộ cẩm nang thuế chuyên sâu và biểu mẫu quyết toán cùng Gói Nâng cao',
            slotCode: 'KNOWLEDGE_INLINE',
            targetPlansJson: JSON.stringify(['BASIC']),
            targetAudiencesJson: JSON.stringify(['SME', 'HKD', 'INDIVIDUAL']),
            targetScreensJson: JSON.stringify(['ALL']),
            startAt: today,
            endAt: nextYear,
            priorityWeight: 10,
            status: 'ACTIVE',
            isHouseAd: true,
            createdByEmail: 'admin@hienvinhtax.vn',
            approvedByEmail: 'admin@hienvinhtax.vn',
          },
          {
            bannerCode: 'HOUSE-ADV-TAX-01',
            internalTitle: 'Giới thiệu Gói Nâng cao — Dưới kết quả tính thuế',
            imageUrl: '/assets/banners/house_advanced_banner.png',
            imageWidth: 960,
            imageHeight: 160,
            imageSizeBytes: 24500,
            targetUrl: '/goi-dich-vu?highlight=ADVANCED',
            altText: 'Lưu không giới hạn và in xuất bảng tính thuế với Gói Nâng cao Hiển Vinh',
            slotCode: 'TAX_RESULT_BOTTOM',
            targetPlansJson: JSON.stringify(['BASIC']),
            targetAudiencesJson: JSON.stringify(['SME', 'HKD', 'INDIVIDUAL']),
            targetScreensJson: JSON.stringify(['ALL']),
            startAt: today,
            endAt: nextYear,
            priorityWeight: 10,
            status: 'ACTIVE',
            isHouseAd: true,
            createdByEmail: 'admin@hienvinhtax.vn',
            approvedByEmail: 'admin@hienvinhtax.vn',
          },
          {
            bannerCode: 'HOUSE-SPEC-TICKET-01',
            internalTitle: 'Giới thiệu Gói Đặc biệt — Cột phụ phiếu hỗ trợ',
            imageUrl: '/assets/banners/house_special_card.png',
            imageWidth: 320,
            imageHeight: 200,
            imageSizeBytes: 19800,
            targetUrl: '/goi-dich-vu?highlight=SPECIAL',
            altText: 'Cần trao đổi ngay? Gói Đặc biệt kết nối gọi trực tiếp chuyên gia thuế trong ngày',
            slotCode: 'TICKET_SIDE',
            targetPlansJson: JSON.stringify(['BASIC']),
            targetAudiencesJson: JSON.stringify(['SME', 'HKD', 'INDIVIDUAL']),
            targetScreensJson: JSON.stringify(['ALL']),
            startAt: today,
            endAt: nextYear,
            priorityWeight: 10,
            status: 'ACTIVE',
            isHouseAd: true,
            createdByEmail: 'admin@hienvinhtax.vn',
            approvedByEmail: 'admin@hienvinhtax.vn',
          },
        ])
        .onConflictDoNothing({ target: adBanners.bannerCode });
    }

    monetizationSeeded = true;
  } catch (err) {
    console.error('[ensureMonetizationSeeded] error:', err);
  }
}

export function mapPlanRow(row: typeof servicePlans.$inferSelect): ServicePlan {
  let features: string[] = [];
  try {
    const parsed = JSON.parse(row.featuresJson);
    if (Array.isArray(parsed)) features = parsed.map((x) => String(x));
  } catch {
    features = [];
  }
  return {
    id: row.id,
    code: row.code as PlanCode,
    name: row.name,
    shortDescription: row.shortDescription,
    monthlyPriceVnd: row.monthlyPriceVnd,
    yearlyPriceVnd: row.yearlyPriceVnd,
    features,
    aiMonthlyLimit: row.aiMonthlyLimit,
    savedCalcLimit: row.savedCalcLimit,
    expertCallMinutesLimit: row.expertCallMinutesLimit,
    priorityTicketLimit: row.priorityTicketLimit,
    hasDeepContent: row.hasDeepContent,
    hasExportPdf: row.hasExportPdf,
    hasDirectExpertCall: row.hasDirectExpertCall,
    hasAdsRemoved: row.hasAdsRemoved,
    slaText: row.slaText,
    isActive: row.isActive,
    displayOrder: row.displayOrder,
    badgeLabel: row.badgeLabel ?? null,
    gracePeriodDays: row.gracePeriodDays,
  };
}

export async function listServicePlans(includeInactive = false): Promise<ServicePlan[]> {
  await ensureMonetizationSeeded();
  const rows = await db.select().from(servicePlans).orderBy(servicePlans.displayOrder);
  const mapped = rows.map(mapPlanRow);
  return includeInactive ? mapped : mapped.filter((p) => p.isActive);
}

export async function getPlanByCode(code: string): Promise<ServicePlan> {
  await ensureMonetizationSeeded();
  const rows = await db.select().from(servicePlans).where(eq(servicePlans.code, code)).limit(1);
  if (rows.length > 0) return mapPlanRow(rows[0]);
  const fallback = await db.select().from(servicePlans).where(eq(servicePlans.code, 'BASIC')).limit(1);
  return mapPlanRow(fallback[0]);
}

export async function getBillingConfigInfo(): Promise<BillingConfigInfo> {
  await ensureMonetizationSeeded();
  const rows = await db.select().from(billingConfig).where(eq(billingConfig.configKey, 'DEFAULT')).limit(1);
  const row = rows[0];
  let adSlotsConfig: AdSlotsConfig = DEFAULT_AD_SLOTS_CONFIG;
  if (row?.adSlotsConfigJson) {
    try {
      const parsed = JSON.parse(row.adSlotsConfigJson);
      adSlotsConfig = {
        enabledSlots: {
          ...DEFAULT_AD_SLOTS_CONFIG.enabledSlots,
          ...(parsed.enabledSlots || {}),
        },
        advancedAllowedSlot: (parsed.advancedAllowedSlot as AdSlotCode) || 'HOME_TOP',
        loginSideMode: parsed.loginSideMode === 'AD' ? 'AD' : 'BRAND',
        frequencyCapPerDay: Number(parsed.frequencyCapPerDay) > 0 ? Number(parsed.frequencyCapPerDay) : 3,
      };
    } catch {
      adSlotsConfig = DEFAULT_AD_SLOTS_CONFIG;
    }
  }
  return {
    vnpayEnabled: row?.vnpayEnabled ?? true,
    momoEnabled: row?.momoEnabled ?? true,
    vietqrEnabled: row?.vietqrEnabled ?? true,
    vatEnabled: row?.vatEnabled ?? true,
    vatRatePercent: row?.vatRatePercent ?? 10,
    gracePeriodDays: row?.gracePeriodDays ?? 3,
    callNowEnabled: row?.callNowEnabled ?? true,
    callScheduleEnabled: row?.callScheduleEnabled ?? true,
    adSlotsConfig,
    gatewayModes: getGatewayModesStatus(),
    voipConfigured: isVoipProviderConfigured(),
  };
}

export async function createNotificationIfNew(input: {
  dedupeKey: string;
  userEmail: string;
  type: string;
  title: string;
  message: string;
}): Promise<void> {
  await db
    .insert(userNotifications)
    .values({
      dedupeKey: input.dedupeKey,
      userEmail: input.userEmail,
      type: input.type,
      title: input.title,
      message: input.message,
      isRead: false,
    })
    .onConflictDoNothing({ target: userNotifications.dedupeKey });
}

export async function getOrEvaluateUserSubscription(actor: SessionActor): Promise<{
  subscription: UserSubscriptionInfo;
  plan: ServicePlan;
}> {
  await ensureMonetizationSeeded();
  const isInternal = isInternalRole(actor.role);

  let rows = await db
    .select()
    .from(userSubscriptions)
    .where(eq(userSubscriptions.userEmail, actor.email))
    .limit(1);

  if (rows.length === 0) {
    const inserted = await db
      .insert(userSubscriptions)
      .values({
        userId: actor.id,
        userEmail: actor.email,
        userUid: actor.uid,
        planCode: 'BASIC',
        billingCycle: 'MONTHLY',
        status: 'ACTIVE',
        autoRenew: false,
      })
      .onConflictDoNothing({ target: userSubscriptions.userEmail })
      .returning();
    rows = inserted.length > 0
      ? inserted
      : await db.select().from(userSubscriptions).where(eq(userSubscriptions.userEmail, actor.email)).limit(1);
  }

  let sub = rows[0];
  const cfg = await getBillingConfigInfo();
  const now = new Date();

  // Đánh giá vòng đời thuê bao (chỉ với gói trả phí)
  if (!isInternal && sub.planCode !== 'BASIC' && sub.expiresAt) {
    const expiresAt = new Date(sub.expiresAt);
    const msLeft = expiresAt.getTime() - now.getTime();
    const daysLeft = msLeft / (1000 * 60 * 60 * 24);
    const expiryDateStr = expiresAt.toISOString().slice(0, 10);

    // Nhắc hạn trước 7 ngày và trước 1 ngày
    if (daysLeft > 1 && daysLeft <= 7) {
      await createNotificationIfNew({
        dedupeKey: `EXPIRY_7D::${actor.email}::${expiryDateStr}`,
        userEmail: actor.email,
        type: 'EXPIRY_7D',
        title: 'Gói dịch vụ sắp đến ngày hết hạn',
        message: `Gói hiện tại của bạn sẽ hết hạn vào ngày ${expiryDateStr}. Hãy kiểm tra gia hạn để không gián đoạn quyền lợi.`,
      });
    } else if (daysLeft > 0 && daysLeft <= 1) {
      await createNotificationIfNew({
        dedupeKey: `EXPIRY_1D::${actor.email}::${expiryDateStr}`,
        userEmail: actor.email,
        type: 'EXPIRY_1D',
        title: 'Gói dịch vụ sẽ hết hạn trong 24 giờ tới',
        message: `Gói hiện tại sẽ hết hạn vào ngày ${expiryDateStr}. Nếu không gia hạn, hệ thống sẽ chuyển về Gói Cơ bản sau ${cfg.gracePeriodDays} ngày gia hạn thêm.`,
      });
    }

    if (now > expiresAt) {
      // Nếu người dùng đã đặt lịch hạ xuống gói khác ở cuối chu kỳ
      if (sub.pendingPlanCode === 'BASIC') {
        const [updated] = await db
          .update(userSubscriptions)
          .set({
            planCode: 'BASIC',
            billingCycle: 'MONTHLY',
            status: 'ACTIVE',
            pendingPlanCode: null,
            pendingBillingCycle: null,
            autoRenew: false,
            expiresAt: null,
            graceEndsAt: null,
            updatedAt: now,
          })
          .where(eq(userSubscriptions.id, sub.id))
          .returning();
        sub = updated;
        await createNotificationIfNew({
          dedupeKey: `DOWNGRADED_SCHEDULED::${actor.email}::${expiryDateStr}`,
          userEmail: actor.email,
          type: 'DOWNGRADED_BASIC',
          title: 'Đã chuyển về Gói Cơ bản theo lịch hạ gói',
          message: 'Chu kỳ gói trả phí trước đã kết thúc. Tài khoản của bạn hiện đang sử dụng Gói Cơ bản.',
        });
      } else {
        const graceEndsAt =
          sub.graceEndsAt
            ? new Date(sub.graceEndsAt)
            : new Date(expiresAt.getTime() + cfg.gracePeriodDays * 24 * 60 * 60 * 1000);

        if (now <= graceEndsAt) {
          if (sub.status !== 'GRACE_PERIOD') {
            const [updated] = await db
              .update(userSubscriptions)
              .set({
                status: 'GRACE_PERIOD',
                graceEndsAt,
                updatedAt: now,
              })
              .where(eq(userSubscriptions.id, sub.id))
              .returning();
            sub = updated;
          }
        } else {
          // Hết thời gian gia hạn -> tự động chuyển về Gói Cơ bản
          const [updated] = await db
            .update(userSubscriptions)
            .set({
              planCode: 'BASIC',
              billingCycle: 'MONTHLY',
              status: 'ACTIVE',
              pendingPlanCode: null,
              pendingBillingCycle: null,
              autoRenew: false,
              expiresAt: null,
              graceEndsAt: null,
              updatedAt: now,
            })
            .where(eq(userSubscriptions.id, sub.id))
            .returning();
          sub = updated;
          await createNotificationIfNew({
            dedupeKey: `DOWNGRADED_EXPIRED::${actor.email}::${expiryDateStr}`,
            userEmail: actor.email,
            type: 'DOWNGRADED_BASIC',
            title: 'Gói dịch vụ đã hết hạn và chuyển về Gói Cơ bản',
            message: 'Thời gian gia hạn thêm đã kết thúc. Dữ liệu của bạn vẫn được giữ nguyên; bạn có thể nâng cấp lại bất cứ lúc nào.',
          });
        }
      }
    }
  }

  const effectivePlanCode: PlanCode = isInternal ? 'SPECIAL' : (sub.planCode as PlanCode);
  const plan = await getPlanByCode(effectivePlanCode);

  return {
    subscription: {
      planCode: effectivePlanCode,
      planName: plan.name,
      billingCycle: (sub.billingCycle as BillingCycle) || 'MONTHLY',
      status: sub.status as UserSubscriptionInfo['status'],
      pendingPlanCode: (sub.pendingPlanCode as PlanCode | null) ?? null,
      pendingBillingCycle: (sub.pendingBillingCycle as BillingCycle | null) ?? null,
      autoRenew: sub.autoRenew,
      startedAt: sub.startedAt ? sub.startedAt.toISOString() : null,
      expiresAt: sub.expiresAt ? sub.expiresAt.toISOString() : null,
      graceEndsAt: sub.graceEndsAt ? sub.graceEndsAt.toISOString() : null,
      cancelledAt: sub.cancelledAt ? sub.cancelledAt.toISOString() : null,
      isInternalBypass: isInternal,
    },
    plan,
  };
}

export async function getMonthlyUsageInfo(actor: SessionActor, plan: ServicePlan): Promise<MonthlyUsageInfo> {
  const yearMonth = getCurrentYearMonth();
  const counterKey = `${actor.email}::${yearMonth}`;
  const [counter] = await db
    .select()
    .from(monthlyUsageCounters)
    .where(eq(monthlyUsageCounters.counterKey, counterKey))
    .limit(1);

  const [savedCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(savedTaxCalculations)
    .where(eq(savedTaxCalculations.userEmail, actor.email));

  return {
    yearMonth,
    aiQueriesUsed: counter?.aiQueriesUsed ?? 0,
    aiMonthlyLimit: isInternalRole(actor.role) ? -1 : plan.aiMonthlyLimit,
    savedCalcsUsed: Number(savedCountRow?.count ?? 0),
    savedCalcLimit: isInternalRole(actor.role) ? -1 : plan.savedCalcLimit,
    expertCallMinutesUsed: counter?.expertCallMinutesUsed ?? 0,
    expertCallMinutesLimit: isInternalRole(actor.role) ? -1 : plan.expertCallMinutesLimit,
    priorityTicketsUsed: counter?.priorityTicketsUsed ?? 0,
    priorityTicketLimit: isInternalRole(actor.role) ? -1 : plan.priorityTicketLimit,
  };
}

async function ensureMonthlyCounter(actor: SessionActor): Promise<typeof monthlyUsageCounters.$inferSelect> {
  const yearMonth = getCurrentYearMonth();
  const counterKey = `${actor.email}::${yearMonth}`;
  const existing = await db
    .select()
    .from(monthlyUsageCounters)
    .where(eq(monthlyUsageCounters.counterKey, counterKey))
    .limit(1);
  if (existing.length > 0) return existing[0];
  const inserted = await db
    .insert(monthlyUsageCounters)
    .values({
      counterKey,
      userId: actor.id,
      userEmail: actor.email,
      yearMonth,
      aiQueriesUsed: 0,
      expertCallMinutesUsed: 0,
      priorityTicketsUsed: 0,
    })
    .onConflictDoNothing({ target: monthlyUsageCounters.counterKey })
    .returning();
  if (inserted.length > 0) return inserted[0];
  const [row] = await db
    .select()
    .from(monthlyUsageCounters)
    .where(eq(monthlyUsageCounters.counterKey, counterKey))
    .limit(1);
  return row;
}

export async function incrementAiQueryUsage(actor: SessionActor): Promise<void> {
  if (isInternalRole(actor.role)) return;
  const { plan } = await getOrEvaluateUserSubscription(actor);
  const counter = await ensureMonthlyCounter(actor);
  const nextCount = counter.aiQueriesUsed + 1;
  await db
    .update(monthlyUsageCounters)
    .set({ aiQueriesUsed: nextCount, updatedAt: new Date() })
    .where(eq(monthlyUsageCounters.id, counter.id));

  if (plan.aiMonthlyLimit > 0) {
    const ratio = nextCount / plan.aiMonthlyLimit;
    if (ratio >= 1) {
      await createNotificationIfNew({
        dedupeKey: `QUOTA_AI_100::${actor.email}::${counter.yearMonth}`,
        userEmail: actor.email,
        type: 'QUOTA_100',
        title: 'Đã dùng hết 100% lượt hỏi đáp thuế trong tháng',
        message: `Bạn đã dùng hết ${plan.aiMonthlyLimit}/${plan.aiMonthlyLimit} lượt hỏi đáp thuế trong tháng ${counter.yearMonth}. Nâng cấp gói để tiếp tục sử dụng không gián đoạn.`,
      });
    } else if (ratio >= 0.8) {
      await createNotificationIfNew({
        dedupeKey: `QUOTA_AI_80::${actor.email}::${counter.yearMonth}`,
        userEmail: actor.email,
        type: 'QUOTA_80',
        title: 'Sắp hết lượt hỏi đáp thuế trong tháng (đã dùng 80%)',
        message: `Bạn đã dùng ${nextCount}/${plan.aiMonthlyLimit} lượt hỏi đáp thuế trong tháng ${counter.yearMonth}.`,
      });
    }
  }
}

export async function incrementExpertCallMinutesUsage(actor: SessionActor, minutes: number): Promise<void> {
  if (isInternalRole(actor.role) || minutes <= 0) return;
  const { plan } = await getOrEvaluateUserSubscription(actor);
  const counter = await ensureMonthlyCounter(actor);
  const nextMinutes = counter.expertCallMinutesUsed + minutes;
  await db
    .update(monthlyUsageCounters)
    .set({ expertCallMinutesUsed: nextMinutes, updatedAt: new Date() })
    .where(eq(monthlyUsageCounters.id, counter.id));

  if (plan.expertCallMinutesLimit > 0) {
    const ratio = nextMinutes / plan.expertCallMinutesLimit;
    if (ratio >= 1) {
      await createNotificationIfNew({
        dedupeKey: `QUOTA_CALL_100::${actor.email}::${counter.yearMonth}`,
        userEmail: actor.email,
        type: 'QUOTA_100',
        title: 'Đã dùng hết phút gọi chuyên gia trong tháng',
        message: `Bạn đã sử dụng ${nextMinutes}/${plan.expertCallMinutesLimit} phút gọi trực tiếp chuyên gia tháng ${counter.yearMonth}.`,
      });
    } else if (ratio >= 0.8) {
      await createNotificationIfNew({
        dedupeKey: `QUOTA_CALL_80::${actor.email}::${counter.yearMonth}`,
        userEmail: actor.email,
        type: 'QUOTA_80',
        title: 'Đã dùng trên 80% số phút gọi chuyên gia trong tháng',
        message: `Bạn đã dùng ${nextMinutes}/${plan.expertCallMinutesLimit} phút gọi trực tiếp chuyên gia tháng ${counter.yearMonth}.`,
      });
    }
  }
}

export async function incrementPriorityTicketsUsage(actor: SessionActor): Promise<void> {
  if (isInternalRole(actor.role)) return;
  const counter = await ensureMonthlyCounter(actor);
  await db
    .update(monthlyUsageCounters)
    .set({ priorityTicketsUsed: counter.priorityTicketsUsed + 1, updatedAt: new Date() })
    .where(eq(monthlyUsageCounters.id, counter.id));
}

export async function checkServerEntitlement(
  actor: SessionActor,
  featureKey:
    | 'AI_QUOTA'
    | 'SAVED_CALC_QUOTA'
    | 'EXPORT_PDF'
    | 'DEEP_CONTENT'
    | 'DIRECT_EXPERT_CALL'
    | 'EXPERT_CALL_QUOTA'
): Promise<{ allowed: true; plan: ServicePlan; usage: MonthlyUsageInfo } | { allowed: false; body: EntitlementRequiredError }> {
  const { subscription, plan } = await getOrEvaluateUserSubscription(actor);
  const usage = await getMonthlyUsageInfo(actor, plan);

  if (subscription.isInternalBypass) {
    return { allowed: true, plan, usage };
  }

  if (featureKey === 'AI_QUOTA') {
    if (plan.aiMonthlyLimit >= 0 && usage.aiQueriesUsed >= plan.aiMonthlyLimit) {
      const nextPlan: PlanCode = plan.code === 'BASIC' ? 'ADVANCED' : 'SPECIAL';
      return {
        allowed: false,
        body: {
          code: 'ENTITLEMENT_REQUIRED',
          requiredPlanCode: nextPlan,
          featureKey,
          currentPlanCode: plan.code,
          error: `Bạn đã dùng hết ${plan.aiMonthlyLimit} lượt hỏi đáp thuế trong tháng ${usage.yearMonth}. Vui lòng nâng cấp lên ${nextPlan === 'ADVANCED' ? 'Gói Nâng cao' : 'Gói Đặc biệt'} để tiếp tục.`,
        },
      };
    }
    return { allowed: true, plan, usage };
  }

  if (featureKey === 'SAVED_CALC_QUOTA') {
    if (plan.savedCalcLimit >= 0 && usage.savedCalcsUsed >= plan.savedCalcLimit) {
      return {
        allowed: false,
        body: {
          code: 'ENTITLEMENT_REQUIRED',
          requiredPlanCode: 'ADVANCED',
          featureKey,
          currentPlanCode: plan.code,
          error: `Gói hiện tại cho phép lưu tối đa ${plan.savedCalcLimit} bảng tính thuế. Nâng cấp lên Gói Nâng cao để lưu không giới hạn.`,
        },
      };
    }
    return { allowed: true, plan, usage };
  }

  if (featureKey === 'EXPORT_PDF') {
    if (!plan.hasExportPdf) {
      return {
        allowed: false,
        body: {
          code: 'ENTITLEMENT_REQUIRED',
          requiredPlanCode: 'ADVANCED',
          featureKey,
          currentPlanCode: plan.code,
          error: 'Chức năng in và xuất bảng tính thuế dành cho Gói Nâng cao trở lên.',
        },
      };
    }
    return { allowed: true, plan, usage };
  }

  if (featureKey === 'DEEP_CONTENT') {
    if (!plan.hasDeepContent) {
      return {
        allowed: false,
        body: {
          code: 'ENTITLEMENT_REQUIRED',
          requiredPlanCode: 'ADVANCED',
          featureKey,
          currentPlanCode: plan.code,
          error: 'Nội dung hướng dẫn chuyên sâu và lưu ý quyết toán dành cho Gói Nâng cao trở lên.',
        },
      };
    }
    return { allowed: true, plan, usage };
  }

  if (featureKey === 'DIRECT_EXPERT_CALL') {
    if (!plan.hasDirectExpertCall) {
      return {
        allowed: false,
        body: {
          code: 'ENTITLEMENT_REQUIRED',
          requiredPlanCode: 'SPECIAL',
          featureKey,
          currentPlanCode: plan.code,
          error: 'Chức năng gọi trực tiếp chuyên gia thuế chỉ dành cho Gói Đặc biệt.',
        },
      };
    }
    return { allowed: true, plan, usage };
  }

  if (featureKey === 'EXPERT_CALL_QUOTA') {
    if (!plan.hasDirectExpertCall) {
      return {
        allowed: false,
        body: {
          code: 'ENTITLEMENT_REQUIRED',
          requiredPlanCode: 'SPECIAL',
          featureKey,
          currentPlanCode: plan.code,
          error: 'Chức năng gọi trực tiếp chuyên gia thuế chỉ dành cho Gói Đặc biệt.',
        },
      };
    }
    if (plan.expertCallMinutesLimit >= 0 && usage.expertCallMinutesUsed >= plan.expertCallMinutesLimit) {
      return {
        allowed: false,
        body: {
          code: 'ENTITLEMENT_REQUIRED',
          requiredPlanCode: 'SPECIAL',
          featureKey,
          currentPlanCode: plan.code,
          error: `Bạn đã sử dụng hết ${plan.expertCallMinutesLimit} phút gọi chuyên gia trong tháng ${usage.yearMonth}.`,
        },
      };
    }
    return { allowed: true, plan, usage };
  }

  return { allowed: true, plan, usage };
}

export interface CheckoutPreviewResult {
  targetPlan: ServicePlan;
  billingCycle: BillingCycle;
  actionType: 'UPGRADE' | 'RENEW' | 'DOWNGRADE_NEXT_CYCLE' | 'SAME_PLAN';
  baseAmountVnd: number;
  prorationCreditVnd: number;
  subtotalAfterProrationVnd: number;
  vatEnabled: boolean;
  vatRatePercent: number;
  vatAmountVnd: number;
  totalAmountVnd: number;
  newExpiresAt: string;
  prorationNote: string | null;
}

export async function calculateCheckoutPreview(
  actor: SessionActor,
  targetPlanCode: PlanCode,
  billingCycle: BillingCycle
): Promise<CheckoutPreviewResult> {
  const { subscription, plan: currentPlan } = await getOrEvaluateUserSubscription(actor);
  const targetPlan = await getPlanByCode(targetPlanCode);
  const cfg = await getBillingConfigInfo();

  const baseAmountVnd =
    billingCycle === 'YEARLY' ? targetPlan.yearlyPriceVnd : targetPlan.monthlyPriceVnd;

  const currentRank = getPlanRank(currentPlan.code);
  const targetRank = getPlanRank(targetPlan.code);

  const now = new Date();
  const cycleDays = billingCycle === 'YEARLY' ? 365 : 30;
  let prorationCreditVnd = 0;
  let prorationNote: string | null = null;
  let actionType: CheckoutPreviewResult['actionType'] = 'UPGRADE';

  if (targetRank < currentRank) {
    actionType = 'DOWNGRADE_NEXT_CYCLE';
  } else if (targetRank === currentRank && currentPlan.code !== 'BASIC' && subscription.billingCycle === billingCycle) {
    actionType = 'RENEW';
  } else if (targetRank > currentRank || (targetRank === currentRank && subscription.billingCycle === 'MONTHLY' && billingCycle === 'YEARLY')) {
    actionType = 'UPGRADE';
    if (currentPlan.code !== 'BASIC' && subscription.expiresAt) {
      const currentExpires = new Date(subscription.expiresAt);
      const remainingDays = Math.max(0, Math.ceil((currentExpires.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
      const currentCycleTotalDays = subscription.billingCycle === 'YEARLY' ? 365 : 30;
      const currentCyclePrice =
        subscription.billingCycle === 'YEARLY'
          ? currentPlan.yearlyPriceVnd
          : currentPlan.monthlyPriceVnd;
      if (remainingDays > 0 && currentCyclePrice > 0) {
        const rawCredit = Math.round((remainingDays / currentCycleTotalDays) * currentCyclePrice);
        prorationCreditVnd = Math.min(rawCredit, baseAmountVnd);
        prorationNote = `Khấu trừ theo ngày cho ${remainingDays} ngày còn lại của ${currentPlan.name} (${new Intl.NumberFormat('vi-VN').format(prorationCreditVnd)} đ).`;
      }
    }
  } else {
    actionType = 'SAME_PLAN';
  }

  const subtotalAfterProrationVnd = Math.max(0, baseAmountVnd - prorationCreditVnd);
  const vatAmountVnd = cfg.vatEnabled
    ? Math.round((subtotalAfterProrationVnd * cfg.vatRatePercent) / 100)
    : 0;
  const totalAmountVnd = subtotalAfterProrationVnd + vatAmountVnd;

  // Nếu gia hạn cùng gói đang còn hạn thì cộng nối tiếp từ ngày hết hạn hiện tại
  const anchorDate =
    actionType === 'RENEW' && subscription.expiresAt && new Date(subscription.expiresAt) > now
      ? new Date(subscription.expiresAt)
      : now;
  const newExpiresAt = new Date(anchorDate.getTime() + cycleDays * 24 * 60 * 60 * 1000).toISOString();

  return {
    targetPlan,
    billingCycle,
    actionType,
    baseAmountVnd,
    prorationCreditVnd,
    subtotalAfterProrationVnd,
    vatEnabled: cfg.vatEnabled,
    vatRatePercent: cfg.vatRatePercent,
    vatAmountVnd,
    totalAmountVnd,
    newExpiresAt,
    prorationNote,
  };
}

export async function writeMonetizationAuditLog(input: {
  actor: SessionActor;
  actionType: string;
  summary: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  const rawStr = JSON.stringify(input.details ?? {});
  const maskedInput = maskVietnamesePii(rawStr);
  const maskedSummary = maskVietnamesePii(input.summary);
  const auditCode = `AUD-BIL-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;

  await db.insert(auditLogs).values({
    auditCode,
    userEmail: input.actor.email,
    userRole: input.actor.role,
    audienceContext: input.actor.audienceLock === 'ALL' ? 'SME' : input.actor.audienceLock,
    transactionDate: new Date().toISOString().slice(0, 10),
    actionType: input.actionType,
    rawInputMasked: maskedInput.maskedText.slice(0, 1800),
    piiMaskedCount: maskedInput.entitiesDetected.length + maskedSummary.entitiesDetected.length,
    citedLegalNodes: '[]',
    citedHandbookVersion: 'N/A',
    taxRuleVersionUsed: 'N/A',
    taxCalculationResultJson: null,
    guardrailDecision: 'SAFE_ANSWER',
    finalResponseSummary: maskedSummary.maskedText.slice(0, 1800),
    approvedBy: input.actor.fullName,
  });
}

export async function getUserNotifications(userEmail: string) {
  return db
    .select()
    .from(userNotifications)
    .where(eq(userNotifications.userEmail, userEmail))
    .orderBy(desc(userNotifications.createdAt))
    .limit(25);
}

export async function getUserSavedCalculations(userEmail: string) {
  return db
    .select()
    .from(savedTaxCalculations)
    .where(eq(savedTaxCalculations.userEmail, userEmail))
    .orderBy(desc(savedTaxCalculations.createdAt))
    .limit(100);
}

export async function deleteUserSavedCalculation(userEmail: string, calcCode: string) {
  return db
    .delete(savedTaxCalculations)
    .where(and(eq(savedTaxCalculations.userEmail, userEmail), eq(savedTaxCalculations.calcCode, calcCode)));
}
