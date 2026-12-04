// src/routes/billingAndAdsRoutes.ts
// Toàn bộ REST API cho:
// 1. Gói dịch vụ, thanh toán (VNPay/MoMo/VietQR), webhook xác thực chữ ký, thuê bao, thông báo
// 2. Lưu bảng tính thuế & kiểm tra quyền xuất/tài liệu chuyên sâu phía máy chủ
// 3. Gọi trực tiếp chuyên gia (Gói Đặc biệt) & hàng đợi chuyên gia
// 4. Banner quảng cáo có quản trị, đếm hiển thị/nhấp và báo cáo doanh thu

import express from 'express';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adBanners,
  adMetricsDaily,
  billingConfig,
  callCenterTickets,
  expertCallSessions,
  expertPresence,
  paymentTransactions,
  planConfigHistory,
  savedTaxCalculations,
  servicePlans,
  userNotifications,
  users,
  userSubscriptions,
  vault2ExpertDocs,
  vault4Handbooks,
} from '../db/schema.ts';
import type {
  AdSlotCode,
  BillingCycle,
  PaymentProviderCode,
  PlanCode,
} from '../types.ts';
import {
  calculateCheckoutPreview,
  checkServerEntitlement,
  createNotificationIfNew,
  DEFAULT_AD_SLOTS_CONFIG,
  deleteUserSavedCalculation,
  ensureMonetizationSeeded,
  getBillingConfigInfo,
  getMonthlyUsageInfo,
  getOrEvaluateUserSubscription,
  getPlanByCode,
  getPlanRank,
  getUserNotifications,
  getUserSavedCalculations,
  incrementExpertCallMinutesUsage,
  isInternalRole,
  listServicePlans,
  type SessionActor,
  writeMonetizationAuditLog,
} from '../services/entitlementService.ts';
import { getPaymentProvider, isVoipProviderConfigured } from '../services/paymentGateways.ts';

type AuthedRequest = express.Request & {
  sessionUser?: SessionActor & {
    organizationName: string;
    taxCode: string;
    allowedVaults: number[];
  };
};

interface RouteDependencies {
  requireAuthMiddleware: express.RequestHandler;
  optionalAuthMiddleware: express.RequestHandler;
  requireRole: (roles: string[]) => express.RequestHandler;
}

const VALID_PLAN_CODES = new Set<PlanCode>(['BASIC', 'ADVANCED', 'SPECIAL']);
const VALID_CYCLES = new Set<BillingCycle>(['MONTHLY', 'YEARLY']);
const VALID_PROVIDERS = new Set<PaymentProviderCode>(['VNPAY', 'MOMO', 'VIETQR']);
const VALID_SLOTS = new Set<AdSlotCode>([
  'LOGIN_SIDE',
  'SIDEBAR_BOTTOM',
  'HOME_TOP',
  'KNOWLEDGE_INLINE',
  'TAX_RESULT_BOTTOM',
  'TICKET_SIDE',
]);
const VALID_AD_STATUSES = new Set(['DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'PAUSED', 'ENDED']);
const MAX_BANNER_IMAGE_BYTES = 200 * 1024; // 200 KB

function validateBannerTargetUrl(rawUrl: string): { ok: boolean; normalized?: string; error?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { ok: false, error: 'Đường dẫn đích không được để trống.' };
  // Cho phép đường dẫn nội bộ dạng /goi-dich-vu... cho banner nội bộ
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return { ok: true, normalized: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'Đường dẫn đích chỉ chấp nhận giao thức http:// hoặc https://.' };
    }
    return { ok: true, normalized: parsed.toString() };
  } catch {
    return { ok: false, error: 'Đường dẫn đích không đúng định dạng URL hợp lệ.' };
  }
}

function validateBannerImageUrl(
  rawUrl: string,
  sizeBytes?: number
): { ok: boolean; estimatedBytes: number; error?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { ok: false, estimatedBytes: 0, error: 'Ảnh banner không được để trống.' };

  if (trimmed.startsWith('data:')) {
    const match = /^data:image\/(webp|png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/i.exec(trimmed);
    if (!match) {
      return {
        ok: false,
        estimatedBytes: 0,
        error: 'Chỉ chấp nhận ảnh định dạng WebP, PNG hoặc JPG (không chấp nhận SVG hay tệp khác).',
      };
    }
    const approxBytes = Math.ceil((match[2].length * 3) / 4);
    if (approxBytes > MAX_BANNER_IMAGE_BYTES) {
      return {
        ok: false,
        estimatedBytes: approxBytes,
        error: `Dung lượng ảnh vượt quá giới hạn 200 KB (hiện khoảng ${Math.round(approxBytes / 1024)} KB).`,
      };
    }
    return { ok: true, estimatedBytes: approxBytes };
  }

  if (trimmed.startsWith('/assets/banners/')) {
    if (!/\.(webp|png|jpe?g)$/i.test(trimmed)) {
      return { ok: false, estimatedBytes: 0, error: 'Ảnh nội bộ phải có đuôi .webp, .png hoặc .jpg.' };
    }
    return { ok: true, estimatedBytes: Number(sizeBytes || 24000) };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, estimatedBytes: 0, error: 'URL ảnh chỉ chấp nhận http:// hoặc https://.' };
    }
    const providedSize = Number(sizeBytes || 0);
    if (providedSize > MAX_BANNER_IMAGE_BYTES) {
      return {
        ok: false,
        estimatedBytes: providedSize,
        error: 'Dung lượng ảnh khai báo vượt quá giới hạn 200 KB.',
      };
    }
    return { ok: true, estimatedBytes: providedSize };
  } catch {
    return { ok: false, estimatedBytes: 0, error: 'URL ảnh không hợp lệ.' };
  }
}

function escapeCsvCell(val: unknown): string {
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

// =========================================================================
// PIPELINE XỬ LÝ WEBHOOK ĐÃ XÁC THỰC CHỮ KÝ (DÙNG CHUNG CHO CẢ THẬT VÀ SANDBOX)
// Đảm bảo idempotency: giao dịch đã SUCCEEDED không bao giờ cộng dồn hay kích hoạt 2 lần.
// =========================================================================
async function processVerifiedPaymentWebhook(
  providerCode: PaymentProviderCode,
  payload: Record<string, unknown>,
  signatureHeader: string | undefined
): Promise<{ status: number; body: Record<string, unknown> }> {
  await ensureMonetizationSeeded();
  const adapter = getPaymentProvider(providerCode);
  const verified = adapter.verifyWebhook(payload, signatureHeader);

  if (!verified.valid) {
    return {
      status: 401,
      body: { error: verified.reason || 'Chữ ký xác thực webhook không hợp lệ.' },
    };
  }

  const [tx] = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.transactionCode, verified.transactionCode))
    .limit(1);

  if (!tx) {
    return { status: 404, body: { error: 'Không tìm thấy giao dịch tương ứng với mã webhook.' } };
  }

  // Idempotency guard: đã xử lý thành công rồi thì bỏ qua an toàn
  if (tx.webhookVerified && tx.status === 'SUCCEEDED') {
    return {
      status: 200,
      body: {
        ok: true,
        idempotent: true,
        transactionCode: tx.transactionCode,
        status: tx.status,
      },
    };
  }

  const now = new Date();
  const [userRow] = await db.select().from(users).where(eq(users.id, tx.userId)).limit(1);

  if (verified.outcome === 'SUCCEEDED') {
    if (verified.paidAmountVnd > 0 && verified.paidAmountVnd < tx.totalAmountVnd) {
      await db
        .update(paymentTransactions)
        .set({
          status: 'FAILED',
          webhookVerified: true,
          webhookEventId: verified.webhookEventId,
          reconciliationJson: JSON.stringify({
            ...verified.sanitizedSummary,
            mismatchReason: 'Số tiền nhận được nhỏ hơn tổng số tiền đơn hàng.',
          }),
        })
        .where(eq(paymentTransactions.id, tx.id));
      return { status: 400, body: { error: 'Số tiền thanh toán không khớp với giá trị đơn hàng.' } };
    }

    // Cập nhật giao dịch thành công
    await db
      .update(paymentTransactions)
      .set({
        status: 'SUCCEEDED',
        paidAt: now,
        webhookVerified: true,
        webhookEventId: verified.webhookEventId,
        reconciliationJson: JSON.stringify(verified.sanitizedSummary),
      })
      .where(eq(paymentTransactions.id, tx.id));

    // Kích hoạt hoặc gia hạn thuê bao ngay lập tức sau khi webhook đã xác thực
    const cfg = await getBillingConfigInfo();
    const cycleDays = tx.billingCycle === 'YEARLY' ? 365 : 30;
    const [existingSub] = await db
      .select()
      .from(userSubscriptions)
      .where(eq(userSubscriptions.userId, tx.userId))
      .limit(1);

    const isSamePlanRenewal =
      existingSub &&
      existingSub.planCode === tx.planCode &&
      existingSub.expiresAt &&
      new Date(existingSub.expiresAt) > now;
    const anchor = isSamePlanRenewal && existingSub.expiresAt ? new Date(existingSub.expiresAt) : now;
    const newExpiresAt = new Date(anchor.getTime() + cycleDays * 24 * 60 * 60 * 1000);
    const newGraceEndsAt = new Date(newExpiresAt.getTime() + cfg.gracePeriodDays * 24 * 60 * 60 * 1000);

    if (existingSub) {
      await db
        .update(userSubscriptions)
        .set({
          planCode: tx.planCode,
          billingCycle: tx.billingCycle,
          status: 'ACTIVE',
          pendingPlanCode: null,
          pendingBillingCycle: null,
          autoRenew: tx.autoRenewRequested,
          autoRenewConsentAt: tx.autoRenewRequested ? now : existingSub.autoRenewConsentAt,
          startedAt: isSamePlanRenewal ? existingSub.startedAt : now,
          expiresAt: newExpiresAt,
          graceEndsAt: newGraceEndsAt,
          cancelledAt: null,
          updatedAt: now,
        })
        .where(eq(userSubscriptions.id, existingSub.id));
    } else if (userRow) {
      await db.insert(userSubscriptions).values({
        userId: userRow.id,
        userEmail: userRow.email,
        userUid: userRow.uid,
        planCode: tx.planCode,
        billingCycle: tx.billingCycle,
        status: 'ACTIVE',
        autoRenew: tx.autoRenewRequested,
        autoRenewConsentAt: tx.autoRenewRequested ? now : null,
        startedAt: now,
        expiresAt: newExpiresAt,
        graceEndsAt: newGraceEndsAt,
      });
    }

    const plan = await getPlanByCode(tx.planCode);
    await createNotificationIfNew({
      dedupeKey: `PAYMENT_SUCCESS::${tx.transactionCode}`,
      userEmail: tx.userEmail,
      type: 'PAYMENT_SUCCESS',
      title: `Kích hoạt thành công ${plan.name}`,
      message: `Giao dịch ${tx.transactionCode} đã được xác nhận${tx.isMock ? ' (chế độ mô phỏng)' : ''}. Gói ${plan.name} có hiệu lực đến ngày ${newExpiresAt.toISOString().slice(0, 10)}.`,
    });

    if (userRow) {
      await writeMonetizationAuditLog({
        actor: {
          id: userRow.id,
          uid: userRow.uid,
          email: userRow.email,
          fullName: userRow.fullName,
          role: userRow.role,
          audienceLock: userRow.audienceLock,
        },
        actionType: tx.isMock ? 'BILLING_WEBHOOK_MOCK_SUCCEEDED' : 'BILLING_WEBHOOK_SUCCEEDED',
        summary: `Xác thực thanh toán ${tx.transactionCode} cho gói ${tx.planCode} (${tx.billingCycle}), tổng ${tx.totalAmountVnd} đ.`,
        details: {
          transactionCode: tx.transactionCode,
          provider: tx.provider,
          isMock: tx.isMock,
          totalAmountVnd: tx.totalAmountVnd,
          webhookEventId: verified.webhookEventId,
        },
      });
    }

    return {
      status: 200,
      body: {
        ok: true,
        transactionCode: tx.transactionCode,
        status: 'SUCCEEDED',
        planCode: tx.planCode,
        expiresAt: newExpiresAt.toISOString(),
      },
    };
  }

  // FAILED or CANCELLED
  const nextStatus = verified.outcome === 'CANCELLED' ? 'CANCELLED' : 'FAILED';
  await db
    .update(paymentTransactions)
    .set({
      status: nextStatus,
      webhookVerified: true,
      webhookEventId: verified.webhookEventId,
      reconciliationJson: JSON.stringify(verified.sanitizedSummary),
    })
    .where(eq(paymentTransactions.id, tx.id));

  await createNotificationIfNew({
    dedupeKey: `PAYMENT_FAILED::${tx.transactionCode}`,
    userEmail: tx.userEmail,
    type: 'PAYMENT_FAILED',
    title: nextStatus === 'CANCELLED' ? 'Giao dịch đã bị hủy' : 'Thanh toán chưa thành công',
    message: `Giao dịch ${tx.transactionCode} chưa hoàn tất. Quyền lợi gói hiện tại của bạn vẫn giữ nguyên; bạn có thể thử thanh toán lại.`,
  });

  return {
    status: 200,
    body: { ok: true, transactionCode: tx.transactionCode, status: nextStatus },
  };
}

export function createBillingAndAdsRouter(deps: RouteDependencies): express.Router {
  const router = express.Router();
  const { requireAuthMiddleware, optionalAuthMiddleware, requireRole } = deps;

  // =========================================================================
  // 1. GÓI DỊCH VỤ, THANH TOÁN, WEBHOOK & THUÊ BAO
  // =========================================================================

  router.get('/api/v1/billing/plans', async (_req, res) => {
    try {
      const plans = await listServicePlans(false);
      const config = await getBillingConfigInfo();
      return res.json({ plans, config });
    } catch (err) {
      console.error('[GET /api/v1/billing/plans]', err);
      return res.status(500).json({ error: 'Không tải được danh sách gói dịch vụ.' });
    }
  });

  router.get('/api/v1/billing/me', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const { subscription, plan } = await getOrEvaluateUserSubscription(actor);
      const usage = await getMonthlyUsageInfo(actor, plan);
      const config = await getBillingConfigInfo();
      const notifications = await getUserNotifications(actor.email);
      const recentTransactions = await db
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.userEmail, actor.email))
        .orderBy(desc(paymentTransactions.createdAt))
        .limit(20);

      return res.json({
        subscription,
        plan,
        usage,
        config,
        notifications: notifications.map((n) => ({
          id: n.id,
          dedupeKey: n.dedupeKey,
          type: n.type,
          title: n.title,
          message: n.message,
          isRead: n.isRead,
          createdAt: n.createdAt ? n.createdAt.toISOString() : new Date().toISOString(),
        })),
        recentTransactions: recentTransactions.map((t) => ({
          id: t.id,
          transactionCode: t.transactionCode,
          userId: t.userId,
          userEmail: t.userEmail,
          planCode: t.planCode,
          billingCycle: t.billingCycle,
          provider: t.provider,
          isMock: t.isMock,
          baseAmountVnd: t.baseAmountVnd,
          prorationCreditVnd: t.prorationCreditVnd,
          vatAmountVnd: t.vatAmountVnd,
          totalAmountVnd: t.totalAmountVnd,
          status: t.status,
          autoRenewRequested: t.autoRenewRequested,
          expiresAt: t.expiresAt.toISOString(),
          paidAt: t.paidAt ? t.paidAt.toISOString() : null,
          webhookVerified: t.webhookVerified,
          createdAt: t.createdAt ? t.createdAt.toISOString() : new Date().toISOString(),
        })),
      });
    } catch (err) {
      console.error('[GET /api/v1/billing/me]', err);
      return res.status(500).json({ error: 'Không tải được thông tin thuê bao của bạn.' });
    }
  });

  router.post('/api/v1/billing/preview-checkout', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const planCode = String(req.body?.planCode || '').toUpperCase() as PlanCode;
      const billingCycle = String(req.body?.billingCycle || 'MONTHLY').toUpperCase() as BillingCycle;

      if (!VALID_PLAN_CODES.has(planCode) || !VALID_CYCLES.has(billingCycle)) {
        return res.status(400).json({ error: 'Mã gói dịch vụ hoặc chu kỳ thanh toán không hợp lệ.' });
      }
      const preview = await calculateCheckoutPreview(actor, planCode, billingCycle);
      return res.json({ preview });
    } catch (err) {
      console.error('[POST /api/v1/billing/preview-checkout]', err);
      return res.status(500).json({ error: 'Không tính được chi tiết đơn hàng nâng cấp.' });
    }
  });

  router.post('/api/v1/billing/checkout', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const planCode = String(req.body?.planCode || '').toUpperCase() as PlanCode;
      const billingCycle = String(req.body?.billingCycle || 'MONTHLY').toUpperCase() as BillingCycle;
      const provider = String(req.body?.provider || 'VIETQR').toUpperCase() as PaymentProviderCode;
      const autoRenewConsent = Boolean(req.body?.autoRenewConsent);

      if (!VALID_PLAN_CODES.has(planCode) || !VALID_CYCLES.has(billingCycle) || !VALID_PROVIDERS.has(provider)) {
        return res.status(400).json({ error: 'Thông tin gói dịch vụ, chu kỳ hoặc phương thức thanh toán không hợp lệ.' });
      }

      if (planCode === 'BASIC') {
        return res.status(400).json({ error: 'Gói Cơ bản miễn phí. Hãy dùng chức năng đặt lịch hạ gói ở mục Thuê bao của tôi.' });
      }

      const cfg = await getBillingConfigInfo();
      if (
        (provider === 'VNPAY' && !cfg.vnpayEnabled) ||
        (provider === 'MOMO' && !cfg.momoEnabled) ||
        (provider === 'VIETQR' && !cfg.vietqrEnabled)
      ) {
        return res.status(400).json({ error: 'Phương thức thanh toán này hiện đang tạm tắt bởi quản trị viên.' });
      }

      const preview = await calculateCheckoutPreview(actor, planCode, billingCycle);
      if (!preview.targetPlan.isActive) {
        return res.status(400).json({ error: 'Gói dịch vụ này hiện không mở đăng ký mới.' });
      }
      if (preview.actionType === 'DOWNGRADE_NEXT_CYCLE') {
        return res.status(400).json({
          error: 'Để hạ xuống gói thấp hơn, vui lòng đặt lịch hạ gói áp dụng vào cuối chu kỳ hiện tại.',
        });
      }

      const txCode = `HV${Date.now().toString().slice(-8)}${Math.floor(100 + Math.random() * 900)}`;
      const adapter = getPaymentProvider(provider);
      const appUrl = process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`;
      const checkout = adapter.createCheckout({
        transactionCode: txCode,
        amountVnd: preview.totalAmountVnd,
        planCode,
        billingCycle,
        userEmail: actor.email,
        orderInfo: `Thanh toan ${preview.targetPlan.name} (${billingCycle}) - ${txCode}`,
        returnUrl: `${appUrl}/goi-dich-vu?tx=${txCode}`,
        ipAddress: req.ip || '127.0.0.1',
      });

      const expiresAt = new Date(Date.now() + checkout.expiresInSeconds * 1000);
      const [created] = await db
        .insert(paymentTransactions)
        .values({
          transactionCode: txCode,
          userId: actor.id,
          userEmail: actor.email,
          planCode,
          billingCycle,
          provider,
          isMock: checkout.isMock,
          baseAmountVnd: preview.baseAmountVnd,
          prorationCreditVnd: preview.prorationCreditVnd,
          vatAmountVnd: preview.vatAmountVnd,
          totalAmountVnd: preview.totalAmountVnd,
          status: 'PENDING',
          autoRenewRequested: autoRenewConsent,
          expiresAt,
          webhookVerified: false,
        })
        .returning();

      return res.status(201).json({
        transaction: {
          ...created,
          expiresAt: created.expiresAt.toISOString(),
          paidAt: null,
          createdAt: created.createdAt ? created.createdAt.toISOString() : new Date().toISOString(),
        },
        checkout,
        preview,
      });
    } catch (err) {
      console.error('[POST /api/v1/billing/checkout]', err);
      return res.status(500).json({ error: 'Không tạo được đơn hàng thanh toán.' });
    }
  });

  router.get('/api/v1/billing/payments/:txCode/status', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const txCode = String(req.params.txCode || '').trim();
      const [tx] = await db
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.transactionCode, txCode))
        .limit(1);

      if (!tx) return res.status(404).json({ error: 'Không tìm thấy mã giao dịch.' });
      if (tx.userId !== actor.id && actor.role !== 'ADMIN') {
        return res.status(403).json({ error: 'Bạn không có quyền xem giao dịch này.' });
      }

      let currentTx = tx;
      if (currentTx.status === 'PENDING' && new Date() > new Date(currentTx.expiresAt)) {
        const [expired] = await db
          .update(paymentTransactions)
          .set({ status: 'EXPIRED' })
          .where(eq(paymentTransactions.id, currentTx.id))
          .returning();
        currentTx = expired;
      }

      return res.json({
        transaction: {
          ...currentTx,
          expiresAt: currentTx.expiresAt.toISOString(),
          paidAt: currentTx.paidAt ? currentTx.paidAt.toISOString() : null,
          createdAt: currentTx.createdAt ? currentTx.createdAt.toISOString() : new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('[GET /api/v1/billing/payments/:txCode/status]', err);
      return res.status(500).json({ error: 'Không kiểm tra được trạng thái giao dịch.' });
    }
  });

  // Giả lập webhook chỉ dùng khi giao dịch ở chế độ sandbox/mock — ký HMAC trên server rồi đi qua đúng pipeline webhook thật
  router.post('/api/v1/billing/payments/:txCode/simulate-webhook', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const txCode = String(req.params.txCode || '').trim();
      const outcome = String(req.body?.outcome || 'SUCCEEDED').toUpperCase();
      if (!['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(outcome)) {
        return res.status(400).json({ error: 'Trạng thái mô phỏng không hợp lệ.' });
      }

      const [tx] = await db
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.transactionCode, txCode))
        .limit(1);

      if (!tx) return res.status(404).json({ error: 'Không tìm thấy mã giao dịch.' });
      if (tx.userId !== actor.id && actor.role !== 'ADMIN') {
        return res.status(403).json({ error: 'Bạn không có quyền thao tác trên giao dịch này.' });
      }
      if (!tx.isMock) {
        return res.status(403).json({
          error: 'Giao dịch đang kết nối cổng thanh toán thật — không được phép mô phỏng webhook.',
        });
      }

      const providerCode = tx.provider as PaymentProviderCode;
      const adapter = getPaymentProvider(providerCode);
      const webhookPayload: Record<string, unknown> = {
        transactionCode: tx.transactionCode,
        amountVnd: tx.totalAmountVnd,
        outcome,
        provider: providerCode,
        isMock: true,
        webhookEventId: `MOCK-${providerCode}-${tx.transactionCode}-${Date.now()}`,
      };
      const signature = adapter.signSandboxWebhook(webhookPayload);
      const result = await processVerifiedPaymentWebhook(providerCode, webhookPayload, signature);
      return res.status(result.status).json(result.body);
    } catch (err) {
      console.error('[POST /api/v1/billing/payments/:txCode/simulate-webhook]', err);
      return res.status(500).json({ error: 'Lỗi khi xử lý webhook mô phỏng.' });
    }
  });

  // Endpoint webhook thật cho cổng thanh toán (VNPay / MoMo / VietQR) — xác thực chữ ký HMAC bắt buộc
  router.post('/api/v1/billing/webhooks/:provider', async (req, res) => {
    try {
      const providerCode = String(req.params.provider || '').toUpperCase() as PaymentProviderCode;
      if (!VALID_PROVIDERS.has(providerCode)) {
        return res.status(400).json({ error: 'Cổng thanh toán không được hỗ trợ.' });
      }
      const sigHeader = req.get('x-webhook-signature') || req.get('x-signature') || undefined;
      const result = await processVerifiedPaymentWebhook(
        providerCode,
        (req.body || {}) as Record<string, unknown>,
        sigHeader
      );
      return res.status(result.status).json(result.body);
    } catch (err) {
      console.error('[POST /api/v1/billing/webhooks/:provider]', err);
      return res.status(500).json({ error: 'Lỗi xử lý webhook thanh toán.' });
    }
  });

  router.post('/api/v1/billing/subscription/auto-renew', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const autoRenew = Boolean(req.body?.autoRenew);
      await getOrEvaluateUserSubscription(actor);
      const now = new Date();
      await db
        .update(userSubscriptions)
        .set({
          autoRenew,
          autoRenewConsentAt: autoRenew ? now : undefined,
          cancelledAt: autoRenew ? null : now,
          status: autoRenew ? 'ACTIVE' : 'CANCELLED',
          updatedAt: now,
        })
        .where(eq(userSubscriptions.userEmail, actor.email));

      const refreshed = await getOrEvaluateUserSubscription(actor);
      return res.json({
        ok: true,
        subscription: refreshed.subscription,
        message: autoRenew
          ? 'Đã bật tự động gia hạn cho chu kỳ tiếp theo.'
          : 'Đã tắt tự động gia hạn. Bạn vẫn giữ nguyên quyền lợi gói cho đến hết ngày hết hạn hiện tại.',
      });
    } catch (err) {
      console.error('[POST /api/v1/billing/subscription/auto-renew]', err);
      return res.status(500).json({ error: 'Không cập nhật được cài đặt gia hạn.' });
    }
  });

  router.post('/api/v1/billing/subscription/downgrade', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const targetPlanCode = String(req.body?.targetPlanCode || '').toUpperCase() as PlanCode;
      const targetBillingCycle = String(req.body?.billingCycle || 'MONTHLY').toUpperCase() as BillingCycle;

      if (!VALID_PLAN_CODES.has(targetPlanCode) || !VALID_CYCLES.has(targetBillingCycle)) {
        return res.status(400).json({ error: 'Gói dịch vụ mục tiêu không hợp lệ.' });
      }

      const { subscription } = await getOrEvaluateUserSubscription(actor);
      if (getPlanRank(targetPlanCode) >= getPlanRank(subscription.planCode)) {
        return res.status(400).json({ error: 'Vui lòng chọn gói thấp hơn gói hiện tại để đặt lịch hạ gói.' });
      }

      await db
        .update(userSubscriptions)
        .set({
          pendingPlanCode: targetPlanCode,
          pendingBillingCycle: targetBillingCycle,
          autoRenew: targetPlanCode !== 'BASIC' ? subscription.autoRenew : false,
          updatedAt: new Date(),
        })
        .where(eq(userSubscriptions.userEmail, actor.email));

      const refreshed = await getOrEvaluateUserSubscription(actor);
      return res.json({
        ok: true,
        subscription: refreshed.subscription,
        message: 'Đã đặt lịch chuyển gói vào cuối chu kỳ hiện tại. Quyền lợi gói đang dùng vẫn giữ nguyên cho đến hết hạn.',
      });
    } catch (err) {
      console.error('[POST /api/v1/billing/subscription/downgrade]', err);
      return res.status(500).json({ error: 'Không đặt được lịch hạ gói.' });
    }
  });

  router.post('/api/v1/billing/notifications/read', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const notificationId = req.body?.id ? Number(req.body.id) : null;
      if (notificationId) {
        await db
          .update(userNotifications)
          .set({ isRead: true })
          .where(and(eq(userNotifications.id, notificationId), eq(userNotifications.userEmail, actor.email)));
      } else {
        await db
          .update(userNotifications)
          .set({ isRead: true })
          .where(eq(userNotifications.userEmail, actor.email));
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[POST /api/v1/billing/notifications/read]', err);
      return res.status(500).json({ error: 'Không đánh dấu được thông báo đã đọc.' });
    }
  });

  // =========================================================================
  // 2. BẢNG TÍNH THUẾ ĐÃ LƯU & KIỂM TRA QUYỀN XUẤT / NỘI DUNG CHUYÊN SÂU PHÍA MÁY CHỦ
  // =========================================================================

  router.get('/api/v1/tax/saved', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const rows = await getUserSavedCalculations(actor.email);
      return res.json({
        items: rows.map((r) => ({
          id: r.id,
          calcCode: r.calcCode,
          label: r.label,
          category: r.category,
          audience: r.audience,
          transactionDate: r.transactionDate,
          totalTaxPayableVnd: r.totalTaxPayableVnd,
          payload: JSON.parse(r.payloadJson),
          createdAt: r.createdAt ? r.createdAt.toISOString() : new Date().toISOString(),
        })),
      });
    } catch (err) {
      console.error('[GET /api/v1/tax/saved]', err);
      return res.status(500).json({ error: 'Không tải được danh sách bảng tính đã lưu.' });
    }
  });

  router.post('/api/v1/tax/saved', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const entitlement = await checkServerEntitlement(actor, 'SAVED_CALC_QUOTA');
      if (!entitlement.allowed) {
        return res.status(403).json(entitlement.body);
      }

      const label = String(req.body?.label || '').trim().slice(0, 140);
      const category = String(req.body?.category || 'TAX_CALC').trim().slice(0, 60);
      const audience = String(req.body?.audience || actor.audienceLock || 'SME').trim();
      const transactionDate = String(req.body?.transactionDate || new Date().toISOString().slice(0, 10)).trim();
      const totalTaxPayableVnd = Math.max(0, Math.round(Number(req.body?.totalTaxPayableVnd || 0)));
      const payload = req.body?.payload ?? {};

      if (!label) {
        return res.status(400).json({ error: 'Vui lòng nhập tên gợi nhớ cho bảng tính thuế.' });
      }

      const calcCode = `CALC-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
      const [inserted] = await db
        .insert(savedTaxCalculations)
        .values({
          calcCode,
          userId: actor.id,
          userEmail: actor.email,
          label,
          category,
          audience,
          transactionDate,
          totalTaxPayableVnd,
          payloadJson: JSON.stringify(payload),
        })
        .returning();

      return res.status(201).json({
        item: {
          id: inserted.id,
          calcCode: inserted.calcCode,
          label: inserted.label,
          category: inserted.category,
          audience: inserted.audience,
          transactionDate: inserted.transactionDate,
          totalTaxPayableVnd: inserted.totalTaxPayableVnd,
          payload,
          createdAt: inserted.createdAt ? inserted.createdAt.toISOString() : new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('[POST /api/v1/tax/saved]', err);
      return res.status(500).json({ error: 'Không lưu được bảng tính thuế.' });
    }
  });

  router.delete('/api/v1/tax/saved/:calcCode', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const calcCode = String(req.params.calcCode || '').trim();
      await deleteUserSavedCalculation(actor.email, calcCode);
      return res.json({ ok: true });
    } catch (err) {
      console.error('[DELETE /api/v1/tax/saved/:calcCode]', err);
      return res.status(500).json({ error: 'Không xóa được bảng tính đã lưu.' });
    }
  });

  router.post('/api/v1/tax/export-check', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const entitlement = await checkServerEntitlement(actor, 'EXPORT_PDF');
      if (!entitlement.allowed) {
        return res.status(403).json(entitlement.body);
      }
      return res.json({ allowed: true, planCode: entitlement.plan.code });
    } catch (err) {
      console.error('[POST /api/v1/tax/export-check]', err);
      return res.status(500).json({ error: 'Không kiểm tra được quyền xuất bảng tính.' });
    }
  });

  // Kiểm tra quyền xem nội dung chuyên sâu theo gói phía máy chủ (chỉ trả phần cẩm nang chuyên sâu công khai đã xuất bản + kinh nghiệm tổng hợp không lộ hồ sơ nội bộ nhạy cảm)
  router.get('/api/v1/knowledge/deep/:handbookCode', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const entitlement = await checkServerEntitlement(actor, 'DEEP_CONTENT');
      if (!entitlement.allowed) {
        return res.status(403).json(entitlement.body);
      }

      const handbookCode = String(req.params.handbookCode || '').trim();
      const [handbook] = await db
        .select()
        .from(vault4Handbooks)
        .where(eq(vault4Handbooks.handbookCode, handbookCode))
        .limit(1);

      if (!handbook) {
        return res.status(404).json({ error: 'Không tìm thấy cẩm nang yêu cầu.' });
      }

      // Kiểm tra cách ly đối tượng khách hàng
      if (actor.audienceLock !== 'ALL' && handbook.audience !== actor.audienceLock) {
        return res.status(403).json({ error: 'Cẩm nang này không thuộc nhóm đối tượng tài khoản của bạn.' });
      }

      // Tìm các lưu ý chuyên sâu đã được tóm lược phù hợp nhóm đối tượng (không bao giờ trả raw sensitivity internal_only cho khách hàng ngoài phạm vi tóm tắt kiểm duyệt)
      const relatedExpertSummaries = await db
        .select({
          title: vault2ExpertDocs.title,
          category: vault2ExpertDocs.category,
          summary: vault2ExpertDocs.summary,
          riskWarning: vault2ExpertDocs.riskWarning,
        })
        .from(vault2ExpertDocs)
        .where(eq(vault2ExpertDocs.audienceScope, handbook.audience))
        .limit(3);

      return res.json({
        handbookCode: handbook.handbookCode,
        practicalScenario: handbook.practicalScenario,
        audioSummaryScript: handbook.audioSummaryScript,
        templateForms: JSON.parse(handbook.templateForms || '[]'),
        deepAuditNotes: relatedExpertSummaries.map((d) => ({
          title: d.title,
          summary: d.summary,
          riskWarning: d.riskWarning,
        })),
      });
    } catch (err) {
      console.error('[GET /api/v1/knowledge/deep/:handbookCode]', err);
      return res.status(500).json({ error: 'Không tải được hướng dẫn chuyên sâu.' });
    }
  });

  // =========================================================================
  // 3. GỌI TRỰC TIẾP CHUYÊN GIA (GÓI ĐẶC BIỆT) & HÀNG ĐỢI CHUYÊN GIA
  // =========================================================================

  router.get('/api/v1/calls/availability', requireAuthMiddleware, async (req, res) => {
    try {
      await ensureMonetizationSeeded();
      const actor = (req as AuthedRequest).sessionUser!;
      const cfg = await getBillingConfigInfo();
      const { subscription, plan } = await getOrEvaluateUserSubscription(actor);
      const usage = await getMonthlyUsageInfo(actor, plan);

      const experts = await db.select().from(expertPresence).orderBy(expertPresence.expertName);
      const onlineExperts = experts.filter((e) => e.status === 'ONLINE');

      // Tạo danh sách khung giờ đặt lịch (3 ngày làm việc tiếp theo, 4 khung giờ/ngày)
      const timeSlots: string[] = [];
      const base = new Date();
      for (let d = 0; d < 3; d++) {
        const dt = new Date(base.getTime() + d * 24 * 60 * 60 * 1000);
        const dateStr = dt.toISOString().slice(0, 10);
        for (const slot of ['09:00 - 09:30', '10:30 - 11:00', '14:00 - 14:30', '15:30 - 16:00']) {
          timeSlots.push(`${dateStr} | ${slot}`);
        }
      }

      return res.json({
        eligible: subscription.isInternalBypass || plan.hasDirectExpertCall,
        planCode: plan.code,
        remainingMinutes:
          usage.expertCallMinutesLimit < 0
            ? -1
            : Math.max(0, usage.expertCallMinutesLimit - usage.expertCallMinutesUsed),
        limitMinutes: usage.expertCallMinutesLimit,
        usedMinutes: usage.expertCallMinutesUsed,
        callNowEnabled: cfg.callNowEnabled,
        callScheduleEnabled: cfg.callScheduleEnabled,
        voipConfigured: isVoipProviderConfigured(),
        experts: experts.map((e) => ({
          email: e.expertEmail,
          name: e.expertName,
          status: e.status,
        })),
        onlineCount: onlineExperts.length,
        timeSlots,
      });
    } catch (err) {
      console.error('[GET /api/v1/calls/availability]', err);
      return res.status(500).json({ error: 'Không kiểm tra được lịch trực chuyên gia.' });
    }
  });

  router.post('/api/v1/calls/instant', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const entitlement = await checkServerEntitlement(actor, 'EXPERT_CALL_QUOTA');
      if (!entitlement.allowed) {
        return res.status(403).json(entitlement.body);
      }

      const cfg = await getBillingConfigInfo();
      if (!cfg.callNowEnabled) {
        return res.status(400).json({
          error: 'Chế độ gọi ngay hiện đang tạm tắt. Vui lòng chọn Đặt lịch gọi chuyên gia.',
          suggestSchedule: true,
        });
      }

      const issueSummary = String(req.body?.issueSummary || '').trim();
      if (!issueSummary) {
        return res.status(400).json({ error: 'Vui lòng mô tả ngắn vấn đề thuế cần trao đổi trước khi gọi.' });
      }

      const onlineExperts = await db
        .select()
        .from(expertPresence)
        .where(eq(expertPresence.status, 'ONLINE'));

      if (onlineExperts.length === 0) {
        return res.status(200).json({
          noExpertOnline: true,
          message: 'Hiện chưa có chuyên gia nào đang trực. Bạn có thể chuyển sang Đặt lịch gọi để chọn khung giờ phù hợp.',
        });
      }

      const chosenExpert = onlineExperts[0];
      const callCode = `CALL-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
      const isMock = !isVoipProviderConfigured();
      const now = new Date();

      const [session] = await db
        .insert(expertCallSessions)
        .values({
          callCode,
          customerEmail: actor.email,
          customerName: actor.fullName,
          customerPlanCode: entitlement.plan.code,
          expertEmail: chosenExpert.expertEmail,
          expertName: chosenExpert.expertName,
          mode: 'INSTANT',
          scheduledSlot: null,
          issueSummary,
          status: 'IN_CALL',
          startedAt: now,
          isMock,
        })
        .returning();

      return res.status(201).json({
        noExpertOnline: false,
        session: {
          ...session,
          startedAt: session.startedAt ? session.startedAt.toISOString() : null,
          endedAt: null,
          createdAt: session.createdAt ? session.createdAt.toISOString() : now.toISOString(),
        },
      });
    } catch (err) {
      console.error('[POST /api/v1/calls/instant]', err);
      return res.status(500).json({ error: 'Không khởi tạo được cuộc gọi chuyên gia.' });
    }
  });

  router.post('/api/v1/calls/schedule', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const entitlement = await checkServerEntitlement(actor, 'EXPERT_CALL_QUOTA');
      if (!entitlement.allowed) {
        return res.status(403).json(entitlement.body);
      }

      const cfg = await getBillingConfigInfo();
      if (!cfg.callScheduleEnabled) {
        return res.status(400).json({ error: 'Chức năng đặt lịch gọi hiện đang tạm tắt.' });
      }

      const scheduledSlot = String(req.body?.scheduledSlot || '').trim();
      const issueSummary = String(req.body?.issueSummary || '').trim();
      const expertEmail = String(req.body?.expertEmail || 'ANY').trim();

      if (!scheduledSlot || !issueSummary) {
        return res.status(400).json({ error: 'Vui lòng chọn khung giờ và mô tả ngắn vấn đề thuế cần tư vấn.' });
      }

      let resolvedExpertEmail: string | null = null;
      let resolvedExpertName = 'Chuyên gia bất kỳ đang trực';
      if (expertEmail && expertEmail !== 'ANY') {
        const [exp] = await db
          .select()
          .from(expertPresence)
          .where(eq(expertPresence.expertEmail, expertEmail))
          .limit(1);
        if (exp) {
          resolvedExpertEmail = exp.expertEmail;
          resolvedExpertName = exp.expertName;
        }
      }

      const callCode = `SCH-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
      const [session] = await db
        .insert(expertCallSessions)
        .values({
          callCode,
          customerEmail: actor.email,
          customerName: actor.fullName,
          customerPlanCode: entitlement.plan.code,
          expertEmail: resolvedExpertEmail,
          expertName: resolvedExpertName,
          mode: 'SCHEDULED',
          scheduledSlot,
          issueSummary,
          status: 'SCHEDULED',
          isMock: !isVoipProviderConfigured(),
        })
        .returning();

      await createNotificationIfNew({
        dedupeKey: `CALL_SCHEDULED::${callCode}`,
        userEmail: actor.email,
        type: 'CALL_SCHEDULED',
        title: 'Đã xác nhận lịch gọi chuyên gia thuế',
        message: `Lịch gọi ${callCode} vào khung giờ ${scheduledSlot} với ${resolvedExpertName} đã được ghi nhận.`,
      });

      return res.status(201).json({
        session: {
          ...session,
          startedAt: null,
          endedAt: null,
          createdAt: session.createdAt ? session.createdAt.toISOString() : new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('[POST /api/v1/calls/schedule]', err);
      return res.status(500).json({ error: 'Không tạo được lịch hẹn gọi chuyên gia.' });
    }
  });

  router.post('/api/v1/calls/:callCode/reschedule', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const callCode = String(req.params.callCode || '').trim();
      const scheduledSlot = String(req.body?.scheduledSlot || '').trim();
      if (!scheduledSlot) return res.status(400).json({ error: 'Vui lòng chọn khung giờ mới.' });

      const [existing] = await db
        .select()
        .from(expertCallSessions)
        .where(eq(expertCallSessions.callCode, callCode))
        .limit(1);

      if (!existing) return res.status(404).json({ error: 'Không tìm thấy lịch gọi.' });
      if (existing.customerEmail !== actor.email && !['EXPERT', 'ADMIN'].includes(actor.role)) {
        return res.status(403).json({ error: 'Bạn không có quyền đổi lịch cuộc gọi này.' });
      }
      if (existing.status !== 'SCHEDULED') {
        return res.status(400).json({ error: 'Chỉ có thể đổi lịch đối với cuộc gọi đang ở trạng thái Đã đặt lịch.' });
      }

      const [updated] = await db
        .update(expertCallSessions)
        .set({ scheduledSlot })
        .where(eq(expertCallSessions.id, existing.id))
        .returning();

      return res.json({ ok: true, session: updated });
    } catch (err) {
      console.error('[POST /api/v1/calls/:callCode/reschedule]', err);
      return res.status(500).json({ error: 'Không đổi được lịch gọi.' });
    }
  });

  router.post('/api/v1/calls/:callCode/cancel', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const callCode = String(req.params.callCode || '').trim();
      const [existing] = await db
        .select()
        .from(expertCallSessions)
        .where(eq(expertCallSessions.callCode, callCode))
        .limit(1);

      if (!existing) return res.status(404).json({ error: 'Không tìm thấy cuộc gọi.' });
      if (existing.customerEmail !== actor.email && !['EXPERT', 'ADMIN'].includes(actor.role)) {
        return res.status(403).json({ error: 'Bạn không có quyền hủy cuộc gọi này.' });
      }
      if (!['SCHEDULED', 'WAITING'].includes(existing.status)) {
        return res.status(400).json({ error: 'Không thể hủy cuộc gọi đã kết thúc hoặc đang diễn ra.' });
      }

      const [updated] = await db
        .update(expertCallSessions)
        .set({ status: 'CANCELLED', endedAt: new Date() })
        .where(eq(expertCallSessions.id, existing.id))
        .returning();

      return res.json({ ok: true, session: updated });
    } catch (err) {
      console.error('[POST /api/v1/calls/:callCode/cancel]', err);
      return res.status(500).json({ error: 'Không hủy được lịch gọi.' });
    }
  });

  router.post('/api/v1/calls/:callCode/end', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const callCode = String(req.params.callCode || '').trim();
      const rating = req.body?.rating ? Math.min(5, Math.max(1, Number(req.body.rating))) : null;
      const notes = String(req.body?.notes || '').trim().slice(0, 1500);
      const clientDurationSec = Math.max(0, Math.round(Number(req.body?.durationSeconds || 0)));

      const [existing] = await db
        .select()
        .from(expertCallSessions)
        .where(eq(expertCallSessions.callCode, callCode))
        .limit(1);

      if (!existing) return res.status(404).json({ error: 'Không tìm thấy phiên gọi.' });
      if (existing.customerEmail !== actor.email && !['EXPERT', 'ADMIN'].includes(actor.role)) {
        return res.status(403).json({ error: 'Bạn không có quyền kết thúc phiên gọi này.' });
      }

      const now = new Date();
      if (existing.status === 'COMPLETED') {
        // Cho phép khách hàng bổ sung đánh giá / ghi chú sau khi kết thúc cuộc gọi mà không trừ phút lần 2
        const [patched] = await db
          .update(expertCallSessions)
          .set({
            rating: rating ?? existing.rating,
            notes: notes || existing.notes,
          })
          .where(eq(expertCallSessions.id, existing.id))
          .returning();
        return res.json({ ok: true, session: patched, linkedTicketCode: patched.linkedTicketCode });
      }

      const elapsedFromStart = existing.startedAt
        ? Math.max(1, Math.round((now.getTime() - new Date(existing.startedAt).getTime()) / 1000))
        : 0;
      const durationSeconds = Math.max(elapsedFromStart, clientDurationSec, 1);
      const billedMinutes = Math.max(1, Math.ceil(durationSeconds / 60));

      // Tạo phiếu hỗ trợ tự động gắn kèm thẻ bối cảnh tiêu chuẩn để lưu lịch sử cuộc gọi
      const [customerRow] = await db
        .select()
        .from(users)
        .where(eq(users.email, existing.customerEmail))
        .limit(1);

      const linkedTicketCode = existing.linkedTicketCode || `TK-CALL-${Date.now().toString().slice(-6)}`;
      if (!existing.linkedTicketCode) {
        const contextCard = {
          source: 'DIRECT_EXPERT_CALL',
          callCode: existing.callCode,
          customerPlanCode: existing.customerPlanCode,
          durationSeconds,
          billedMinutes,
          expertName: existing.expertName || 'Chuyên gia thuế Hiển Vinh',
          issueSummary: existing.issueSummary,
          callMode: existing.isMock ? 'Mô phỏng trên trình duyệt (chưa nối tổng đài thật)' : 'Tổng đài VoIP',
          notes: notes || 'Đã hoàn tất phiên trao đổi trực tiếp với chuyên gia.',
        };

        await db
          .insert(callCenterTickets)
          .values({
            ticketCode: linkedTicketCode,
            createdByEmail: existing.customerEmail,
            createdByUid: customerRow?.uid || null,
            customerName: existing.customerName,
            customerTaxCode: customerRow?.taxCode || 'CHUA_CAP_NHAT',
            customerPhone: 'Gọi qua ứng dụng',
            audience: customerRow?.audienceLock === 'HKD' ? 'HKD' : 'SME',
            transactionDate: now.toISOString().slice(0, 10),
            routingTier: 'TIER_2_EXPERT',
            priority: 'HIGH',
            status: 'RESOLVED',
            subject: `[Gọi chuyên gia] ${existing.issueSummary.slice(0, 100)}`,
            contextCardJson: JSON.stringify(contextCard),
            agentNotes: `Tự động tạo từ phiên gọi trực tiếp ${existing.callCode} (${billedMinutes} phút).`,
            expertResolution: notes || `Đã tư vấn trực tiếp qua cuộc gọi ${existing.callCode} (${billedMinutes} phút).`,
            voipProvider: existing.isMock ? 'BROWSER_SANDBOX_SIMULATION' : process.env.VOIP_PROVIDER_NAME || 'VOIP_ADAPTER',
            qualityScore: rating,
          })
          .onConflictDoNothing({ target: callCenterTickets.ticketCode });
      }

      // Trừ số phút gọi thực tế vào hạn mức tháng của khách hàng
      if (customerRow) {
        await incrementExpertCallMinutesUsage(
          {
            id: customerRow.id,
            uid: customerRow.uid,
            email: customerRow.email,
            fullName: customerRow.fullName,
            role: customerRow.role,
            audienceLock: customerRow.audienceLock,
          },
          billedMinutes
        );
      }

      const [updated] = await db
        .update(expertCallSessions)
        .set({
          status: 'COMPLETED',
          endedAt: now,
          durationSeconds,
          billedMinutes,
          rating: rating ?? existing.rating,
          notes: notes || existing.notes,
          linkedTicketCode,
        })
        .where(eq(expertCallSessions.id, existing.id))
        .returning();

      return res.json({
        ok: true,
        session: {
          ...updated,
          startedAt: updated.startedAt ? updated.startedAt.toISOString() : null,
          endedAt: updated.endedAt ? updated.endedAt.toISOString() : null,
          createdAt: updated.createdAt ? updated.createdAt.toISOString() : now.toISOString(),
        },
        linkedTicketCode,
      });
    } catch (err) {
      console.error('[POST /api/v1/calls/:callCode/end]', err);
      return res.status(500).json({ error: 'Không thể kết thúc và ghi nhận cuộc gọi.' });
    }
  });

  router.get('/api/v1/calls/my-logs', requireAuthMiddleware, async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const rows = await db
        .select()
        .from(expertCallSessions)
        .where(eq(expertCallSessions.customerEmail, actor.email))
        .orderBy(desc(expertCallSessions.createdAt))
        .limit(30);

      return res.json({
        calls: rows.map((c) => ({
          ...c,
          startedAt: c.startedAt ? c.startedAt.toISOString() : null,
          endedAt: c.endedAt ? c.endedAt.toISOString() : null,
          createdAt: c.createdAt ? c.createdAt.toISOString() : new Date().toISOString(),
        })),
      });
    } catch (err) {
      console.error('[GET /api/v1/calls/my-logs]', err);
      return res.status(500).json({ error: 'Không tải được lịch sử cuộc gọi.' });
    }
  });

  // Trạng thái trực & hàng đợi gọi của Chuyên gia
  router.post('/api/v1/expert/presence', requireAuthMiddleware, requireRole(['EXPERT', 'ADMIN']), async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const status = String(req.body?.status || 'ONLINE').toUpperCase();
      if (!['ONLINE', 'BREAK', 'OFFLINE'].includes(status)) {
        return res.status(400).json({ error: 'Trạng thái trực không hợp lệ.' });
      }
      const existing = await db
        .select()
        .from(expertPresence)
        .where(eq(expertPresence.expertEmail, actor.email))
        .limit(1);
      if (existing.length > 0) {
        await db
          .update(expertPresence)
          .set({ status, expertName: actor.fullName, updatedAt: new Date() })
          .where(eq(expertPresence.expertEmail, actor.email));
      } else {
        await db.insert(expertPresence).values({
          expertEmail: actor.email,
          expertName: actor.fullName,
          status,
        });
      }
      return res.json({ ok: true, status });
    } catch (err) {
      console.error('[POST /api/v1/expert/presence]', err);
      return res.status(500).json({ error: 'Không cập nhật được trạng thái trực.' });
    }
  });

  router.get('/api/v1/expert/call-queue', requireAuthMiddleware, requireRole(['EXPERT', 'ADMIN']), async (req, res) => {
    try {
      await ensureMonetizationSeeded();
      const actor = (req as AuthedRequest).sessionUser!;
      const [myPresence] = await db
        .select()
        .from(expertPresence)
        .where(eq(expertPresence.expertEmail, actor.email))
        .limit(1);

      const allCalls = await db
        .select()
        .from(expertCallSessions)
        .orderBy(desc(expertCallSessions.createdAt))
        .limit(50);

      const activeQueue = allCalls.filter((c) => ['WAITING', 'IN_CALL', 'SCHEDULED'].includes(c.status));
      const enrichedQueue = await Promise.all(
        activeQueue.map(async (c) => {
          const [cust] = await db.select().from(users).where(eq(users.email, c.customerEmail)).limit(1);
          let remainingMinutes = 60;
          if (cust) {
            const { plan } = await getOrEvaluateUserSubscription({
              id: cust.id,
              uid: cust.uid,
              email: cust.email,
              fullName: cust.fullName,
              role: cust.role,
              audienceLock: cust.audienceLock,
            });
            const usage = await getMonthlyUsageInfo(
              {
                id: cust.id,
                uid: cust.uid,
                email: cust.email,
                fullName: cust.fullName,
                role: cust.role,
                audienceLock: cust.audienceLock,
              },
              plan
            );
            remainingMinutes =
              usage.expertCallMinutesLimit < 0
                ? -1
                : Math.max(0, usage.expertCallMinutesLimit - usage.expertCallMinutesUsed);
          }
          return {
            ...c,
            startedAt: c.startedAt ? c.startedAt.toISOString() : null,
            endedAt: c.endedAt ? c.endedAt.toISOString() : null,
            createdAt: c.createdAt ? c.createdAt.toISOString() : new Date().toISOString(),
            customerRemainingMinutes: remainingMinutes,
          };
        })
      );

      return res.json({
        presence: myPresence?.status || 'ONLINE',
        voipConfigured: isVoipProviderConfigured(),
        queue: enrichedQueue,
      });
    } catch (err) {
      console.error('[GET /api/v1/expert/call-queue]', err);
      return res.status(500).json({ error: 'Không tải được hàng đợi gọi chuyên gia.' });
    }
  });

  router.post(
    '/api/v1/expert/calls/:callCode/accept',
    requireAuthMiddleware,
    requireRole(['EXPERT', 'ADMIN']),
    async (req, res) => {
      try {
        const actor = (req as AuthedRequest).sessionUser!;
        const callCode = String(req.params.callCode || '').trim();
        const [existing] = await db
          .select()
          .from(expertCallSessions)
          .where(eq(expertCallSessions.callCode, callCode))
          .limit(1);
        if (!existing) return res.status(404).json({ error: 'Không tìm thấy cuộc gọi.' });
        if (!['WAITING', 'SCHEDULED', 'IN_CALL'].includes(existing.status)) {
          return res.status(400).json({ error: 'Cuộc gọi này không còn ở trạng thái chờ tiếp nhận.' });
        }

        const now = new Date();
        const [updated] = await db
          .update(expertCallSessions)
          .set({
            status: 'IN_CALL',
            expertEmail: actor.email,
            expertName: actor.fullName,
            startedAt: existing.startedAt || now,
          })
          .where(eq(expertCallSessions.id, existing.id))
          .returning();

        return res.json({
          ok: true,
          session: {
            ...updated,
            startedAt: updated.startedAt ? updated.startedAt.toISOString() : null,
            endedAt: null,
            createdAt: updated.createdAt ? updated.createdAt.toISOString() : now.toISOString(),
          },
        });
      } catch (err) {
        console.error('[POST /api/v1/expert/calls/:callCode/accept]', err);
        return res.status(500).json({ error: 'Không nhận được cuộc gọi.' });
      }
    }
  );

  router.get(
    '/api/v1/expert/call-logs',
    requireAuthMiddleware,
    requireRole(['AGENT', 'EXPERT', 'ADMIN']),
    async (req, res) => {
      try {
        const actor = (req as AuthedRequest).sessionUser!;
        const rows = await db
          .select()
          .from(expertCallSessions)
          .orderBy(desc(expertCallSessions.createdAt))
          .limit(50);

        // Tư vấn viên (AGENT) chỉ xem nhật ký các cuộc gọi đã gắn phiếu hỗ trợ, không có nút nhận cuộc gọi chuyên gia
        const filtered =
          actor.role === 'AGENT' ? rows.filter((r) => Boolean(r.linkedTicketCode)) : rows;

        return res.json({
          canAcceptCalls: actor.role === 'EXPERT' || actor.role === 'ADMIN',
          logs: filtered.map((c) => ({
            ...c,
            startedAt: c.startedAt ? c.startedAt.toISOString() : null,
            endedAt: c.endedAt ? c.endedAt.toISOString() : null,
            createdAt: c.createdAt ? c.createdAt.toISOString() : new Date().toISOString(),
          })),
        });
      } catch (err) {
        console.error('[GET /api/v1/expert/call-logs]', err);
        return res.status(500).json({ error: 'Không tải được nhật ký cuộc gọi.' });
      }
    }
  );

  // =========================================================================
  // 4. PHÂN PHỐI & ĐẾM SỰ KIỆN BANNER QUẢNG CÁO (D1 - D5)
  // =========================================================================

  router.get('/api/v1/ads/serve', optionalAuthMiddleware, async (req, res) => {
    try {
      await ensureMonetizationSeeded();
      const slot = String(req.query.slot || '').toUpperCase() as AdSlotCode;
      const screen = String(req.query.screen || 'ALL').toUpperCase();
      if (!VALID_SLOTS.has(slot)) {
        return res.json({ banner: null, frequencyCapPerDay: 3 });
      }

      const cfg = await getBillingConfigInfo();
      const adCfg = cfg.adSlotsConfig;

      if (!adCfg.enabledSlots[slot]) {
        return res.json({ banner: null, frequencyCapPerDay: adCfg.frequencyCapPerDay });
      }
      if (slot === 'LOGIN_SIDE' && adCfg.loginSideMode !== 'AD') {
        return res.json({ banner: null, frequencyCapPerDay: adCfg.frequencyCapPerDay });
      }

      const actor = (req as AuthedRequest).sessionUser;
      let userPlanCode: PlanCode = 'BASIC';
      let userAudience = 'ALL';

      if (actor) {
        // Vai trò nội bộ mặc định 0 quảng cáo
        if (isInternalRole(actor.role)) {
          return res.json({ banner: null, reason: 'INTERNAL_ROLE', frequencyCapPerDay: adCfg.frequencyCapPerDay });
        }
        const { plan } = await getOrEvaluateUserSubscription(actor);
        userPlanCode = plan.code;
        userAudience = actor.audienceLock || 'SME';

        // Gói Đặc biệt: 0 quảng cáo ở mọi màn hình, kể cả banner nội bộ
        if (plan.hasAdsRemoved || plan.code === 'SPECIAL') {
          return res.json({ banner: null, reason: 'PLAN_NO_ADS', frequencyCapPerDay: adCfg.frequencyCapPerDay });
        }

        // Gói Nâng cao: tối đa 1 vị trí cố định cấu hình bởi quản trị viên
        if (plan.code === 'ADVANCED' && slot !== adCfg.advancedAllowedSlot) {
          return res.json({ banner: null, reason: 'ADVANCED_SLOT_RESTRICTED', frequencyCapPerDay: adCfg.frequencyCapPerDay });
        }
      }

      const today = new Date().toISOString().slice(0, 10);
      const candidates = await db
        .select()
        .from(adBanners)
        .where(and(eq(adBanners.slotCode, slot), eq(adBanners.status, 'ACTIVE')));

      const eligible = candidates.filter((b) => {
        if (b.startAt && today < b.startAt) return false;
        if (b.endAt && today > b.endAt) return false;
        try {
          const plans = JSON.parse(b.targetPlansJson) as string[];
          if (plans.length > 0 && !plans.includes('ALL') && !plans.includes(userPlanCode)) return false;
          const audiences = JSON.parse(b.targetAudiencesJson) as string[];
          if (userAudience !== 'ALL' && audiences.length > 0 && !audiences.includes('ALL') && !audiences.includes(userAudience)) {
            return false;
          }
          const screens = JSON.parse(b.targetScreensJson) as string[];
          if (screen !== 'ALL' && screens.length > 0 && !screens.includes('ALL') && !screens.includes(screen)) {
            return false;
          }
        } catch {
          return false;
        }
        return true;
      });

      if (eligible.length === 0) {
        return res.json({ banner: null, frequencyCapPerDay: adCfg.frequencyCapPerDay });
      }

      // Ưu tiên quảng cáo thương mại nếu có, không thì fallback sang banner nội bộ (house ads); chọn theo trọng số
      const commercial = eligible.filter((b) => !b.isHouseAd);
      const pool = commercial.length > 0 ? commercial : eligible;
      const totalWeight = pool.reduce((sum, b) => sum + Math.max(1, b.priorityWeight), 0);
      let roll = Math.random() * totalWeight;
      let chosen = pool[0];
      for (const b of pool) {
        roll -= Math.max(1, b.priorityWeight);
        if (roll <= 0) {
          chosen = b;
          break;
        }
      }

      return res.json({
        frequencyCapPerDay: adCfg.frequencyCapPerDay,
        banner: {
          bannerCode: chosen.bannerCode,
          internalTitle: chosen.internalTitle,
          imageUrl: chosen.imageUrl,
          imageWidth: chosen.imageWidth,
          imageHeight: chosen.imageHeight,
          targetUrl: chosen.targetUrl,
          altText: chosen.altText,
          slotCode: chosen.slotCode,
          isHouseAd: chosen.isHouseAd,
        },
      });
    } catch (err) {
      console.error('[GET /api/v1/ads/serve]', err);
      return res.json({ banner: null, frequencyCapPerDay: 3 });
    }
  });

  router.post('/api/v1/ads/event', optionalAuthMiddleware, async (req, res) => {
    try {
      const bannerCode = String(req.body?.bannerCode || '').trim();
      const slotCode = String(req.body?.slotCode || '').toUpperCase() as AdSlotCode;
      const eventType = String(req.body?.eventType || '').toUpperCase();

      if (!bannerCode || !VALID_SLOTS.has(slotCode) || !['IMPRESSION', 'CLICK'].includes(eventType)) {
        return res.status(400).json({ error: 'Thông tin ghi nhận sự kiện quảng cáo không hợp lệ.' });
      }

      const metricDate = new Date().toISOString().slice(0, 10);
      const metricKey = `${bannerCode}::${slotCode}::${metricDate}`;

      await db
        .insert(adMetricsDaily)
        .values({
          metricKey,
          bannerCode,
          slotCode,
          metricDate,
          impressions: eventType === 'IMPRESSION' ? 1 : 0,
          clicks: eventType === 'CLICK' ? 1 : 0,
        })
        .onConflictDoUpdate({
          target: adMetricsDaily.metricKey,
          set:
            eventType === 'IMPRESSION'
              ? { impressions: sql`${adMetricsDaily.impressions} + 1` }
              : { clicks: sql`${adMetricsDaily.clicks} + 1` },
        });

      return res.json({ ok: true });
    } catch (err) {
      console.error('[POST /api/v1/ads/event]', err);
      return res.status(500).json({ error: 'Không ghi nhận được sự kiện quảng cáo.' });
    }
  });

  // =========================================================================
  // 5. QUẢN TRỊ GÓI DỊCH VỤ, THUÊ BAO, GIAO DỊCH, DOANH THU & QUẢNG CÁO (ADMIN)
  // =========================================================================

  router.get('/api/v1/admin/billing/overview', requireAuthMiddleware, requireRole(['ADMIN']), async (_req, res) => {
    try {
      await ensureMonetizationSeeded();
      const plans = await listServicePlans(true);
      const config = await getBillingConfigInfo();
      const history = await db
        .select()
        .from(planConfigHistory)
        .orderBy(desc(planConfigHistory.createdAt))
        .limit(30);

      const allUsers = await db.select().from(users).orderBy(users.id);
      const subs = await db.select().from(userSubscriptions);
      const subMap = new Map(subs.map((s) => [s.userId, s]));

      const subscriptions = allUsers
        .filter((u) => !isInternalRole(u.role))
        .map((u) => {
          const s = subMap.get(u.id);
          return {
            userId: u.id,
            email: u.email,
            fullName: u.fullName,
            role: u.role,
            organizationName: u.organizationName,
            planCode: (s?.planCode || 'BASIC') as PlanCode,
            billingCycle: (s?.billingCycle || 'MONTHLY') as BillingCycle,
            status: s?.status || 'ACTIVE',
            pendingPlanCode: s?.pendingPlanCode || null,
            autoRenew: s?.autoRenew ?? false,
            expiresAt: s?.expiresAt ? s.expiresAt.toISOString() : null,
          };
        });

      // Báo cáo doanh thu E2: Tách biệt tuyệt đối giao dịch THẬT (webhookVerified && !isMock && SUCCEEDED) và giao dịch MÔ PHỎNG (isMock)
      const allTxs = await db.select().from(paymentTransactions).orderBy(desc(paymentTransactions.createdAt));
      const realSucceeded = allTxs.filter((t) => t.status === 'SUCCEEDED' && t.webhookVerified && !t.isMock);
      const mockSucceeded = allTxs.filter((t) => t.status === 'SUCCEEDED' && t.isMock);

      const summarizeRevenue = (rows: typeof allTxs) => {
        const totalVnd = rows.reduce((s, t) => s + t.totalAmountVnd, 0);
        const byPlan: Record<string, number> = { ADVANCED: 0, SPECIAL: 0 };
        const byProvider: Record<string, number> = { VNPAY: 0, MOMO: 0, VIETQR: 0 };
        const byMonth: Record<string, number> = {};
        for (const t of rows) {
          byPlan[t.planCode] = (byPlan[t.planCode] || 0) + t.totalAmountVnd;
          byProvider[t.provider] = (byProvider[t.provider] || 0) + t.totalAmountVnd;
          const ym = (t.paidAt || t.createdAt || new Date()).toISOString().slice(0, 7);
          byMonth[ym] = (byMonth[ym] || 0) + t.totalAmountVnd;
        }
        return { totalVnd, count: rows.length, byPlan, byProvider, byMonth };
      };

      const nowMs = Date.now();
      const activeByPlan: Record<string, number> = { BASIC: 0, ADVANCED: 0, SPECIAL: 0 };
      let expiringIn7Days = 0;
      let expiringIn30Days = 0;
      for (const s of subscriptions) {
        activeByPlan[s.planCode] = (activeByPlan[s.planCode] || 0) + 1;
        if (s.planCode !== 'BASIC' && s.expiresAt) {
          const daysLeft = (new Date(s.expiresAt).getTime() - nowMs) / (1000 * 60 * 60 * 24);
          if (daysLeft >= 0 && daysLeft <= 7) expiringIn7Days++;
          if (daysLeft >= 0 && daysLeft <= 30) expiringIn30Days++;
        }
      }

      const paidUsersCount = (activeByPlan.ADVANCED || 0) + (activeByPlan.SPECIAL || 0);
      const upgradeRatePercent =
        subscriptions.length > 0 ? Math.round((paidUsersCount / subscriptions.length) * 1000) / 10 : 0;

      return res.json({
        plans,
        config,
        history: history.map((h) => ({
          ...h,
          createdAt: h.createdAt ? h.createdAt.toISOString() : new Date().toISOString(),
        })),
        subscriptions,
        revenueReport: {
          real: summarizeRevenue(realSucceeded),
          mockSandbox: summarizeRevenue(mockSucceeded),
          activeByPlan,
          expiringIn7Days,
          expiringIn30Days,
          totalCustomers: subscriptions.length,
          upgradeRatePercent,
        },
      });
    } catch (err) {
      console.error('[GET /api/v1/admin/billing/overview]', err);
      return res.status(500).json({ error: 'Không tải được dữ liệu quản trị gói dịch vụ.' });
    }
  });

  router.put('/api/v1/admin/billing/plans/:code', requireAuthMiddleware, requireRole(['ADMIN']), async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const code = String(req.params.code || '').toUpperCase() as PlanCode;
      if (!VALID_PLAN_CODES.has(code)) {
        return res.status(400).json({ error: 'Mã gói dịch vụ không hợp lệ.' });
      }
      const reason = String(req.body?.reason || '').trim();
      if (!reason) {
        return res.status(400).json({ error: 'Vui lòng nhập lý do thay đổi cấu hình gói dịch vụ.' });
      }

      const [before] = await db.select().from(servicePlans).where(eq(servicePlans.code, code)).limit(1);
      if (!before) return res.status(404).json({ error: 'Không tìm thấy gói dịch vụ.' });

      const monthlyPriceVnd = Math.max(0, Math.round(Number(req.body?.monthlyPriceVnd ?? before.monthlyPriceVnd)));
      const yearlyPriceVnd = Math.max(0, Math.round(Number(req.body?.yearlyPriceVnd ?? before.yearlyPriceVnd)));
      const aiMonthlyLimit = Math.round(Number(req.body?.aiMonthlyLimit ?? before.aiMonthlyLimit));
      const savedCalcLimit = Math.round(Number(req.body?.savedCalcLimit ?? before.savedCalcLimit));
      const expertCallMinutesLimit = Math.max(0, Math.round(Number(req.body?.expertCallMinutesLimit ?? before.expertCallMinutesLimit)));
      const priorityTicketLimit = Math.round(Number(req.body?.priorityTicketLimit ?? before.priorityTicketLimit));
      const featuresArray = Array.isArray(req.body?.features)
        ? req.body.features.map((s: unknown) => String(s).trim()).filter(Boolean)
        : JSON.parse(before.featuresJson);

      const [after] = await db
        .update(servicePlans)
        .set({
          name: String(req.body?.name || before.name).trim(),
          shortDescription: String(req.body?.shortDescription || before.shortDescription).trim(),
          monthlyPriceVnd,
          yearlyPriceVnd,
          featuresJson: JSON.stringify(featuresArray),
          aiMonthlyLimit,
          savedCalcLimit,
          expertCallMinutesLimit,
          priorityTicketLimit,
          hasDeepContent: Boolean(req.body?.hasDeepContent ?? before.hasDeepContent),
          hasExportPdf: Boolean(req.body?.hasExportPdf ?? before.hasExportPdf),
          hasDirectExpertCall: Boolean(req.body?.hasDirectExpertCall ?? before.hasDirectExpertCall),
          hasAdsRemoved: Boolean(req.body?.hasAdsRemoved ?? before.hasAdsRemoved),
          slaText: String(req.body?.slaText || before.slaText).trim(),
          badgeLabel: req.body?.badgeLabel !== undefined ? (String(req.body.badgeLabel).trim() || null) : before.badgeLabel,
          isActive: Boolean(req.body?.isActive ?? before.isActive),
          gracePeriodDays: Math.max(0, Math.round(Number(req.body?.gracePeriodDays ?? before.gracePeriodDays))),
          updatedAt: new Date(),
        })
        .where(eq(servicePlans.code, code))
        .returning();

      await db.insert(planConfigHistory).values({
        planCode: code,
        changedByEmail: actor.email,
        changedByName: actor.fullName,
        reason,
        beforeJson: JSON.stringify(before),
        afterJson: JSON.stringify(after),
      });

      await writeMonetizationAuditLog({
        actor,
        actionType: 'ADMIN_PLAN_UPDATED',
        summary: `Cập nhật cấu hình gói ${code} (${after.name}): giá tháng ${before.monthlyPriceVnd} -> ${after.monthlyPriceVnd}, giá năm ${before.yearlyPriceVnd} -> ${after.yearlyPriceVnd}. Lý do: ${reason}`,
        details: { planCode: code, reason, beforeMonthly: before.monthlyPriceVnd, afterMonthly: after.monthlyPriceVnd },
      });

      return res.json({ ok: true, plan: after });
    } catch (err) {
      console.error('[PUT /api/v1/admin/billing/plans/:code]', err);
      return res.status(500).json({ error: 'Không lưu được cấu hình gói dịch vụ.' });
    }
  });

  router.put('/api/v1/admin/billing/config', requireAuthMiddleware, requireRole(['ADMIN']), async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const before = await getBillingConfigInfo();

      const nextAdCfg = {
        enabledSlots: {
          ...DEFAULT_AD_SLOTS_CONFIG.enabledSlots,
          ...(req.body?.adSlotsConfig?.enabledSlots || before.adSlotsConfig.enabledSlots),
        },
        advancedAllowedSlot: VALID_SLOTS.has(req.body?.adSlotsConfig?.advancedAllowedSlot)
          ? req.body.adSlotsConfig.advancedAllowedSlot
          : before.adSlotsConfig.advancedAllowedSlot,
        loginSideMode:
          req.body?.adSlotsConfig?.loginSideMode === 'AD' || req.body?.adSlotsConfig?.loginSideMode === 'BRAND'
            ? req.body.adSlotsConfig.loginSideMode
            : before.adSlotsConfig.loginSideMode,
        frequencyCapPerDay: Math.max(
          1,
          Math.min(20, Math.round(Number(req.body?.adSlotsConfig?.frequencyCapPerDay ?? before.adSlotsConfig.frequencyCapPerDay)))
        ),
      };

      await db
        .update(billingConfig)
        .set({
          vnpayEnabled: Boolean(req.body?.vnpayEnabled ?? before.vnpayEnabled),
          momoEnabled: Boolean(req.body?.momoEnabled ?? before.momoEnabled),
          vietqrEnabled: Boolean(req.body?.vietqrEnabled ?? before.vietqrEnabled),
          vatEnabled: Boolean(req.body?.vatEnabled ?? before.vatEnabled),
          vatRatePercent: Math.max(0, Math.min(20, Math.round(Number(req.body?.vatRatePercent ?? before.vatRatePercent)))),
          gracePeriodDays: Math.max(0, Math.min(30, Math.round(Number(req.body?.gracePeriodDays ?? before.gracePeriodDays)))),
          callNowEnabled: Boolean(req.body?.callNowEnabled ?? before.callNowEnabled),
          callScheduleEnabled: Boolean(req.body?.callScheduleEnabled ?? before.callScheduleEnabled),
          adSlotsConfigJson: JSON.stringify(nextAdCfg),
          updatedAt: new Date(),
        })
        .where(eq(billingConfig.configKey, 'DEFAULT'));

      const after = await getBillingConfigInfo();
      await writeMonetizationAuditLog({
        actor,
        actionType: 'ADMIN_BILLING_CONFIG_UPDATED',
        summary: 'Quản trị viên cập nhật cấu hình cổng thanh toán, VAT, cuộc gọi chuyên gia hoặc vị trí quảng cáo.',
        details: { before, after },
      });

      return res.json({ ok: true, config: after });
    } catch (err) {
      console.error('[PUT /api/v1/admin/billing/config]', err);
      return res.status(500).json({ error: 'Không lưu được cấu hình hệ thống thu phí.' });
    }
  });

  router.post(
    '/api/v1/admin/billing/subscriptions/:userId/adjust',
    requireAuthMiddleware,
    requireRole(['ADMIN']),
    async (req, res) => {
      try {
        const actor = (req as AuthedRequest).sessionUser!;
        const targetUserId = Number(req.params.userId);
        const planCode = String(req.body?.planCode || 'BASIC').toUpperCase() as PlanCode;
        const billingCycle = String(req.body?.billingCycle || 'MONTHLY').toUpperCase() as BillingCycle;
        const extendDays = Math.max(0, Math.min(730, Math.round(Number(req.body?.extendDays ?? 30))));
        const reason = String(req.body?.reason || '').trim();

        if (!VALID_PLAN_CODES.has(planCode) || !VALID_CYCLES.has(billingCycle) || !reason) {
          return res.status(400).json({ error: 'Vui lòng chọn gói hợp lệ và nhập đầy đủ lý do điều chỉnh thuê bao.' });
        }

        const [targetUser] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
        if (!targetUser) return res.status(404).json({ error: 'Không tìm thấy tài khoản người dùng.' });

        const [before] = await db
          .select()
          .from(userSubscriptions)
          .where(eq(userSubscriptions.userId, targetUser.id))
          .limit(1);

        const now = new Date();
        const cfg = await getBillingConfigInfo();
        const expiresAt =
          planCode === 'BASIC' ? null : new Date(now.getTime() + Math.max(1, extendDays) * 24 * 60 * 60 * 1000);
        const graceEndsAt =
          expiresAt ? new Date(expiresAt.getTime() + cfg.gracePeriodDays * 24 * 60 * 60 * 1000) : null;

        if (before) {
          await db
            .update(userSubscriptions)
            .set({
              planCode,
              billingCycle,
              status: 'ACTIVE',
              pendingPlanCode: null,
              pendingBillingCycle: null,
              expiresAt,
              graceEndsAt,
              cancelledAt: null,
              updatedAt: now,
            })
            .where(eq(userSubscriptions.id, before.id));
        } else {
          await db.insert(userSubscriptions).values({
            userId: targetUser.id,
            userEmail: targetUser.email,
            userUid: targetUser.uid,
            planCode,
            billingCycle,
            status: 'ACTIVE',
            autoRenew: false,
            startedAt: now,
            expiresAt,
            graceEndsAt,
          });
        }

        await writeMonetizationAuditLog({
          actor,
          actionType: 'ADMIN_SUBSCRIPTION_ADJUSTED',
          summary: `Điều chỉnh thủ công thuê bao tài khoản ${targetUser.email}: ${before?.planCode || 'BASIC'} -> ${planCode} (${extendDays} ngày). Lý do: ${reason}`,
          details: { targetUserId: targetUser.id, beforePlan: before?.planCode || 'BASIC', afterPlan: planCode, extendDays, reason },
        });

        return res.json({ ok: true });
      } catch (err) {
        console.error('[POST /api/v1/admin/billing/subscriptions/:userId/adjust]', err);
        return res.status(500).json({ error: 'Không điều chỉnh được thuê bao.' });
      }
    }
  );

  router.get('/api/v1/admin/billing/transactions', requireAuthMiddleware, requireRole(['ADMIN']), async (req, res) => {
    try {
      const q = String(req.query.q || '').trim().toLowerCase();
      const status = String(req.query.status || 'ALL').toUpperCase();
      const provider = String(req.query.provider || 'ALL').toUpperCase();
      const mode = String(req.query.mode || 'ALL').toUpperCase();
      const fromDate = String(req.query.fromDate || '').trim();
      const toDate = String(req.query.toDate || '').trim();

      const conditions = [];
      if (fromDate) conditions.push(gte(paymentTransactions.createdAt, new Date(`${fromDate}T00:00:00.000Z`)));
      if (toDate) conditions.push(lte(paymentTransactions.createdAt, new Date(`${toDate}T23:59:59.999Z`)));

      const rows =
        conditions.length > 0
          ? await db
              .select()
              .from(paymentTransactions)
              .where(and(...conditions))
              .orderBy(desc(paymentTransactions.createdAt))
              .limit(300)
          : await db.select().from(paymentTransactions).orderBy(desc(paymentTransactions.createdAt)).limit(300);

      const filtered = rows.filter((t) => {
        if (status !== 'ALL' && t.status !== status) return false;
        if (provider !== 'ALL' && t.provider !== provider) return false;
        if (mode === 'REAL' && t.isMock) return false;
        if (mode === 'MOCK' && !t.isMock) return false;
        if (q && !t.transactionCode.toLowerCase().includes(q) && !t.userEmail.toLowerCase().includes(q)) return false;
        return true;
      });

      return res.json({
        transactions: filtered.map((t) => ({
          ...t,
          expiresAt: t.expiresAt.toISOString(),
          paidAt: t.paidAt ? t.paidAt.toISOString() : null,
          createdAt: t.createdAt ? t.createdAt.toISOString() : new Date().toISOString(),
        })),
      });
    } catch (err) {
      console.error('[GET /api/v1/admin/billing/transactions]', err);
      return res.status(500).json({ error: 'Không tải được danh sách giao dịch.' });
    }
  });

  router.get('/api/v1/admin/billing/transactions/export.csv', requireAuthMiddleware, requireRole(['ADMIN']), async (_req, res) => {
    try {
      const rows = await db
        .select()
        .from(paymentTransactions)
        .orderBy(desc(paymentTransactions.createdAt))
        .limit(1000);

      const header = [
        'Mã giao dịch',
        'Email người dùng',
        'Gói dịch vụ',
        'Chu kỳ',
        'Cổng thanh toán',
        'Chế độ',
        'Giá gốc (VNĐ)',
        'Khấu trừ theo ngày (VNĐ)',
        'VAT (VNĐ)',
        'Tổng thanh toán (VNĐ)',
        'Trạng thái',
        'Webhook xác thực',
        'Ngày tạo',
        'Ngày thanh toán',
      ].map(escapeCsvCell).join(',');

      const lines = rows.map((t) =>
        [
          t.transactionCode,
          t.userEmail,
          t.planCode,
          t.billingCycle,
          t.provider,
          t.isMock ? 'Mô phỏng (Sandbox)' : 'Cổng thật',
          t.baseAmountVnd,
          t.prorationCreditVnd,
          t.vatAmountVnd,
          t.totalAmountVnd,
          t.status,
          t.webhookVerified ? 'Đã xác thực' : 'Chưa xác thực',
          t.createdAt ? t.createdAt.toISOString() : '',
          t.paidAt ? t.paidAt.toISOString() : '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="giao-dich-hien-vinh.csv"');
      return res.send(`\uFEFF${header}\n${lines.join('\n')}`);
    } catch (err) {
      console.error('[GET /api/v1/admin/billing/transactions/export.csv]', err);
      return res.status(500).json({ error: 'Không xuất được tệp CSV giao dịch.' });
    }
  });

  router.post(
    '/api/v1/admin/billing/transactions/:txCode/reconcile',
    requireAuthMiddleware,
    requireRole(['ADMIN']),
    async (req, res) => {
      try {
        const actor = (req as AuthedRequest).sessionUser!;
        const txCode = String(req.params.txCode || '').trim();
        const [tx] = await db
          .select()
          .from(paymentTransactions)
          .where(eq(paymentTransactions.transactionCode, txCode))
          .limit(1);
        if (!tx) return res.status(404).json({ error: 'Không tìm thấy mã giao dịch.' });

        let reconciledStatus = tx.status;
        if (tx.status === 'PENDING' && new Date() > new Date(tx.expiresAt)) {
          reconciledStatus = 'EXPIRED';
          await db
            .update(paymentTransactions)
            .set({ status: 'EXPIRED' })
            .where(eq(paymentTransactions.id, tx.id));
        }

        await writeMonetizationAuditLog({
          actor,
          actionType: 'ADMIN_TX_RECONCILED',
          summary: `Đối soát giao dịch ${tx.transactionCode}: trạng thái hiện tại ${reconciledStatus} (webhookVerified=${tx.webhookVerified}, isMock=${tx.isMock}).`,
          details: { txCode: tx.transactionCode, status: reconciledStatus, isMock: tx.isMock },
        });

        return res.json({
          ok: true,
          transactionCode: tx.transactionCode,
          status: reconciledStatus,
          webhookVerified: tx.webhookVerified,
          isMock: tx.isMock,
        });
      } catch (err) {
        console.error('[POST /api/v1/admin/billing/transactions/:txCode/reconcile]', err);
        return res.status(500).json({ error: 'Không đối soát được giao dịch.' });
      }
    }
  );

  // =========================================================================
  // 6. QUẢN TRỊ BANNER QUẢNG CÁO & THỐNG KÊ CTR (ADMIN)
  // =========================================================================

  router.get('/api/v1/admin/ads/banners', requireAuthMiddleware, requireRole(['ADMIN']), async (_req, res) => {
    try {
      await ensureMonetizationSeeded();
      const banners = await db.select().from(adBanners).orderBy(desc(adBanners.createdAt));
      const metrics = await db.select().from(adMetricsDaily);

      const statsByBanner = new Map<string, { impressions: number; clicks: number }>();
      for (const m of metrics) {
        const cur = statsByBanner.get(m.bannerCode) || { impressions: 0, clicks: 0 };
        cur.impressions += m.impressions;
        cur.clicks += m.clicks;
        statsByBanner.set(m.bannerCode, cur);
      }

      return res.json({
        banners: banners.map((b) => {
          const st = statsByBanner.get(b.bannerCode) || { impressions: 0, clicks: 0 };
          const ctrPercent = st.impressions > 0 ? Math.round((st.clicks / st.impressions) * 10000) / 100 : 0;
          return {
            id: b.id,
            bannerCode: b.bannerCode,
            internalTitle: b.internalTitle,
            imageUrl: b.imageUrl,
            imageWidth: b.imageWidth,
            imageHeight: b.imageHeight,
            imageSizeBytes: b.imageSizeBytes,
            targetUrl: b.targetUrl,
            altText: b.altText,
            slotCode: b.slotCode,
            targetPlans: JSON.parse(b.targetPlansJson || '[]'),
            targetAudiences: JSON.parse(b.targetAudiencesJson || '[]'),
            targetScreens: JSON.parse(b.targetScreensJson || '[]'),
            startAt: b.startAt,
            endAt: b.endAt,
            priorityWeight: b.priorityWeight,
            status: b.status,
            isHouseAd: b.isHouseAd,
            createdByEmail: b.createdByEmail,
            approvedByEmail: b.approvedByEmail,
            createdAt: b.createdAt ? b.createdAt.toISOString() : new Date().toISOString(),
            impressions: st.impressions,
            clicks: st.clicks,
            ctrPercent,
          };
        }),
      });
    } catch (err) {
      console.error('[GET /api/v1/admin/ads/banners]', err);
      return res.status(500).json({ error: 'Không tải được danh sách banner quảng cáo.' });
    }
  });

  router.post('/api/v1/admin/ads/banners', requireAuthMiddleware, requireRole(['ADMIN']), async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const internalTitle = String(req.body?.internalTitle || '').trim();
      const altText = String(req.body?.altText || '').trim();
      const slotCode = String(req.body?.slotCode || '').toUpperCase() as AdSlotCode;
      const startAt = String(req.body?.startAt || '').trim();
      const endAt = String(req.body?.endAt || '').trim();

      if (!internalTitle || !altText || !VALID_SLOTS.has(slotCode) || !startAt || !endAt) {
        return res.status(400).json({ error: 'Vui lòng điền đủ tiêu đề nội bộ, mô tả ảnh thay thế, vị trí và ngày hiển thị.' });
      }

      const urlCheck = validateBannerTargetUrl(String(req.body?.targetUrl || ''));
      if (!urlCheck.ok) return res.status(400).json({ error: urlCheck.error });

      const imgCheck = validateBannerImageUrl(String(req.body?.imageUrl || ''), Number(req.body?.imageSizeBytes || 0));
      if (!imgCheck.ok) return res.status(400).json({ error: imgCheck.error });

      const targetPlans = Array.isArray(req.body?.targetPlans) ? req.body.targetPlans : ['BASIC'];
      const targetAudiences = Array.isArray(req.body?.targetAudiences) ? req.body.targetAudiences : ['SME', 'HKD', 'INDIVIDUAL'];
      const targetScreens = Array.isArray(req.body?.targetScreens) ? req.body.targetScreens : ['ALL'];
      const requestedStatus = String(req.body?.status || 'PENDING_APPROVAL').toUpperCase();
      const safeStatus = VALID_AD_STATUSES.has(requestedStatus) ? requestedStatus : 'PENDING_APPROVAL';

      const bannerCode = `AD-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
      const [created] = await db
        .insert(adBanners)
        .values({
          bannerCode,
          internalTitle,
          imageUrl: String(req.body.imageUrl).trim(),
          imageWidth: Math.max(120, Math.min(2000, Math.round(Number(req.body?.imageWidth || 728)))),
          imageHeight: Math.max(40, Math.min(1200, Math.round(Number(req.body?.imageHeight || 90)))),
          imageSizeBytes: imgCheck.estimatedBytes,
          targetUrl: urlCheck.normalized!,
          altText,
          slotCode,
          targetPlansJson: JSON.stringify(targetPlans),
          targetAudiencesJson: JSON.stringify(targetAudiences),
          targetScreensJson: JSON.stringify(targetScreens),
          startAt,
          endAt,
          priorityWeight: Math.max(1, Math.min(100, Math.round(Number(req.body?.priorityWeight || 10)))),
          status: safeStatus,
          isHouseAd: Boolean(req.body?.isHouseAd),
          createdByEmail: actor.email,
          approvedByEmail: safeStatus === 'ACTIVE' ? actor.email : null,
        })
        .returning();

      await writeMonetizationAuditLog({
        actor,
        actionType: 'ADMIN_AD_CREATED',
        summary: `Tạo banner quảng cáo ${bannerCode} (${internalTitle}) tại vị trí ${slotCode}, trạng thái ${safeStatus}.`,
        details: { bannerCode, slotCode, status: safeStatus },
      });

      return res.status(201).json({ ok: true, banner: created });
    } catch (err) {
      console.error('[POST /api/v1/admin/ads/banners]', err);
      return res.status(500).json({ error: 'Không tạo được banner quảng cáo.' });
    }
  });

  router.put('/api/v1/admin/ads/banners/:bannerCode', requireAuthMiddleware, requireRole(['ADMIN']), async (req, res) => {
    try {
      const actor = (req as AuthedRequest).sessionUser!;
      const bannerCode = String(req.params.bannerCode || '').trim();
      const [before] = await db.select().from(adBanners).where(eq(adBanners.bannerCode, bannerCode)).limit(1);
      if (!before) return res.status(404).json({ error: 'Không tìm thấy banner cần sửa.' });

      const slotCode = String(req.body?.slotCode || before.slotCode).toUpperCase() as AdSlotCode;
      if (!VALID_SLOTS.has(slotCode)) return res.status(400).json({ error: 'Vị trí hiển thị không hợp lệ.' });

      const urlCheck = validateBannerTargetUrl(String(req.body?.targetUrl ?? before.targetUrl));
      if (!urlCheck.ok) return res.status(400).json({ error: urlCheck.error });

      const imgCheck = validateBannerImageUrl(
        String(req.body?.imageUrl ?? before.imageUrl),
        Number(req.body?.imageSizeBytes ?? before.imageSizeBytes)
      );
      if (!imgCheck.ok) return res.status(400).json({ error: imgCheck.error });

      const [updated] = await db
        .update(adBanners)
        .set({
          internalTitle: String(req.body?.internalTitle ?? before.internalTitle).trim(),
          imageUrl: String(req.body?.imageUrl ?? before.imageUrl).trim(),
          imageWidth: Math.max(120, Math.min(2000, Math.round(Number(req.body?.imageWidth ?? before.imageWidth)))),
          imageHeight: Math.max(40, Math.min(1200, Math.round(Number(req.body?.imageHeight ?? before.imageHeight)))),
          imageSizeBytes: imgCheck.estimatedBytes,
          targetUrl: urlCheck.normalized!,
          altText: String(req.body?.altText ?? before.altText).trim(),
          slotCode,
          targetPlansJson: req.body?.targetPlans ? JSON.stringify(req.body.targetPlans) : before.targetPlansJson,
          targetAudiencesJson: req.body?.targetAudiences ? JSON.stringify(req.body.targetAudiences) : before.targetAudiencesJson,
          targetScreensJson: req.body?.targetScreens ? JSON.stringify(req.body.targetScreens) : before.targetScreensJson,
          startAt: String(req.body?.startAt ?? before.startAt),
          endAt: String(req.body?.endAt ?? before.endAt),
          priorityWeight: Math.max(1, Math.min(100, Math.round(Number(req.body?.priorityWeight ?? before.priorityWeight)))),
          isHouseAd: Boolean(req.body?.isHouseAd ?? before.isHouseAd),
          updatedAt: new Date(),
        })
        .where(eq(adBanners.id, before.id))
        .returning();

      await writeMonetizationAuditLog({
        actor,
        actionType: 'ADMIN_AD_UPDATED',
        summary: `Cập nhật banner quảng cáo ${bannerCode} (${updated.internalTitle}).`,
        details: { bannerCode, slotCode },
      });

      return res.json({ ok: true, banner: updated });
    } catch (err) {
      console.error('[PUT /api/v1/admin/ads/banners/:bannerCode]', err);
      return res.status(500).json({ error: 'Không cập nhật được banner quảng cáo.' });
    }
  });

  router.post(
    '/api/v1/admin/ads/banners/:bannerCode/status',
    requireAuthMiddleware,
    requireRole(['ADMIN']),
    async (req, res) => {
      try {
        const actor = (req as AuthedRequest).sessionUser!;
        const bannerCode = String(req.params.bannerCode || '').trim();
        const status = String(req.body?.status || '').toUpperCase();
        if (!VALID_AD_STATUSES.has(status)) {
          return res.status(400).json({ error: 'Trạng thái banner không hợp lệ.' });
        }

        const [before] = await db.select().from(adBanners).where(eq(adBanners.bannerCode, bannerCode)).limit(1);
        if (!before) return res.status(404).json({ error: 'Không tìm thấy banner.' });

        const [updated] = await db
          .update(adBanners)
          .set({
            status,
            approvedByEmail: status === 'ACTIVE' ? actor.email : before.approvedByEmail,
            updatedAt: new Date(),
          })
          .where(eq(adBanners.id, before.id))
          .returning();

        await writeMonetizationAuditLog({
          actor,
          actionType: 'ADMIN_AD_STATUS_CHANGED',
          summary: `Đổi trạng thái banner ${bannerCode} từ ${before.status} sang ${status}.`,
          details: { bannerCode, before: before.status, after: status },
        });

        return res.json({ ok: true, banner: updated });
      } catch (err) {
        console.error('[POST /api/v1/admin/ads/banners/:bannerCode/status]', err);
        return res.status(500).json({ error: 'Không đổi được trạng thái banner.' });
      }
    }
  );

  router.delete(
    '/api/v1/admin/ads/banners/:bannerCode',
    requireAuthMiddleware,
    requireRole(['ADMIN']),
    async (req, res) => {
      try {
        const actor = (req as AuthedRequest).sessionUser!;
        const bannerCode = String(req.params.bannerCode || '').trim();
        const [before] = await db.select().from(adBanners).where(eq(adBanners.bannerCode, bannerCode)).limit(1);
        if (!before) return res.status(404).json({ error: 'Không tìm thấy banner.' });

        await db.delete(adBanners).where(eq(adBanners.id, before.id));
        await writeMonetizationAuditLog({
          actor,
          actionType: 'ADMIN_AD_DELETED',
          summary: `Xóa banner quảng cáo ${bannerCode} (${before.internalTitle}).`,
          details: { bannerCode },
        });

        return res.json({ ok: true });
      } catch (err) {
        console.error('[DELETE /api/v1/admin/ads/banners/:bannerCode]', err);
        return res.status(500).json({ error: 'Không xóa được banner.' });
      }
    }
  );

  return router;
}
