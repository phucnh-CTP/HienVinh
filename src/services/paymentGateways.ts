// src/services/paymentGateways.ts
// Giao diện cổng thanh toán trừu tượng (VNPay, MoMo, VietQR)
// Đọc bí mật hoàn toàn từ process.env phía máy chủ; không bao giờ lưu số thẻ hay mã CVV.
// Khi chưa có thông tin kết nối cổng thật trong biến môi trường, hệ thống chạy ở chế độ mô phỏng/sandbox
// và đánh dấu rõ ràng isMock = true để không bao giờ trộn vào doanh thu thật.

import crypto from 'crypto';
import type { BillingCycle, PaymentProviderCode, PlanCode } from '../types.ts';
import { maskVietnamesePii } from './piiMasker.ts';

export interface CreateCheckoutInput {
  transactionCode: string;
  amountVnd: number;
  planCode: PlanCode;
  billingCycle: BillingCycle;
  userEmail: string;
  orderInfo: string;
  returnUrl: string;
  ipAddress: string;
}

export interface CreateCheckoutOutput {
  provider: PaymentProviderCode;
  isMock: boolean;
  paymentUrl: string | null;
  qrPayload: string | null;
  bankTransferInfo: {
    bankName: string;
    bankBin: string;
    accountNo: string;
    accountName: string;
    transferContent: string;
    amountVnd: number;
  } | null;
  expiresInSeconds: number;
}

export interface WebhookVerificationResult {
  valid: boolean;
  transactionCode: string;
  webhookEventId: string;
  paidAmountVnd: number;
  outcome: 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  reason?: string;
  sanitizedSummary: Record<string, unknown>;
}

export interface PaymentProviderAdapter {
  readonly code: PaymentProviderCode;
  isConfigured(): boolean;
  createCheckout(input: CreateCheckoutInput): CreateCheckoutOutput;
  signSandboxWebhook(payload: Record<string, unknown>): string;
  verifyWebhook(
    payload: Record<string, unknown>,
    signatureHeader: string | undefined
  ): WebhookVerificationResult;
}

// Khóa HMAC nội bộ chỉ dùng trong phiên chạy máy chủ khi ở chế độ mô phỏng/sandbox (không hard-code bí mật thật, không lộ ra trình duyệt)
const EPHEMERAL_SANDBOX_HMAC_KEY = crypto.randomBytes(32).toString('hex');

function computeHmacSha256(secret: string, data: string): string {
  return crypto.createHmac('sha256', secret).update(data, 'utf8').digest('hex');
}

function safeHexCompare(expectedHex: string, providedHex: string): boolean {
  if (!expectedHex || !providedHex || expectedHex.length !== providedHex.length) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(providedHex, 'hex'));
  } catch {
    return false;
  }
}

function canonicalWebhookString(payload: Record<string, unknown>): string {
  const keys = Object.keys(payload)
    .filter((k) => k !== 'signature' && k !== 'vnp_SecureHash' && payload[k] !== undefined && payload[k] !== null)
    .sort();
  return keys.map((k) => `${k}=${String(payload[k])}`).join('&');
}

function sanitizeGatewayPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  const allowedKeys = [
    'transactionCode',
    'vnp_TxnRef',
    'orderId',
    'webhookEventId',
    'outcome',
    'resultCode',
    'vnp_ResponseCode',
    'amountVnd',
    'vnp_Amount',
    'amount',
    'provider',
    'isMock',
  ];
  for (const key of allowedKeys) {
    if (payload[key] !== undefined) {
      const val = String(payload[key]);
      safe[key] = maskVietnamesePii(val).maskedText;
    }
  }
  return safe;
}

class VNPayAdapter implements PaymentProviderAdapter {
  readonly code: PaymentProviderCode = 'VNPAY';

  isConfigured(): boolean {
    return Boolean(process.env.VNPAY_TMN_CODE?.trim() && process.env.VNPAY_HASH_SECRET?.trim());
  }

  private getSigningKey(): string {
    return process.env.VNPAY_HASH_SECRET?.trim() || EPHEMERAL_SANDBOX_HMAC_KEY;
  }

  createCheckout(input: CreateCheckoutInput): CreateCheckoutOutput {
    const configured = this.isConfigured();
    if (!configured) {
      return {
        provider: 'VNPAY',
        isMock: true,
        paymentUrl: null,
        qrPayload: null,
        bankTransferInfo: null,
        expiresInSeconds: 15 * 60,
      };
    }

    const baseUrl = process.env.VNPAY_PAY_URL?.trim() || 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';
    const params: Record<string, string> = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: process.env.VNPAY_TMN_CODE!.trim(),
      vnp_Amount: String(Math.round(input.amountVnd) * 100),
      vnp_CurrCode: 'VND',
      vnp_TxnRef: input.transactionCode,
      vnp_OrderInfo: input.orderInfo,
      vnp_OrderType: 'other',
      vnp_Locale: 'vn',
      vnp_ReturnUrl: process.env.VNPAY_RETURN_URL?.trim() || input.returnUrl,
      vnp_IpAddr: input.ipAddress || '127.0.0.1',
    };
    const sortedQuery = Object.keys(params)
      .sort()
      .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
      .join('&');
    const secureHash = crypto
      .createHmac('sha512', this.getSigningKey())
      .update(sortedQuery, 'utf8')
      .digest('hex');

    return {
      provider: 'VNPAY',
      isMock: false,
      paymentUrl: `${baseUrl}?${sortedQuery}&vnp_SecureHash=${secureHash}`,
      qrPayload: null,
      bankTransferInfo: null,
      expiresInSeconds: 15 * 60,
    };
  }

  signSandboxWebhook(payload: Record<string, unknown>): string {
    return computeHmacSha256(this.getSigningKey(), canonicalWebhookString(payload));
  }

  verifyWebhook(
    payload: Record<string, unknown>,
    signatureHeader: string | undefined
  ): WebhookVerificationResult {
    const providedSig = String(signatureHeader || payload.signature || payload.vnp_SecureHash || '').trim();
    const txCode = String(payload.transactionCode || payload.vnp_TxnRef || '').trim();
    const eventId = String(payload.webhookEventId || `VNPAY-${txCode}-${Date.now()}`);

    if (!txCode || !providedSig) {
      return {
        valid: false,
        transactionCode: txCode,
        webhookEventId: eventId,
        paidAmountVnd: 0,
        outcome: 'FAILED',
        reason: 'Thiếu mã giao dịch hoặc chữ ký xác thực webhook VNPay.',
        sanitizedSummary: sanitizeGatewayPayload(payload),
      };
    }

    const canonical = canonicalWebhookString(payload);
    const expectedSha256 = computeHmacSha256(this.getSigningKey(), canonical);
    const expectedSha512 = crypto.createHmac('sha512', this.getSigningKey()).update(canonical, 'utf8').digest('hex');
    const valid = safeHexCompare(expectedSha256, providedSig) || safeHexCompare(expectedSha512, providedSig);

    const rawAmount = payload.vnp_Amount !== undefined ? Math.round(Number(payload.vnp_Amount) / 100) : Number(payload.amountVnd || 0);
    const responseCode = String(payload.vnp_ResponseCode ?? (payload.outcome === 'SUCCEEDED' ? '00' : '99'));
    const outcome: 'SUCCEEDED' | 'FAILED' | 'CANCELLED' =
      payload.outcome === 'CANCELLED'
        ? 'CANCELLED'
        : responseCode === '00' || payload.outcome === 'SUCCEEDED'
          ? 'SUCCEEDED'
          : 'FAILED';

    return {
      valid,
      transactionCode: txCode,
      webhookEventId: eventId,
      paidAmountVnd: Number.isFinite(rawAmount) ? rawAmount : 0,
      outcome,
      reason: valid ? undefined : 'Chữ ký xác thực VNPay không hợp lệ.',
      sanitizedSummary: sanitizeGatewayPayload(payload),
    };
  }
}

class MoMoAdapter implements PaymentProviderAdapter {
  readonly code: PaymentProviderCode = 'MOMO';

  isConfigured(): boolean {
    return Boolean(
      process.env.MOMO_PARTNER_CODE?.trim() &&
        process.env.MOMO_ACCESS_KEY?.trim() &&
        process.env.MOMO_SECRET_KEY?.trim()
    );
  }

  private getSigningKey(): string {
    return process.env.MOMO_SECRET_KEY?.trim() || EPHEMERAL_SANDBOX_HMAC_KEY;
  }

  createCheckout(input: CreateCheckoutInput): CreateCheckoutOutput {
    const configured = this.isConfigured();
    if (!configured) {
      return {
        provider: 'MOMO',
        isMock: true,
        paymentUrl: null,
        qrPayload: `MOMO_SANDBOX|${input.transactionCode}|${input.amountVnd}`,
        bankTransferInfo: null,
        expiresInSeconds: 15 * 60,
      };
    }
    const endpoint = process.env.MOMO_ENDPOINT?.trim() || 'https://test-payment.momo.vn/v2/gateway/api/create';
    return {
      provider: 'MOMO',
      isMock: false,
      paymentUrl: `${endpoint}?orderId=${encodeURIComponent(input.transactionCode)}&amount=${Math.round(input.amountVnd)}`,
      qrPayload: `MOMO|${input.transactionCode}|${Math.round(input.amountVnd)}`,
      bankTransferInfo: null,
      expiresInSeconds: 15 * 60,
    };
  }

  signSandboxWebhook(payload: Record<string, unknown>): string {
    return computeHmacSha256(this.getSigningKey(), canonicalWebhookString(payload));
  }

  verifyWebhook(
    payload: Record<string, unknown>,
    signatureHeader: string | undefined
  ): WebhookVerificationResult {
    const providedSig = String(signatureHeader || payload.signature || '').trim();
    const txCode = String(payload.transactionCode || payload.orderId || '').trim();
    const eventId = String(payload.webhookEventId || `MOMO-${txCode}-${Date.now()}`);
    if (!txCode || !providedSig) {
      return {
        valid: false,
        transactionCode: txCode,
        webhookEventId: eventId,
        paidAmountVnd: 0,
        outcome: 'FAILED',
        reason: 'Thiếu mã giao dịch hoặc chữ ký xác thực webhook MoMo.',
        sanitizedSummary: sanitizeGatewayPayload(payload),
      };
    }
    const expected = computeHmacSha256(this.getSigningKey(), canonicalWebhookString(payload));
    const valid = safeHexCompare(expected, providedSig);
    const paidAmountVnd = Number(payload.amountVnd ?? payload.amount ?? 0);
    const resultCode = Number(payload.resultCode ?? (payload.outcome === 'SUCCEEDED' ? 0 : 1006));
    const outcome: 'SUCCEEDED' | 'FAILED' | 'CANCELLED' =
      payload.outcome === 'CANCELLED'
        ? 'CANCELLED'
        : resultCode === 0 || payload.outcome === 'SUCCEEDED'
          ? 'SUCCEEDED'
          : 'FAILED';

    return {
      valid,
      transactionCode: txCode,
      webhookEventId: eventId,
      paidAmountVnd: Number.isFinite(paidAmountVnd) ? paidAmountVnd : 0,
      outcome,
      reason: valid ? undefined : 'Chữ ký xác thực MoMo không hợp lệ.',
      sanitizedSummary: sanitizeGatewayPayload(payload),
    };
  }
}

class VietQRAdapter implements PaymentProviderAdapter {
  readonly code: PaymentProviderCode = 'VIETQR';

  isConfigured(): boolean {
    return Boolean(
      process.env.VIETQR_BANK_BIN?.trim() &&
        process.env.VIETQR_ACCOUNT_NO?.trim() &&
        process.env.VIETQR_WEBHOOK_SECRET?.trim()
    );
  }

  private getSigningKey(): string {
    return process.env.VIETQR_WEBHOOK_SECRET?.trim() || EPHEMERAL_SANDBOX_HMAC_KEY;
  }

  createCheckout(input: CreateCheckoutInput): CreateCheckoutOutput {
    const configured = this.isConfigured();
    const bankBin = process.env.VIETQR_BANK_BIN?.trim() || '970436';
    const accountNo = process.env.VIETQR_ACCOUNT_NO?.trim() || '0000000000 (Tài khoản mẫu sandbox)';
    const accountName = process.env.VIETQR_ACCOUNT_NAME?.trim() || 'CONG TY HIEN VINH (MO PHONG)';
    const transferContent = `HVTAX ${input.transactionCode}`;

    return {
      provider: 'VIETQR',
      isMock: !configured,
      paymentUrl: null,
      qrPayload: `VIETQR|${bankBin}|${accountNo}|${Math.round(input.amountVnd)}|${transferContent}`,
      bankTransferInfo: {
        bankName: configured ? `Ngân hàng (BIN ${bankBin})` : 'Ngân hàng mẫu (chưa kết nối thật)',
        bankBin,
        accountNo,
        accountName,
        transferContent,
        amountVnd: Math.round(input.amountVnd),
      },
      expiresInSeconds: 15 * 60,
    };
  }

  signSandboxWebhook(payload: Record<string, unknown>): string {
    return computeHmacSha256(this.getSigningKey(), canonicalWebhookString(payload));
  }

  verifyWebhook(
    payload: Record<string, unknown>,
    signatureHeader: string | undefined
  ): WebhookVerificationResult {
    const providedSig = String(signatureHeader || payload.signature || '').trim();
    const txCode = String(payload.transactionCode || '').trim();
    const eventId = String(payload.webhookEventId || `VIETQR-${txCode}-${Date.now()}`);
    if (!txCode || !providedSig) {
      return {
        valid: false,
        transactionCode: txCode,
        webhookEventId: eventId,
        paidAmountVnd: 0,
        outcome: 'FAILED',
        reason: 'Thiếu mã giao dịch hoặc chữ ký xác thực đối soát VietQR.',
        sanitizedSummary: sanitizeGatewayPayload(payload),
      };
    }
    const expected = computeHmacSha256(this.getSigningKey(), canonicalWebhookString(payload));
    const valid = safeHexCompare(expected, providedSig);
    const paidAmountVnd = Number(payload.amountVnd ?? 0);
    const outcome: 'SUCCEEDED' | 'FAILED' | 'CANCELLED' =
      payload.outcome === 'CANCELLED'
        ? 'CANCELLED'
        : payload.outcome === 'SUCCEEDED'
          ? 'SUCCEEDED'
          : 'FAILED';

    return {
      valid,
      transactionCode: txCode,
      webhookEventId: eventId,
      paidAmountVnd: Number.isFinite(paidAmountVnd) ? paidAmountVnd : 0,
      outcome,
      reason: valid ? undefined : 'Chữ ký xác thực webhook VietQR không hợp lệ.',
      sanitizedSummary: sanitizeGatewayPayload(payload),
    };
  }
}

const ADAPTERS: Record<PaymentProviderCode, PaymentProviderAdapter> = {
  VNPAY: new VNPayAdapter(),
  MOMO: new MoMoAdapter(),
  VIETQR: new VietQRAdapter(),
};

export function getPaymentProvider(provider: PaymentProviderCode): PaymentProviderAdapter {
  return ADAPTERS[provider];
}

export function getGatewayModesStatus(): Record<PaymentProviderCode, { configured: boolean; isMock: boolean }> {
  return {
    VNPAY: { configured: ADAPTERS.VNPAY.isConfigured(), isMock: !ADAPTERS.VNPAY.isConfigured() },
    MOMO: { configured: ADAPTERS.MOMO.isConfigured(), isMock: !ADAPTERS.MOMO.isConfigured() },
    VIETQR: { configured: ADAPTERS.VIETQR.isConfigured(), isMock: !ADAPTERS.VIETQR.isConfigured() },
  };
}

export function isVoipProviderConfigured(): boolean {
  return Boolean(process.env.VOIP_PROVIDER_NAME?.trim() && process.env.VOIP_API_KEY?.trim());
}
