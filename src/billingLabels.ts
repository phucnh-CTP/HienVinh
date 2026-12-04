// src/billingLabels.ts
// Nhãn tiếng Việt đời thường, viết hoa đầu câu cho phân hệ gói dịch vụ, thanh toán, gọi chuyên gia và quảng cáo.
// Tách riêng để KHÔNG làm thay đổi bất kỳ chuỗi hiện hữu nào trong src/labels.ts.

export const PLAN_CODE_LABELS: Record<string, string> = {
  BASIC: 'Gói Cơ bản',
  ADVANCED: 'Gói Nâng cao',
  SPECIAL: 'Gói Đặc biệt',
};

export const BILLING_CYCLE_LABELS: Record<string, string> = {
  MONTHLY: 'Theo tháng',
  YEARLY: 'Theo năm',
};

export const SUBSCRIPTION_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Đang hoạt động',
  GRACE_PERIOD: 'Trong thời gian gia hạn',
  EXPIRED: 'Đã hết hạn',
  CANCELLED: 'Đã tắt tự động gia hạn',
};

export const PAYMENT_PROVIDER_LABELS: Record<string, string> = {
  VNPAY: 'VNPay',
  MOMO: 'MoMo',
  VIETQR: 'Chuyển khoản VietQR',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Đang chờ xác nhận',
  SUCCEEDED: 'Thành công',
  FAILED: 'Thất bại',
  EXPIRED: 'Hết hạn thanh toán',
  CANCELLED: 'Đã hủy',
};

export const EXPERT_PRESENCE_LABELS: Record<string, string> = {
  ONLINE: 'Đang trực',
  BREAK: 'Tạm nghỉ',
  OFFLINE: 'Ngừng nhận cuộc gọi',
};

export const CALL_STATUS_LABELS: Record<string, string> = {
  WAITING: 'Đang chờ chuyên gia nhận máy',
  IN_CALL: 'Đang trong cuộc gọi',
  SCHEDULED: 'Đã đặt lịch gọi',
  COMPLETED: 'Đã hoàn tất',
  CANCELLED: 'Đã hủy',
  MISSED: 'Chưa kết nối được',
};

export const CALL_MODE_LABELS: Record<string, string> = {
  INSTANT: 'Gọi ngay',
  SCHEDULED: 'Đặt lịch gọi',
};

export const AD_SLOT_LABELS: Record<string, string> = {
  LOGIN_SIDE: 'Cột bên màn hình đăng nhập',
  SIDEBAR_BOTTOM: 'Cuối thanh điều hướng trái',
  HOME_TOP: 'Đầu trang hỏi đáp thuế',
  KNOWLEDGE_INLINE: 'Xen kẽ danh sách cẩm nang',
  TAX_RESULT_BOTTOM: 'Dưới kết quả tính thuế',
  TICKET_SIDE: 'Cột phụ màn hình phiếu hỗ trợ',
};

export const AD_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Bản nháp',
  PENDING_APPROVAL: 'Chờ duyệt',
  ACTIVE: 'Đang hiển thị',
  PAUSED: 'Tạm dừng',
  ENDED: 'Đã kết thúc',
};

export const FEATURE_KEY_LABELS: Record<string, { title: string; benefit: string; defaultPlan: 'ADVANCED' | 'SPECIAL' }> = {
  AI_QUOTA: {
    title: 'Bạn đã dùng hết lượt hỏi đáp thuế trong tháng',
    benefit: 'Nâng cấp gói để mở rộng lượt hỏi đáp thuế theo tháng và tiếp tục tra cứu văn bản pháp luật không bị gián đoạn.',
    defaultPlan: 'ADVANCED',
  },
  SAVED_CALC_QUOTA: {
    title: 'Bạn đã đạt giới hạn bảng tính thuế được lưu',
    benefit: 'Gói Nâng cao trở lên cho phép lưu không giới hạn các bảng tính thuế và xuất file đối chiếu nội bộ.',
    defaultPlan: 'ADVANCED',
  },
  EXPORT_PDF: {
    title: 'Xuất bảng tính thuế dành cho gói trả phí',
    benefit: 'Nâng cấp lên Gói Nâng cao hoặc Gói Đặc biệt để in và xuất bảng tính thuế làm hồ sơ lưu nội bộ.',
    defaultPlan: 'ADVANCED',
  },
  DEEP_CONTENT: {
    title: 'Tài liệu hướng dẫn chuyên sâu dành cho gói trả phí',
    benefit: 'Nâng cấp lên Gói Nâng cao để xem đầy đủ lưu ý thực tế, tình huống rủi ro thanh tra và bộ biểu mẫu chi tiết.',
    defaultPlan: 'ADVANCED',
  },
  DIRECT_EXPERT_CALL: {
    title: 'Gọi trực tiếp chuyên gia thuộc Gói Đặc biệt',
    benefit: 'Kết nối thoại trực tiếp với chuyên gia thuế (gọi ngay khi có người trực hoặc đặt lịch) kèm định tuyến phiếu ưu tiên cao nhất và tắt toàn bộ quảng cáo.',
    defaultPlan: 'SPECIAL',
  },
  EXPERT_CALL_QUOTA: {
    title: 'Bạn đã dùng hết số phút gọi chuyên gia trong tháng',
    benefit: 'Bạn vẫn có thể gửi phiếu hỗ trợ ưu tiên để chuyên gia phản hồi bằng văn bản hoặc chờ sang chu kỳ mới.',
    defaultPlan: 'SPECIAL',
  },
};

export function formatVndCurrency(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(amount || 0))} đ`;
}

export function formatLimitText(limit: number, unit: string): string {
  if (limit < 0) return `Không giới hạn`;
  if (limit === 0) return `Chưa bao gồm`;
  return `${new Intl.NumberFormat('vi-VN').format(limit)} ${unit}`;
}
