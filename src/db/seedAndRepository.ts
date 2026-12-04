// src/db/seedAndRepository.ts
import crypto from 'crypto';
import { eq, desc } from 'drizzle-orm';
import { db } from './index.ts';
import {
  users,
  vault1LegalNodes,
  legalDependencyEdges,
  vault2ExpertDocs,
  vault3QaCallHistory,
  vault4Handbooks,
  taxRules,
  callCenterTickets,
  audioFlywheelPipeline,
  auditLogs,
} from './schema.ts';

export function hashPasswordScrypt(password: string): string {
  const salt = 'hienvinh_tax_salt_2026_v1';
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

export interface AuthenticatedSessionUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: 'SME_USER' | 'HKD_USER' | 'INDIVIDUAL_USER' | 'AGENT' | 'EDITOR' | 'EXPERT' | 'ADMIN';
  audienceLock: 'SME' | 'HKD' | 'INDIVIDUAL' | 'ALL';
  organizationName: string;
  taxCode: string;
  allowedVaults: number[];
}

export function getVietnameseAudienceName(audience: string): string {
  if (audience === 'SME') return 'Doanh nghiệp vừa và nhỏ';
  if (audience === 'HKD') return 'Hộ kinh doanh';
  if (audience === 'INDIVIDUAL') return 'Cá nhân (Thuế TNCN)';
  return 'Đa đối tượng';
}

/**
 * HARD NAMESPACE ISOLATION GUARD
 * Public AI, SME_USER (Doanh nghiệp vừa và nhỏ), HKD_USER (Hộ kinh doanh) và INDIVIDUAL_USER (Cá nhân)
 * chỉ được phép truy cập Kho 1 và Kho 4 (đã PUBLISHED).
 * Không có quyền đọc Kho 2 (Tài liệu chuyên gia) và Kho 3 (Lịch sử Q&A/Call).
 */
export function enforceHardNamespaceIsolation(
  user: AuthenticatedSessionUser,
  requestedVault: 1 | 2 | 3 | 4,
  requestedAudience?: 'SME' | 'HKD' | 'INDIVIDUAL'
): { allowed: boolean; enforcedAudience: 'SME' | 'HKD' | 'INDIVIDUAL' | 'ALL'; reason?: string } {
  const isExternalRole =
    user.role === 'SME_USER' || user.role === 'HKD_USER' || user.role === 'INDIVIDUAL_USER';

  // 1. Block physical access to Vault 2 and Vault 3 for external users
  if (isExternalRole && (requestedVault === 2 || requestedVault === 3)) {
    return {
      allowed: false,
      enforcedAudience: user.audienceLock,
      reason: `Tài khoản của bạn không có quyền xem Kho ${requestedVault} vì đây là kho dữ liệu lưu hành nội bộ.`,
    };
  }

  if (!user.allowedVaults.includes(requestedVault)) {
    return {
      allowed: false,
      enforcedAudience: user.audienceLock,
      reason: `Tài khoản ${user.email} không được cấp quyền đọc Kho ${requestedVault}.`,
    };
  }

  // 2. Enforce Hard Legal Context Lock between Doanh nghiệp vừa và nhỏ (SME), Hộ kinh doanh (HKD), and Cá nhân (INDIVIDUAL)
  if (
    user.audienceLock !== 'ALL' &&
    requestedAudience &&
    requestedAudience !== user.audienceLock
  ) {
    return {
      allowed: false,
      enforcedAudience: user.audienceLock,
      reason: `Tài khoản của bạn đang áp dụng cho nhóm "${getVietnameseAudienceName(
        user.audienceLock
      )}", không được phép chuyển sang nhóm "${getVietnameseAudienceName(
        requestedAudience
      )}".`,
    };
  }

  const enforcedAudience =
    user.audienceLock === 'ALL' ? requestedAudience || 'ALL' : user.audienceLock;

  return { allowed: true, enforcedAudience };
}

export function isDemoModeEnabled(): boolean {
  return String(process.env.DEMO_MODE || 'true').trim().toLowerCase() === 'true';
}

let isSeededInMemoryFlag = false;

export async function ensureDatabaseSeeded() {
  if (isSeededInMemoryFlag) return;
  try {
    const demoMode = isDemoModeEnabled();
    const demoSecretPassword = (
      process.env.DEMO_DEFAULT_PASSWORD ||
      process.env.DEMO_PASSWORD ||
      'CTP@123456'
    ).trim();

    if (demoSecretPassword) {
      const defaultPwdHash = hashPasswordScrypt(demoSecretPassword);

      const initialUsers = [
        {
          uid: 'hv-user-sme-01',
          email: 'sme@hienvinhtax.vn',
          fullName: 'Nguyễn Minh Quân (Kế toán Doanh nghiệp vừa và nhỏ)',
          passwordHash: defaultPwdHash,
          role: 'SME_USER',
          audienceLock: 'SME',
          organizationName: 'Công ty TNHH Thương mại & Giải pháp số Hiển Vinh (Doanh nghiệp vừa và nhỏ)',
          taxCode: '0108923456',
          allowedVaults: JSON.stringify([1, 4]),
        },
        {
          uid: 'hv-user-hkd-02',
          email: 'hkd@hienvinhtax.vn',
          fullName: 'Trần Thị Thu Hương (Chủ Hộ Kinh Doanh)',
          passwordHash: defaultPwdHash,
          role: 'HKD_USER',
          audienceLock: 'HKD',
          organizationName: 'Hộ kinh doanh Bách hóa & Dịch vụ Hương Việt',
          taxCode: '8129384756-001',
          allowedVaults: JSON.stringify([1, 4]),
        },
        {
          uid: 'hv-user-ind-07',
          email: 'canhan@hienvinhtax.vn',
          fullName: 'Hoàng Thanh Tùng (Cá nhân nộp thuế TNCN)',
          passwordHash: defaultPwdHash,
          role: 'INDIVIDUAL_USER',
          audienceLock: 'INDIVIDUAL',
          organizationName: 'Cá nhân cư trú có thu nhập từ tiền lương, tiền công & đầu tư',
          taxCode: '8456789123',
          allowedVaults: JSON.stringify([1, 4]),
        },
        {
          uid: 'hv-user-agent-03',
          email: 'agent@hienvinhtax.vn',
          fullName: 'Lê Hoàng Nam (Tư vấn viên Call Center Tầng 1)',
          passwordHash: defaultPwdHash,
          role: 'AGENT',
          audienceLock: 'ALL',
          organizationName: 'Trung tâm CSKH & Tư vấn Thuế Hiển Vinh - Tầng 1',
          taxCode: '0109998881',
          allowedVaults: JSON.stringify([1, 2, 3, 4]),
        },
        {
          uid: 'hv-user-editor-04',
          email: 'editor@hienvinhtax.vn',
          fullName: 'Phạm Bảo Ngọc (Biên tập viên Tri thức Thuế)',
          passwordHash: defaultPwdHash,
          role: 'EDITOR',
          audienceLock: 'ALL',
          organizationName: 'Ban Biên tập Cẩm nang Thực hành Thuế Hiển Vinh',
          taxCode: '0109998882',
          allowedVaults: JSON.stringify([1, 2, 3, 4]),
        },
        {
          uid: 'hv-user-expert-05',
          email: 'expert@hienvinhtax.vn',
          fullName: 'ThS. Vũ Đức Thịnh (Chuyên gia Thuế Cao cấp - CPA/CTA)',
          passwordHash: defaultPwdHash,
          role: 'EXPERT',
          audienceLock: 'ALL',
          organizationName: 'Hội đồng Chuyên gia Tư vấn & Thẩm định Thuế Hiển Vinh - Tầng 2',
          taxCode: '0109998883',
          allowedVaults: JSON.stringify([1, 2, 3, 4]),
        },
        {
          uid: 'hv-user-admin-06',
          email: 'admin@hienvinhtax.vn',
          fullName: 'Đặng Quốc Khánh (Quản trị viên Hệ thống & Bảo mật)',
          passwordHash: defaultPwdHash,
          role: 'ADMIN',
          audienceLock: 'ALL',
          organizationName: 'Trung tâm Quản trị Hạ tầng & Tuân thủ Hiển Vinh',
          taxCode: '0109998889',
          allowedVaults: JSON.stringify([1, 2, 3, 4]),
        },
      ];

      for (const u of initialUsers) {
        await db
          .insert(users)
          .values(u)
          .onConflictDoUpdate({
            target: users.email,
            set: {
              fullName: u.fullName,
              passwordHash: u.passwordHash,
              role: u.role,
              audienceLock: u.audienceLock,
              organizationName: u.organizationName,
              allowedVaults: u.allowedVaults,
            },
          });
      }
    }

    // 2. Seed KHO 1: Văn bản Pháp luật (Bổ sung các điều khoản chuyên sâu về Thuế TNCN cho Cá nhân)
    const legalItems = [
      {
        nodeCode: 'TT40-2021-C1-D4-K2',
        docNumber: '40/2021/TT-BTC',
        docTitle: 'Thông tư hướng dẫn thuế GTGT, thuế TNCN và quản lý thuế đối với hộ kinh doanh, cá nhân kinh doanh',
        docType: 'THONG_TU',
        issuingBody: 'Bộ Tài chính',
        levelType: 'CLAUSE',
        chapterRef: 'Chương I - Quy định chung',
        articleRef: 'Điều 4. Nguyên tắc tính thuế',
        clauseRef: 'Khoản 2',
        pointRef: 'Toàn khoản',
        title: 'Ngưỡng doanh thu miễn thuế GTGT và TNCN đối với Hộ kinh doanh (100 triệu đồng/năm)',
        content: 'Hộ kinh doanh, cá nhân kinh doanh có doanh thu từ hoạt động sản xuất, kinh doanh trong năm dương lịch từ 100 triệu đồng trở xuống thì thuộc trường hợp không phải nộp thuế GTGT và không phải nộp thuế TNCN theo quy định pháp luật về thuế GTGT và thuế TNCN.',
        issuedDate: '2021-06-01',
        effectiveFrom: '2021-08-01',
        effectiveTo: null,
        audienceScope: 'HKD',
        geographicScope: 'TOAN_QUOC',
        status: 'ACTIVE',
      },
      {
        nodeCode: 'TT40-2021-C2-D10-PL1',
        docNumber: '40/2021/TT-BTC',
        docTitle: 'Thông tư hướng dẫn thuế GTGT, thuế TNCN và quản lý thuế đối với hộ kinh doanh, cá nhân kinh doanh',
        docType: 'THONG_TU',
        issuingBody: 'Bộ Tài chính',
        levelType: 'ARTICLE',
        chapterRef: 'Chương II - Căn cứ tính thuế',
        articleRef: 'Điều 10 & Phụ lục I',
        clauseRef: 'Khoản 1, Khoản 2, Khoản 3',
        pointRef: 'Biểu tỷ lệ %',
        title: 'Xác định số thuế phải nộp theo tỷ lệ % trên doanh thu đối với Hộ kinh doanh',
        content: 'Số thuế GTGT phải nộp = Doanh thu tính thuế GTGT × Tỷ lệ thuế GTGT. Số thuế TNCN phải nộp = Doanh thu tính thuế TNCN × Tỷ lệ thuế TNCN. Cụ thể theo Phụ lục I: (1) Phân phối, cung cấp hàng hóa: GTGT 1%, TNCN 0.5%; (2) Dịch vụ, xây dựng không bao thầu nguyên vật liệu: GTGT 5%, TNCN 2%; (3) Sản xuất, vận tải, dịch vụ có gắn với hàng hóa, xây dựng có bao thầu nguyên vật liệu: GTGT 3%, TNCN 1.5%; (4) Hoạt động kinh doanh khác: GTGT 2%, TNCN 1%.',
        issuedDate: '2021-06-01',
        effectiveFrom: '2021-08-01',
        effectiveTo: null,
        audienceScope: 'HKD',
        geographicScope: 'TOAN_QUOC',
        status: 'ACTIVE',
      },
      {
        nodeCode: 'TT88-2021-C2-D4-D5',
        docNumber: '88/2021/TT-BTC',
        docTitle: 'Thông tư hướng dẫn chế độ kế toán cho các hộ kinh doanh, cá nhân kinh doanh',
        docType: 'THONG_TU',
        issuingBody: 'Bộ Tài chính',
        levelType: 'ARTICLE',
        chapterRef: 'Chương II - Quy định cụ thể',
        articleRef: 'Điều 4 & Điều 5',
        clauseRef: 'Khoản 1, Khoản 2',
        pointRef: 'Danh mục chứng từ & 7 sổ kế toán',
        title: 'Hệ thống chứng từ và 7 sổ kế toán bắt buộc đối với Hộ kinh doanh nộp thuế theo phương pháp kê khai',
        content: 'Hộ kinh doanh nộp thuế theo phương pháp kê khai phải mở 7 sổ kế toán theo mẫu quy định: S1-HKD đến S7-HKD.',
        issuedDate: '2021-10-11',
        effectiveFrom: '2022-01-01',
        effectiveTo: null,
        audienceScope: 'HKD',
        geographicScope: 'TOAN_QUOC',
        status: 'ACTIVE',
      },
      {
        nodeCode: 'TT96-2015-D4-CP-THUE-TNDN',
        docNumber: '96/2015/TT-BTC',
        docTitle: 'Thông tư hướng dẫn về thuế thu nhập doanh nghiệp (Sửa đổi, bổ sung Điều 6 Thông tư 78/2014/TT-BTC)',
        docType: 'THONG_TU',
        issuingBody: 'Bộ Tài chính',
        levelType: 'CLAUSE',
        chapterRef: 'Chương II',
        articleRef: 'Điều 4 (Sửa đổi Điều 6 TT 78/2014/TT-BTC)',
        clauseRef: 'Khoản 1 & Khoản 2',
        pointRef: 'Điểm a, Điểm b, Điểm c',
        title: 'Điều kiện xác định các khoản chi được trừ và không được trừ khi tính thuế TNDN của Doanh nghiệp vừa và nhỏ',
        content: 'Doanh nghiệp được trừ mọi khoản chi nếu đáp ứng đủ các điều kiện: (a) Khoản chi thực tế phát sinh liên quan đến hoạt động sản xuất, kinh doanh của doanh nghiệp; (b) Khoản chi có đủ hóa đơn, chứng từ hợp pháp; (c) Khoản chi nếu có hóa đơn mua hàng hóa, dịch vụ từng lần có giá trị từ 20 triệu đồng trở lên (giá đã bao gồm thuế GTGT) khi thanh toán phải có chứng từ thanh toán không dùng tiền mặt.',
        issuedDate: '2015-06-22',
        effectiveFrom: '2015-08-06',
        effectiveTo: null,
        audienceScope: 'SME',
        geographicScope: 'TOAN_QUOC',
        status: 'ACTIVE',
      },
      {
        nodeCode: 'ND72-2024-D1-GIAM-GTGT-8',
        docNumber: '72/2024/NĐ-CP',
        docTitle: 'Nghị định quy định chính sách giảm thuế giá trị gia tăng theo Nghị quyết của Quốc hội',
        docType: 'NGHI_DINH',
        issuingBody: 'Chính phủ',
        levelType: 'ARTICLE',
        chapterRef: 'Chương I',
        articleRef: 'Điều 1',
        clauseRef: 'Khoản 1, Khoản 2',
        pointRef: 'Điểm a',
        title: 'Giảm thuế GTGT xuống 8% đối với các nhóm hàng hóa, dịch vụ đang áp dụng mức thuế suất 10%',
        content: 'Giảm thuế giá trị gia tăng đối với các nhóm hàng hóa, dịch vụ đang áp dụng mức thuế suất 10% xuống 8% cho các cơ sở kinh doanh tính thuế GTGT theo phương pháp khấu trừ.',
        issuedDate: '2024-06-30',
        effectiveFrom: '2024-07-01',
        effectiveTo: '2026-12-31',
        audienceScope: 'BOTH',
        geographicScope: 'TOAN_QUOC',
        status: 'ACTIVE',
      },
      {
        nodeCode: 'LQLT38-2019-C6-D59-K2',
        docNumber: '38/2019/QH14',
        docTitle: 'Luật Quản lý thuế số 38/2019/QH14',
        docType: 'LUAT',
        issuingBody: 'Quốc hội',
        levelType: 'CLAUSE',
        chapterRef: 'Chương VI - Hoàn thành nghĩa vụ nộp thuế',
        articleRef: 'Điều 59. Xử lý đối với việc chậm nộp tiền thuế',
        clauseRef: 'Khoản 2',
        pointRef: 'Điểm a',
        title: 'Mức tính tiền chậm nộp thuế 0,03%/ngày tính trên số tiền thuế chậm nộp',
        content: 'Mức tính tiền chậm nộp bằng 0,03%/ngày tính trên số tiền thuế chậm nộp. Thời gian tính tiền chậm nộp được tính liên tục kể từ ngày tiếp theo ngày phát sinh tiền chậm nộp đến ngày liền kề trước ngày số tiền nợ thuế đã nộp vào ngân sách nhà nước.',
        issuedDate: '2019-06-13',
        effectiveFrom: '2020-07-01',
        effectiveTo: null,
        audienceScope: 'BOTH',
        geographicScope: 'TOAN_QUOC',
        status: 'ACTIVE',
      },
      {
        nodeCode: 'TT103-2014-C2-D12-D13',
        docNumber: '103/2014/TT-BTC',
        docTitle: 'Thông tư hướng dẫn thực hiện nghĩa vụ thuế áp dụng đối với tổ chức, cá nhân nước ngoài kinh doanh tại Việt Nam (Thuế Nhà thầu - FCT)',
        docType: 'THONG_TU',
        issuingBody: 'Bộ Tài chính',
        levelType: 'ARTICLE',
        chapterRef: 'Chương II - Phương pháp trực tiếp',
        articleRef: 'Điều 12 & Điều 13',
        clauseRef: 'Khoản 2',
        pointRef: 'Bảng tỷ lệ % GTGT và TNDN',
        title: 'Tỷ lệ % để tính thuế GTGT và tỷ lệ % thuế TNDN tính trên doanh thu tính thuế đối với Nhà thầu nước ngoài',
        content: 'Đối với hợp đồng nhà thầu nước ngoài (FCT): Dịch vụ, quản lý, quảng cáo: Tỷ lệ GTGT 5%, Tỷ lệ TNDN 5%; Bản quyền (Royalties): Tỷ lệ TNDN 10%; Máy móc thiết bị kèm dịch vụ: GTGT 3%, TNDN 2%.',
        issuedDate: '2014-08-06',
        effectiveFrom: '2014-10-01',
        effectiveTo: null,
        audienceScope: 'SME',
        geographicScope: 'TOAN_QUOC',
        status: 'ACTIVE',
      },
      {
        nodeCode: 'TT111-2013-D7-NQ954-TNCN',
        docNumber: '111/2013/TT-BTC & NQ 954/2020/UBTVQH14',
        docTitle: 'Thông tư hướng dẫn Luật Thuế TNCN & Nghị quyết điều chỉnh mức giảm trừ gia cảnh',
        docType: 'THONG_TU',
        issuingBody: 'Bộ Tài chính & UBTV Quốc hội',
        levelType: 'ARTICLE',
        chapterRef: 'Chương II',
        articleRef: 'Điều 7 & Điều 9',
        clauseRef: 'Khoản 1',
        pointRef: 'Biểu thuế lũy tiến 7 bậc',
        title: 'Mức giảm trừ gia cảnh (11 triệu/tháng cho bản thân, 4.4 triệu/tháng cho người phụ thuộc) và Biểu thuế TNCN lũy tiến 7 bậc',
        content: 'Đối với Cá nhân cư trú có thu nhập từ tiền lương, tiền công ký hợp đồng lao động từ 03 tháng trở lên: Mức giảm trừ đối với bản thân người nộp thuế là 11 triệu đồng/tháng (132 triệu đồng/năm); mức giảm trừ đối với mỗi người phụ thuộc là 4,4 triệu đồng/tháng. Biểu thuế lũy tiến từng phần gồm 7 bậc từ 5% đến 35%.',
        issuedDate: '2020-06-02',
        effectiveFrom: '2020-07-01',
        effectiveTo: null,
        audienceScope: 'INDIVIDUAL',
        geographicScope: 'TOAN_QUOC',
        status: 'ACTIVE',
      },
      {
        nodeCode: 'TT111-2013-D25-KHAU-TRU-10PT',
        docNumber: '111/2013/TT-BTC',
        docTitle: 'Thông tư 111/2013/TT-BTC hướng dẫn thực hiện Luật Thuế thu nhập cá nhân',
        docType: 'THONG_TU',
        issuingBody: 'Bộ Tài chính',
        levelType: 'ARTICLE',
        chapterRef: 'Chương IV - Đăng ký thuế, Khấu trừ thuế, Khai thuế, Quyết toán thuế TNCN',
        articleRef: 'Điều 25. Khấu trừ thuế và chứng từ khấu trừ thuế',
        clauseRef: 'Khoản 1',
        pointRef: 'Điểm i',
        title: 'Khấu trừ thuế TNCN 10% tại nguồn đối với thu nhập vãng lai từ 2.000.000 đồng/lần trở lên và Cam kết mẫu 08/CK-TNCN',
        content: 'Các tổ chức, cá nhân trả tiền công, tiền thù lao, tiền chi khác cho cá nhân cư trú không ký hợp đồng lao động hoặc ký hợp đồng lao động dưới 03 tháng có tổng mức trả thu nhập từ hai triệu (2.000.000) đồng/lần trở lên thì phải khấu trừ thuế theo mức 10% trên thu nhập trước khi trả cho cá nhân. Trường hợp cá nhân chỉ có duy nhất thu nhập thuộc đối tượng phải khấu trừ thuế theo tỷ lệ nêu trên nhưng ước tính tổng mức thu nhập chịu thuế của cá nhân sau khi trừ gia cảnh chưa đến mức phải nộp thuế thì cá nhân có thu nhập làm cam kết (theo mẫu 08/CK-TNCN ban hành kèm theo Thông tư 80/2021/TT-BTC) gửi tổ chức trả thu nhập để tạm thời chưa khấu trừ thuế TNCN.',
        issuedDate: '2013-08-15',
        effectiveFrom: '2013-10-01',
        effectiveTo: null,
        audienceScope: 'INDIVIDUAL',
        geographicScope: 'TOAN_QUOC',
        status: 'ACTIVE',
      },
      {
        nodeCode: 'LQLT38-2019-D44-QUYET-TOAN-TNCN',
        docNumber: '38/2019/QH14 & NĐ 126/2020/NĐ-CP',
        docTitle: 'Luật Quản lý thuế số 38/2019/QH14 & Nghị định 126/2020/NĐ-CP',
        docType: 'LUAT',
        issuingBody: 'Quốc hội & Chính phủ',
        levelType: 'CLAUSE',
        chapterRef: 'Chương IV - Khai thuế, tính thuế',
        articleRef: 'Điều 44. Thời hạn nộp hồ sơ khai thuế',
        clauseRef: 'Khoản 2',
        pointRef: 'Điểm a, Điểm b',
        title: 'Thời hạn nộp hồ sơ quyết toán thuế TNCN và điều kiện ủy quyền quyết toán thuế TNCN cho cá nhân',
        content: 'Thời hạn nộp hồ sơ quyết toán thuế TNCN: (a) Chậm nhất là ngày cuối cùng của tháng thứ 03 kể từ ngày kết thúc năm dương lịch (31/03) đối với tổ chức trả thu nhập thực hiện quyết toán thay; (b) Chậm nhất là ngày cuối cùng của tháng thứ 04 kể từ ngày kết thúc năm dương lịch (30/04) đối với cá nhân trực tiếp quyết toán thuế TNCN với cơ quan thuế. Cá nhân có thu nhập từ tiền lương, tiền công tại một nơi duy nhất hoặc có thêm thu nhập vãng lai ở các nơi khác bình quân tháng trong năm không quá 10 triệu đồng và đã được khấu trừ thuế TNCN theo tỷ lệ 10% thì được ủy quyền quyết toán thuế tại tổ chức trả thu nhập.',
        issuedDate: '2019-06-13',
        effectiveFrom: '2020-07-01',
        effectiveTo: null,
        audienceScope: 'INDIVIDUAL',
        geographicScope: 'TOAN_QUOC',
        status: 'ACTIVE',
      },
    ];

    for (const ln of legalItems) {
      await db
        .insert(vault1LegalNodes)
        .values(ln)
        .onConflictDoUpdate({
          target: vault1LegalNodes.nodeCode,
          set: {
            title: ln.title,
            content: ln.content,
            audienceScope: ln.audienceScope,
          },
        });
    }

    // 3. Seed ĐỒ THỊ QUAN HỆ HIỆU LỰC VĂN BẢN (Legal Dependency Graph)
    const existingEdges = await db.select().from(legalDependencyEdges);
    if (existingEdges.length === 0) {
      await db.insert(legalDependencyEdges).values([
        {
          sourceNodeCode: 'TT96-2015-D4-CP-THUE-TNDN',
          targetNodeCode: 'TT78-2014-D6-OLD',
          relationType: 'AMENDS',
          description: 'Thông tư 96/2015/TT-BTC sửa đổi, bổ sung toàn diện Điều 6 Thông tư 78/2014/TT-BTC về các khoản chi được trừ khi tính thuế TNDN cho Doanh nghiệp vừa và nhỏ.',
          effectiveDate: '2015-08-06',
        },
        {
          sourceNodeCode: 'TT88-2021-C2-D4-D5',
          targetNodeCode: 'TT40-2021-C2-D10-PL1',
          relationType: 'IMPLEMENTS',
          description: 'Thông tư 88/2021/TT-BTC hướng dẫn chế độ sổ sách kế toán đồng bộ với phương pháp kê khai quy định tại Thông tư 40/2021/TT-BTC.',
          effectiveDate: '2022-01-01',
        },
        {
          sourceNodeCode: 'LQLT38-2019-D44-QUYET-TOAN-TNCN',
          targetNodeCode: 'TT111-2013-D7-NQ954-TNCN',
          relationType: 'REFERENCES',
          description: 'Luật Quản lý thuế 38/2019/QH14 quy định thời hạn quyết toán thuế TNCN 30/04 cho cá nhân trực tiếp quyết toán theo biểu thuế lũy tiến.',
          effectiveDate: '2020-07-01',
        },
      ]);
    }

    // 4. Seed KHO 2: Tài liệu Chuyên gia (Bổ sung tài liệu chuyên gia cho Cá nhân TNCN)
    const expertDocsSeed = [
      {
        docCode: 'EXP-DOC-SME-01',
        title: '[NỘI BỘ CHUYÊN GIA] Kinh nghiệm bảo vệ chi phí quảng cáo Facebook/Google & Thuế Nhà thầu FCT cho Doanh nghiệp vừa và nhỏ khi quyết toán thuế',
        category: 'KINH_NGHIEM_QUYET_TOAN',
        audienceScope: 'SME',
        summary: 'Cẩm nang nghiệp vụ nội bộ dành cho Chuyên gia Tầng 2 khi rà soát hồ sơ quyết toán thuế TNDN và FCT đối với chi phí quảng cáo xuyên biên giới.',
        detailedGuidance: '1. Kiểm tra tên chủ thẻ tín dụng thanh toán: Nếu thanh toán từ thẻ cá nhân giám đốc/nhân viên phải có Quy chế tài chính cho phép ủy quyền thanh toán và chứng từ công ty hoàn trả qua chuyển khoản ngân hàng. 2. Đối chiếu tờ khai thuế nhà thầu 01/NTNN.',
        riskWarning: 'Rủi ro bị xuất toán 100% chi phí và truy thu 10% thuế nhà thầu + phạt 20% khai sai + 0.03%/ngày chậm nộp nếu thiếu quy chế ủy quyền.',
        authorExpert: 'ThS. Vũ Đức Thịnh (Chuyên gia Thuế Cao cấp - CPA/CTA)',
        sensitivity: 'internal_only',
        legalNodeCodes: JSON.stringify(['TT96-2015-D4-CP-THUE-TNDN', 'TT103-2014-C2-D12-D13']),
      },
      {
        docCode: 'EXP-DOC-HKD-02',
        title: '[NỘI BỘ CHUYÊN GIA] Kịch bản xử lý rủi ro khi Hộ kinh doanh thương mại điện tử có dòng tiền ngân hàng vượt đột biến so với mức doanh thu khoán',
        category: 'LUU_Y_THANH_TRA',
        audienceScope: 'HKD',
        summary: 'Hướng dẫn nội bộ cho Tư vấn viên và Chuyên gia khi hỗ trợ Hộ kinh doanh bán hàng trên sàn TMĐT nhận thông báo giải trình biến động doanh thu.',
        detailedGuidance: '1. Hướng dẫn chủ HKD bóc tách rõ dòng tiền trên sao kê: đâu là doanh thu bán hàng thực tế, đâu là tiền vay mượn cá nhân. 2. Nếu doanh thu thay đổi từ 50% trở lên so với mức khoán, hướng dẫn lập tờ khai điều chỉnh mẫu 01/CNKD ngay trong năm.',
        riskWarning: 'Không được tư vấn khách hàng che giấu doanh thu; bắt buộc hướng dẫn khai bổ sung theo Điều 47 Luật Quản lý thuế 38/2019/QH14.',
        authorExpert: 'Hội đồng Chuyên môn Thuế Hiển Vinh',
        sensitivity: 'internal_only',
        legalNodeCodes: JSON.stringify(['TT40-2021-C2-D10-PL1', 'LQLT38-2019-C6-D59-K2']),
      },
      {
        docCode: 'EXP-DOC-IND-03',
        title: '[NỘI BỘ CHUYÊN GIA] Xử lý tình huống Cá nhân có thu nhập từ nhiều nơi, bị trùng MST người phụ thuộc hoặc thiếu chứng từ khấu trừ thuế TNCN điện tử',
        category: 'TINH_HUONG_CHUYEN_SAU',
        audienceScope: 'INDIVIDUAL',
        summary: 'Bí quyết xử lý hồ sơ hoàn thuế TNCN trên eTax Mobile khi tổ chức trả thu nhập cũ đã giải thể hoặc cá nhân quên đăng ký giảm trừ người phụ thuộc trong năm.',
        detailedGuidance: '1. Cá nhân quên đăng ký người phụ thuộc trong năm vẫn được đăng ký giảm trừ tính lại từ tháng phát sinh nghĩa vụ nuôi dưỡng khi thực hiện quyết toán thuế năm (trước khi nộp tờ khai 02/QTT-TNCN đối với ông/bà, cô/dì, chú/bác phải hoàn tất hồ sơ trước 31/12 năm tính thuế). 2. Tra cứu toàn bộ các nguồn thu nhập trên ứng dụng eTax Mobile để tránh bỏ sót khoản thu nhập vãng lai > 10 triệu/tháng bình quân làm mất quyền ủy quyền quyết toán.',
        riskWarning: 'Cảnh báo khách hàng cá nhân: Nếu bỏ sót nguồn thu nhập thứ 2 khi tự quyết toán hoàn thuế sẽ bị cơ quan thuế từ chối hồ sơ hoàn và chuyển sang diện truy thu + tính tiền chậm nộp 0.03%/ngày.',
        authorExpert: 'ThS. Vũ Đức Thịnh (Chuyên gia Thuế Cao cấp - CPA/CTA)',
        sensitivity: 'internal_only',
        legalNodeCodes: JSON.stringify(['TT111-2013-D7-NQ954-TNCN', 'LQLT38-2019-D44-QUYET-TOAN-TNCN']),
      },
    ];

    for (const ed of expertDocsSeed) {
      await db
        .insert(vault2ExpertDocs)
        .values(ed)
        .onConflictDoUpdate({
          target: vault2ExpertDocs.docCode,
          set: {
            title: ed.title,
            audienceScope: ed.audienceScope,
            detailedGuidance: ed.detailedGuidance,
          },
        });
    }

    // 5. Seed KHO 3: Lịch sử Q&A & Call Transcripts
    const qaSeeds = [
      {
        recordCode: 'QA-CALL-2026-001',
        audienceScope: 'SME',
        topicTag: 'Doanh nghiệp vừa và nhỏ: Chi phí hóa đơn trên 20 triệu thanh toán tiền mặt',
        anonymizedQuestion: 'Kế toán của [DON_VI_DA_CHE_1] (MST: [MST_DA_CHE_2]) hỏi: Doanh nghiệp vừa và nhỏ mua lô vật tư trị giá 45.000.000 đ đã xuất hóa đơn GTGT nhưng thủ quỹ lỡ chi tiền mặt thì có được khấu trừ GTGT và tính vào chi phí hợp lý thuế TNDN không?',
        anonymizedTranscript: 'Agent: Với hóa đơn từ 20 triệu đồng trở lên (đã gồm GTGT) mà thanh toán bằng tiền mặt thì theo Điều 4 Thông tư 96/2015/TT-BTC, doanh nghiệp KHÔNG được khấu trừ thuế GTGT đầu vào và KHÔNG được tính vào chi phí được trừ khi quyết toán thuế TNDN.',
        expertResolution: 'Khẳng định không được khấu trừ GTGT và không được tính chi phí được trừ TNDN nếu thanh toán bằng tiền mặt.',
        answeredDate: '2026-11-18',
        legalNodeCodes: JSON.stringify(['TT96-2015-D4-CP-THUE-TNDN']),
        sensitivity: 'internal_only',
        reviewStatus: 'VALID',
        handledBy: 'ThS. Vũ Đức Thịnh (Expert Tầng 2)',
      },
      {
        recordCode: 'QA-CALL-2026-002',
        audienceScope: 'HKD',
        topicTag: 'Hộ kinh doanh doanh thu dưới 100 triệu/năm',
        anonymizedQuestion: 'Khách hàng SĐT [SDT_DA_CHE_1] hỏi: Hộ kinh doanh của tôi có tổng doanh thu trong năm dương lịch là 80 triệu đồng thì có phải nộp thuế GTGT và TNCN không?',
        anonymizedTranscript: 'Expert: Căn cứ Khoản 2 Điều 4 Thông tư 40/2021/TT-BTC, tổng doanh thu trong năm dương lịch từ 100 triệu đồng trở xuống thuộc diện miễn thuế GTGT và TNCN.',
        expertResolution: 'Miễn thuế GTGT và TNCN do tổng doanh thu năm dương lịch ≤ 100 triệu đồng.',
        answeredDate: '2026-11-24',
        legalNodeCodes: JSON.stringify(['TT40-2021-C1-D4-K2']),
        sensitivity: 'internal_only',
        reviewStatus: 'VALID',
        handledBy: 'Lê Hoàng Nam (Agent Tầng 1)',
      },
      {
        recordCode: 'QA-CALL-2026-003',
        audienceScope: 'INDIVIDUAL',
        topicTag: 'Cá nhân có thu nhập từ 2 nơi & Hoàn thuế TNCN trên eTax Mobile',
        anonymizedQuestion: 'Cá nhân MST [MST_DA_CHE_1] hỏi: Năm nay tôi làm việc chính thức tại Công ty A (lương 28 triệu/tháng, đăng ký 1 người phụ thuộc) và có hợp đồng cộng tác viên tại Công ty B tổng thu nhập cả năm 150 triệu đã bị khấu trừ 10% (15 triệu) thì có được ủy quyền cho Công ty A quyết toán thuế TNCN không?',
        anonymizedTranscript: 'Expert: Vì thu nhập vãng lai tại Công ty B là 150 triệu/năm (bình quân 12,5 triệu/tháng > ngưỡng 10 triệu đồng/tháng) nên anh/chị KHÔNG thuộc diện được ủy quyền quyết toán cho Công ty A mà bắt buộc phải trực tiếp tự quyết toán thuế TNCN mẫu 02/QTT-TNCN trước ngày 30/04.',
        expertResolution: 'Hướng dẫn cá nhân xin Chứng từ khấu trừ thuế TNCN từ cả 2 công ty và nộp hồ sơ tự quyết toán mẫu 02/QTT-TNCN trên eTax Mobile trước 30/04.',
        answeredDate: '2026-11-29',
        legalNodeCodes: JSON.stringify(['TT111-2013-D7-NQ954-TNCN', 'TT111-2013-D25-KHAU-TRU-10PT', 'LQLT38-2019-D44-QUYET-TOAN-TNCN']),
        sensitivity: 'internal_only',
        reviewStatus: 'VALID',
        handledBy: 'ThS. Vũ Đức Thịnh (Expert Tầng 2)',
      },
    ];

    for (const qa of qaSeeds) {
      await db
        .insert(vault3QaCallHistory)
        .values(qa)
        .onConflictDoUpdate({
          target: vault3QaCallHistory.recordCode,
          set: {
            topicTag: qa.topicTag,
            audienceScope: qa.audienceScope,
          },
        });
    }

    // 6. Seed KHO 4: Cẩm nang Thực hành (Đầy đủ cho cả 3 nhóm: Doanh nghiệp vừa và nhỏ, Hộ kinh doanh, Cá nhân)
    const handbookSeeds = [
      {
        handbookCode: 'HB-SME-001',
        title: 'Cẩm nang Thực hành Kiểm soát Hóa đơn & Chi phí Được trừ Thuế TNDN cho Doanh nghiệp vừa và nhỏ',
        audience: 'SME',
        topicCategory: 'THUE_TNDN',
        summary: 'Quy trình chuẩn 4 bước dành cho kế toán Doanh nghiệp vừa và nhỏ để rà soát tính hợp pháp của hóa đơn đầu vào, điều kiện thanh toán không dùng tiền mặt từ 20 triệu đồng và lập hồ sơ giải trình chi phí.',
        stepByStepGuide: 'Bước 1: Kiểm tra trạng thái hoạt động của MST nhà cung cấp và tính hợp lệ của Hóa đơn điện tử trên cổng hoadondientu.gdt.gov.vn.\nBước 2: Rà soát tổng giá trị thanh toán trên từng hóa đơn (hoặc tổng nhiều hóa đơn cùng một nhà cung cấp trong cùng một ngày). Nếu từ 20.000.000 VNĐ trở lên (đã gồm GTGT), bắt buộc thanh toán bằng Ủy nhiệm chi / Chuyển khoản từ tài khoản công ty sang tài khoản nhà cung cấp.\nBước 3: Tập hợp bộ hồ sơ chứng minh chi phí phục vụ sản xuất kinh doanh: Hợp đồng kinh tế, Báo giá, Biên bản giao nhận hàng hóa/nghiệm thu dịch vụ, Hóa đơn điện tử (file XML + PDF), Ủy nhiệm chi ngân hàng.\nBước 4: Lập bảng kê phân loại các khoản chi phí không đủ điều kiện để điều chỉnh tăng thu nhập tính thuế tại Chỉ tiêu B4 trên Tờ khai Quyết toán Thuế TNDN mẫu 03/TNDN.',
        documentChecklist: JSON.stringify([
          'Hợp đồng kinh tế / Đơn đặt hàng (PO) có chữ ký hai bên',
          'Biên bản bàn giao hàng hóa hoặc Biên bản nghiệm thu hoàn thành dịch vụ',
          'Hóa đơn giá trị gia tăng điện tử (Bắt buộc lưu trữ file gốc .XML kèm bản thể hiện .PDF)',
          'Chứng từ thanh toán không dùng tiền mặt (Ủy nhiệm chi / Sao kê ngân hàng đối với hóa đơn ≥ 20 triệu đồng)',
        ]),
        templateForms: JSON.stringify([
          'Tờ khai Quyết toán thuế TNDN (Mẫu số 03/TNDN - Thông tư 80/2021/TT-BTC)',
          'Bảng kê rà soát hóa đơn mua vào từ 20 triệu đồng trở lên (Mẫu Hiển Vinh DN-CK01)',
        ]),
        practicalScenario: 'Tình huống thực tế: Doanh nghiệp vừa và nhỏ mua dịch vụ thiết kế phần mềm trị giá 54.000.000 đ (gồm 50 triệu giá chưa thuế + 4 triệu thuế GTGT 8%). Kế toán thanh toán qua chuyển khoản ngân hàng của công ty cho nhà cung cấp -> Được khấu trừ toàn bộ 4.000.000 đ thuế GTGT và được tính 50.000.000 đ vào chi phí được trừ khi tính thuế TNDN.',
        audioSummaryScript: 'Tóm tắt 60 giây cho kế toán Doanh nghiệp vừa và nhỏ: Mọi hóa đơn mua vào từ 20 triệu đồng trở lên đã bao gồm thuế GTGT bắt buộc phải chuyển khoản từ tài khoản ngân hàng của doanh nghiệp.',
        legalNodeCodes: JSON.stringify(['TT96-2015-D4-CP-THUE-TNDN', 'ND72-2024-D1-GIAM-GTGT-8']),
        editorName: 'Phạm Bảo Ngọc (Editor)',
        approverName: 'ThS. Vũ Đức Thịnh (Expert CPA)',
        approvedAt: '2026-11-15',
        version: 'v3.1',
        publishStatus: 'PUBLISHED',
        reviewReason: null,
      },
      {
        handbookCode: 'HB-SME-002',
        title: 'Cẩm nang Thực hành Kê khai và Tính Thuế Nhà thầu Nước ngoài (FCT) cho Doanh nghiệp vừa và nhỏ',
        audience: 'SME',
        topicCategory: 'THUE_NHA_THAU',
        summary: 'Hướng dẫn chi tiết cách phân biệt hợp đồng NET và hợp đồng GROSS, cách quy đổi doanh thu tính thuế và lập tờ khai 01/NTNN khi Doanh nghiệp vừa và nhỏ mua bản quyền phần mềm hoặc quảng cáo quốc tế.',
        stepByStepGuide: 'Bước 1: Xác định điều khoản thuế trong hợp đồng ký với nhà cung cấp nước ngoài là giá NET hay giá GROSS.\nBước 2: Xác định bản chất dịch vụ theo Điều 12, Điều 13 Thông tư 103/2014/TT-BTC.\nBước 3: Nếu là hợp đồng NET, thực hiện quy đổi Doanh thu tính thuế TNDN trước, sau đó quy đổi Doanh thu tính thuế GTGT.\nBước 4: Kê khai và nộp Tờ khai thuế nhà thầu mẫu 01/NTNN trong vòng 10 ngày kể từ ngày thanh toán.',
        documentChecklist: JSON.stringify([
          'Hợp đồng cung cấp dịch vụ / Thỏa thuận sử dụng dịch vụ điện tử (Invoice quốc tế)',
          'Chứng từ thanh toán quốc tế (Lệnh chuyển tiền TTR / Sao kê thẻ tín dụng doanh nghiệp)',
          'Tờ khai thuế nhà thầu nước ngoài (Mẫu số 01/NTNN - Thông tư 80/2021/TT-BTC)',
        ]),
        templateForms: JSON.stringify([
          'Tờ khai thuế nhà thầu nước ngoài (Mẫu 01/NTNN)',
        ]),
        practicalScenario: 'Tình huống thực tế: Doanh nghiệp vừa và nhỏ thanh toán 100.000.000 đ (Hợp đồng NET) cho đối tác nước ngoài cung cấp dịch vụ tư vấn kỹ thuật (5% GTGT, 5% TNDN) -> Tổng thuế nhà thầu nộp thay là 10.803.324 đ.',
        audioSummaryScript: 'Tóm tắt thực hành Thuế Nhà thầu cho Doanh nghiệp vừa và nhỏ: Khi thanh toán phí dịch vụ ra nước ngoài theo giá NET, kế toán bắt buộc quy đổi Gross-up doanh thu tính thuế TNDN trước rồi mới tính thuế GTGT.',
        legalNodeCodes: JSON.stringify(['TT103-2014-C2-D12-D13']),
        editorName: 'Phạm Bảo Ngọc (Editor)',
        approverName: 'ThS. Vũ Đức Thịnh (Expert CPA)',
        approvedAt: '2026-11-20',
        version: 'v2.0',
        publishStatus: 'PUBLISHED',
        reviewReason: null,
      },
      {
        handbookCode: 'HB-HKD-001',
        title: 'Cẩm nang Thực hành Kê khai Thuế Khoán, Thuế Kê khai và Lập 7 Sổ Kế toán cho Hộ Kinh Doanh',
        audience: 'HKD',
        topicCategory: 'THUE_KHOAN_HKD',
        summary: 'Hướng dẫn dễ hiểu dành riêng cho Chủ Hộ kinh doanh về ngưỡng miễn thuế 100 triệu đồng/năm, bảng tỷ lệ thuế GTGT & TNCN theo 4 nhóm ngành nghề (Thông tư 40/2021/TT-BTC) và ghi sổ theo Thông tư 88/2021/TT-BTC.',
        stepByStepGuide: 'Bước 1: Xác định tổng doanh thu bán hàng hóa, dịch vụ trong năm dương lịch. Nếu từ 100 triệu đồng/năm trở xuống: Hộ kinh doanh được miễn 100% thuế GTGT và thuế TNCN.\nBước 2: Nếu doanh thu trên 100 triệu đồng/năm, đối chiếu nhóm ngành nghề để nhân tỷ lệ thuế trên doanh thu: Bán buôn, bán lẻ hàng hóa (1.5%); Dịch vụ (7%); Sản xuất, vận tải (4.5%).\nBước 3: Lập Tờ khai thuế mẫu 01/CNKD kèm Phụ lục bảng kê mẫu 01-2/BK-HĐKD.\nBước 4: Mở và ghi chép sổ chi tiết doanh thu (S1-HKD), sổ vật liệu hàng hóa (S2-HKD).',
        documentChecklist: JSON.stringify([
          'Giấy chứng nhận đăng ký Hộ kinh doanh & Giấy chứng nhận đăng ký thuế',
          'Tờ khai thuế đối với hộ kinh doanh, cá nhân kinh doanh (Mẫu số 01/CNKD - Thông tư 40/2021/TT-BTC)',
          'Bộ 7 sổ kế toán hộ kinh doanh theo Thông tư 88/2021/TT-BTC (S1-HKD đến S7-HKD)',
        ]),
        templateForms: JSON.stringify([
          'Tờ khai thuế Hộ kinh doanh (Mẫu số 01/CNKD)',
          'Sổ chi tiết doanh thu bán hàng hóa, dịch vụ (Mẫu S1-HKD)',
        ]),
        practicalScenario: 'Tình huống thực tế: Hộ kinh doanh cửa hàng tạp hóa Hương Việt có doanh thu bán lẻ cả năm là 600.000.000 đ -> Số thuế GTGT 1% = 6.000.000 đ; Số thuế TNCN 0.5% = 3.000.000 đ; Tổng thuế cả năm = 9.000.000 đ.',
        audioSummaryScript: 'Tóm tắt dành cho Chủ Hộ kinh doanh: Hộ kinh doanh tính thuế trực tiếp theo tỷ lệ phần trăm trên doanh thu. Bán hàng hóa chịu tổng thuế 1.5%, làm dịch vụ chịu 7%, sản xuất vận tải chịu 4.5%.',
        legalNodeCodes: JSON.stringify(['TT40-2021-C1-D4-K2', 'TT40-2021-C2-D10-PL1', 'TT88-2021-C2-D4-D5']),
        editorName: 'Phạm Bảo Ngọc (Editor)',
        approverName: 'ThS. Vũ Đức Thịnh (Expert CPA)',
        approvedAt: '2026-11-18',
        version: 'v2.4',
        publishStatus: 'PUBLISHED',
        reviewReason: null,
      },
      {
        handbookCode: 'HB-IND-001',
        title: 'Cẩm nang Thực hành Tự Quyết toán Thuế TNCN, Giảm trừ Gia cảnh và Hoàn thuế TNCN trên eTax Mobile cho Cá nhân',
        audience: 'INDIVIDUAL',
        topicCategory: 'THUE_TNCN',
        summary: 'Hướng dẫn trọn bộ dành riêng cho Cá nhân có thu nhập từ tiền lương, tiền công, hợp đồng dịch vụ vãng lai (khấu trừ 10%): Cách kiểm tra điều kiện tự quyết toán, đăng ký người phụ thuộc và làm thủ tục hoàn thuế điện tử.',
        stepByStepGuide: 'Bước 1: Kiểm tra đối tượng phải trực tiếp quyết toán thuế TNCN: Cá nhân có từ 02 nguồn thu nhập tiền lương, tiền công trở lên trong năm (trừ trường hợp thu nhập vãng lai đã khấu trừ 10% bình quân tháng không quá 10 triệu đồng), hoặc cá nhân có số thuế phải nộp thêm trên 50.000 đồng, hoặc cá nhân có số thuế nộp thừa muốn đề nghị hoàn thuế.\nBước 2: Thu thập đầy đủ Chứng từ khấu trừ thuế TNCN điện tử và Thư xác nhận thu nhập từ tất cả các tổ chức đã chi trả thu nhập trong năm dương lịch.\nBước 3: Kiểm tra danh sách Người phụ thuộc đã đăng ký giảm trừ gia cảnh (11.000.000 đ/tháng cho bản thân; 4.400.000 đ/tháng cho mỗi người phụ thuộc theo Nghị quyết 954/2020/UBTVQH14).\nBước 4: Đăng nhập ứng dụng eTax Mobile hoặc cổng thuedientu.gdt.gov.vn (phân hệ Cá nhân), lập Tờ khai quyết toán thuế TNCN mẫu 02/QTT-TNCN kèm Phụ lục giảm trừ gia cảnh mẫu 02-1/BK-QTT-TNCN, đính kèm bản chụp chứng từ khấu trừ và gửi trước hạn chót ngày 30/04.',
        documentChecklist: JSON.stringify([
          'Chứng từ khấu trừ thuế TNCN điện tử của tất cả các đơn vị chi trả thu nhập trong năm',
          'Thư xác nhận thu nhập năm & Xác nhận số tiền đóng Bảo hiểm bắt buộc (BHXH, BHYT, BHTN)',
          'Hồ sơ chứng minh Người phụ thuộc (Giấy khai sinh con, CCCD cha mẹ ngoài độ tuổi lao động không có thu nhập > 1 triệu/tháng)',
          'Tờ khai quyết toán thuế thu nhập cá nhân (Mẫu số 02/QTT-TNCN - Thông tư 80/2021/TT-BTC)',
        ]),
        templateForms: JSON.stringify([
          'Tờ khai quyết toán thuế TNCN dành cho cá nhân trực tiếp quyết toán (Mẫu 02/QTT-TNCN)',
          'Phụ lục bảng kê giảm trừ gia cảnh cho người phụ thuộc (Mẫu 02-1/BK-QTT-TNCN)',
          'Bản cam kết thu nhập chưa đến mức nộp thuế để tạm không khấu trừ 10% (Mẫu 08/CK-TNCN)',
        ]),
        practicalScenario: 'Tình huống thực tế: Anh Hoàng Thanh Tùng có lương chính thức tại Công ty A là 30.000.000 đ/tháng (đóng BHXH 2.600.000 đ/tháng, đăng ký 1 con nhỏ làm người phụ thuộc) và có thêm thu nhập tư vấn vãng lai bên ngoài đã bị khấu trừ 10%. Anh Tùng tự lập tờ khai 02/QTT-TNCN trên eTax Mobile trước ngày 30/04 để tổng hợp thu nhập tính theo biểu lũy tiến 7 bậc và nhận hoàn lại phần thuế TNCN đã tạm khấu trừ thừa vào tài khoản ngân hàng cá nhân.',
        audioSummaryScript: 'Tóm tắt thực hành Thuế TNCN cho Cá nhân: Nếu trong năm bạn làm việc ở 2 công ty hoặc có thu nhập vãng lai bị khấu trừ 10% mà tổng thu nhập bình quân tháng của khoản vãng lai trên 10 triệu đồng, bạn cần trực tiếp nộp tờ khai quyết toán 02/QTT-TNCN trên eTax Mobile chậm nhất vào ngày 30 tháng 4 năm sau.',
        legalNodeCodes: JSON.stringify([
          'TT111-2013-D7-NQ954-TNCN',
          'TT111-2013-D25-KHAU-TRU-10PT',
          'LQLT38-2019-D44-QUYET-TOAN-TNCN',
        ]),
        editorName: 'Phạm Bảo Ngọc (Editor)',
        approverName: 'ThS. Vũ Đức Thịnh (Expert CPA)',
        approvedAt: '2026-11-25',
        version: 'v2.5',
        publishStatus: 'PUBLISHED',
        reviewReason: null,
      },
      {
        handbookCode: 'HB-IND-002',
        title: 'Cẩm nang Thực hành Tính Thuế TNCN đối với Cá nhân Chuyển nhượng Bất động sản, Chứng khoán và Đầu tư Vốn',
        audience: 'INDIVIDUAL',
        topicCategory: 'THUE_TNCN',
        summary: 'Hướng dẫn cách tính thuế TNCN theo từng lần phát sinh đối với cá nhân chuyển nhượng nhà đất (2%), chuyển nhượng chứng khoán niêm yết (0.1%) và nhận cổ tức đầu tư vốn (5%).',
        stepByStepGuide: 'Bước 1: Phân loại đúng nguồn thu nhập của cá nhân ngoài tiền lương, tiền công (không áp dụng giảm trừ gia cảnh đối với các khoản thu nhập này).\nBước 2: Đối với chuyển nhượng bất động sản: Thuế TNCN phải nộp = Giá chuyển nhượng ghi trên hợp đồng công chứng (hoặc bảng giá đất UBND tỉnh nếu giá hợp đồng thấp hơn) × 2% (trừ trường hợp được miễn thuế đối với nhà ở, đất ở duy nhất tại Việt Nam sở hữu trên 183 ngày).\nBước 3: Đối với nhận cổ tức bằng tiền hoặc lợi tức góp vốn: Thuế TNCN = Thu nhập tính thuế × 5% (do công ty chia cổ tức khấu trừ tại nguồn trước khi chi trả).\nBước 4: Đối với chuyển nhượng chứng khoán: Thuế TNCN = Giá chuyển nhượng từng lần × 0,1%.',
        documentChecklist: JSON.stringify([
          'Hợp đồng chuyển nhượng bất động sản đã công chứng & Giấy chứng nhận quyền sử dụng đất',
          'Tờ khai thuế thu nhập cá nhân đối với chuyển nhượng bất động sản (Mẫu số 03/BĐS-TNCN)',
          'Hồ sơ cam kết nhà ở, đất ở duy nhất tại Việt Nam (nếu thuộc diện miễn thuế theo Khoản 1 Điều 4 Luật Thuế TNCN)',
        ]),
        templateForms: JSON.stringify([
          'Tờ khai thuế TNCN chuyển nhượng bất động sản (Mẫu 03/BĐS-TNCN)',
          'Tờ khai thuế TNCN đối với thu nhập từ đầu tư vốn, chuyển nhượng vốn (Mẫu 04/CNV-TNCN)',
        ]),
        practicalScenario: 'Tình huống thực tế: Cá nhân chuyển nhượng một căn hộ chung cư thứ hai với giá hợp đồng công chứng là 3.500.000.000 VNĐ -> Số thuế TNCN phải nộp = 3.500.000.000 × 2% = 70.000.000 VNĐ.',
        audioSummaryScript: 'Tóm tắt cho Cá nhân có thu nhập từ bất động sản và đầu tư: Chuyển nhượng bất động sản chịu thuế TNCN 2% trên giá chuyển nhượng; nhận cổ tức chịu 5%; và bán chứng khoán chịu 0.1% trên giá bán từng lần.',
        legalNodeCodes: JSON.stringify(['TT111-2013-D7-NQ954-TNCN']),
        editorName: 'Phạm Bảo Ngọc (Editor)',
        approverName: 'ThS. Vũ Đức Thịnh (Expert CPA)',
        approvedAt: '2026-11-27',
        version: 'v1.9',
        publishStatus: 'PUBLISHED',
        reviewReason: null,
      },
    ];

    for (const hb of handbookSeeds) {
      await db
        .insert(vault4Handbooks)
        .values(hb)
        .onConflictDoUpdate({
          target: vault4Handbooks.handbookCode,
          set: {
            title: hb.title,
            audience: hb.audience,
            summary: hb.summary,
            stepByStepGuide: hb.stepByStepGuide,
            practicalScenario: hb.practicalScenario,
          },
        });
    }

    // 7. Seed BẢNG QUY TẮC TÍNH THUẾ CÓ PHIÊN BẢN
    const existingRules = await db.select().from(taxRules);
    if (existingRules.length === 0) {
      await db.insert(taxRules).values([
        {
          ruleCode: 'RULE_SME_VAT_CIT_2025_V3',
          ruleVersion: 'v3.2-2026',
          taxCategory: 'SME_VAT_CIT',
          audience: 'SME',
          title: 'Quy tắc tính Thuế GTGT Khấu trừ (8%/10% theo thời điểm hiệu lực) & Thuế TNDN 20% cho Doanh nghiệp vừa và nhỏ',
          effectiveFrom: '2022-02-01',
          effectiveTo: '2026-12-31',
          legalBasis: 'Luật Thuế TNDN; Thông tư 96/2015/TT-BTC; Nghị định 72/2024/NĐ-CP',
          ruleConfigJson: JSON.stringify({ standardVat: 10, reducedVat: 8, standardCit: 20, cashLimitVnd: 20000000 }),
          formulaDescription: 'GTGT phải nộp = Max(0, Doanh thu × Thuế suất GTGT - GTGT đầu vào được khấu trừ); TNDN phải nộp = Max(0, Doanh thu - Chi phí được trừ hợp lệ) × 20%',
          isActive: true,
        },
        {
          ruleCode: 'RULE_HKD_TT40_APPENDIX1_V2',
          ruleVersion: 'v2.1-TT40',
          taxCategory: 'HKD_TT40',
          audience: 'HKD',
          title: 'Quy tắc tính Thuế GTGT & TNCN Hộ kinh doanh theo Phụ lục I Thông tư 40/2021/TT-BTC',
          effectiveFrom: '2021-08-01',
          effectiveTo: null,
          legalBasis: 'Thông tư 40/2021/TT-BTC ngày 01/06/2021 (Điều 4, Điều 10 & Phụ lục I)',
          ruleConfigJson: JSON.stringify({ exemptThresholdVnd: 100000000 }),
          formulaDescription: 'Nếu Doanh thu năm ≤ 100.000.000 đ -> Thuế = 0 đ. Nếu > 100.000.000 đ -> Thuế = Doanh thu × (Tỷ lệ % GTGT + Tỷ lệ % TNCN theo nhóm ngành)',
          isActive: true,
        },
        {
          ruleCode: 'RULE_LATE_003_PIT_954_V1',
          ruleVersion: 'v1.5-TNCN-LQLT38',
          taxCategory: 'LATE_PAYMENT_PIT',
          audience: 'INDIVIDUAL',
          title: 'Quy tắc tính Thuế TNCN Lũy tiến 7 bậc, Khấu trừ vãng lai 10%, Chuyển nhượng BĐS 2% & Tiền chậm nộp 0.03%/ngày',
          effectiveFrom: '2020-07-01',
          effectiveTo: null,
          legalBasis: 'Thông tư 111/2013/TT-BTC (Điều 7, Điều 25); Nghị quyết 954/2020/UBTVQH14; Khoản 2 Điều 59 Luật Quản lý thuế 38/2019/QH14',
          ruleConfigJson: JSON.stringify({
            dailyInterestRate: 0.0003,
            personalDeductionVnd: 11000000,
            dependentDeductionVnd: 4400000,
            brackets: [5, 10, 15, 20, 25, 30, 35],
          }),
          formulaDescription: 'Thuế TNCN tiền lương = Biểu lũy tiến 7 bậc trên Thu nhập tính thuế; Thu nhập vãng lai ≥ 2 triệu = 10%; Chậm nộp = Số thuế × 0.03% × Số ngày',
          isActive: true,
        },
        {
          ruleCode: 'RULE_FCT_TT103_SCT_V1',
          ruleVersion: 'v1.2-TT103',
          taxCategory: 'FCT_SCT',
          audience: 'SME',
          title: 'Quy tắc tính Thuế Nhà thầu nước ngoài (FCT Gross/Net - Thông tư 103/2014/TT-BTC) & Thuế Tiêu thụ đặc biệt',
          effectiveFrom: '2014-10-01',
          effectiveTo: null,
          legalBasis: 'Điều 12 & Điều 13 Thông tư 103/2014/TT-BTC; Điều 6 Luật Thuế Tiêu thụ đặc biệt',
          ruleConfigJson: JSON.stringify({}),
          formulaDescription: 'Hợp đồng NET: DT tính thuế TNDN = DT Net / (1 - %TNDN); DT tính thuế GTGT = (DT Net + Thuế TNDN) / (1 - %GTGT).',
          isActive: true,
        },
      ]);
    }

    // 8. Seed CALL CENTER TICKETS & CONTEXT CARDS (Chỉ nạp phiếu mẫu khi DEMO_MODE=true)
    if (demoMode) {
      const existingTickets = await db.select().from(callCenterTickets);
      if (existingTickets.length < 3) {
        await db
          .insert(callCenterTickets)
          .values({
            ticketCode: 'TCK-2026-8803',
            createdByEmail: 'canhan@hienvinhtax.vn',
            createdByUid: 'hv-user-ind-07',
            customerName: 'Hoàng Thanh Tùng (Cá nhân nộp thuế TNCN)',
            customerTaxCode: '8456789123',
            customerPhone: '0938112233',
            audience: 'INDIVIDUAL',
            transactionDate: '2026-12-01',
            routingTier: 'TIER_1_AGENT',
            priority: 'HIGH',
            status: 'QUEUED',
            subject: 'Hướng dẫn lập hồ sơ hoàn thuế TNCN mẫu 02/QTT-TNCN trên eTax Mobile khi có thu nhập từ 2 nơi',
            contextCardJson: JSON.stringify({
              cardId: 'CTX-IND-8803',
              audience: 'INDIVIDUAL',
              transactionDate: '2026-12-01',
              maskedQuestion: 'Cá nhân [DON_VI_DA_CHE_1] (MST [MST_DA_CHE_2]) có lương tại công ty chính 30 triệu/tháng (1 người phụ thuộc) và thu nhập vãng lai bên ngoài 60 triệu/năm đã khấu trừ 10% thì tự quyết toán hoàn thuế trên eTax Mobile thế nào?',
              triageCollected: {
                ind_income_sources: 'Có thu nhập từ 2 nơi trở lên trong năm dương lịch',
                ind_residency: 'Cá nhân cư trú (có mặt tại VN ≥ 183 ngày/năm)',
              },
              detectedRiskReasons: [
                'Cần đối chiếu đầy đủ Chứng từ khấu trừ thuế TNCN điện tử của đơn vị chi trả vãng lai trước khi gửi tờ khai 02/QTT-TNCN',
              ],
              citedLegalCodes: [
                'TT111-2013-D7-NQ954-TNCN',
                'TT111-2013-D25-KHAU-TRU-10PT',
                'LQLT38-2019-D44-QUYET-TOAN-TNCN',
              ],
              recommendedRoutingTier: 'TIER_1_AGENT',
              taxCalculationSummary: 'Thuế TNCN tiền lương hàng tháng: 1.050.000 VNĐ + Thuế khấu trừ vãng lai 10%: 6.000.000 VNĐ',
            }),
            agentNotes: 'Đã tiếp nhận Context Card từ AI Orchestrator cho khách hàng Cá nhân nộp thuế TNCN.',
            expertResolution: null,
            voipProvider: 'STRINGEE_ADAPTER',
            qualityScore: 5,
          })
          .onConflictDoNothing();
      }
    }

    isSeededInMemoryFlag = true;
  } catch (error) {
    console.error('Database seed check failed:', error);
    throw new Error('Failed to initialize database seed data.', { cause: error });
  }
}

export async function findUserByEmail(email: string) {
  try {
    const rows = await db.select().from(users).where(eq(users.email, email));
    return rows[0] || null;
  } catch (error) {
    console.error('Database query failed in findUserByEmail:', error);
    throw new Error('Không thể truy vấn thông tin tài khoản người dùng.', { cause: error });
  }
}

export async function upsertFirebaseUser(
  uid: string,
  email: string,
  displayName: string,
  selectedRole: 'SME_USER' | 'HKD_USER' | 'INDIVIDUAL_USER' = 'SME_USER'
) {
  try {
    const existing = await findUserByEmail(email);
    if (existing) {
      return existing;
    }

    const audienceLock =
      selectedRole === 'HKD_USER'
        ? 'HKD'
        : selectedRole === 'INDIVIDUAL_USER'
        ? 'INDIVIDUAL'
        : 'SME';

    const orgName =
      audienceLock === 'HKD'
        ? 'Hộ kinh doanh'
        : audienceLock === 'INDIVIDUAL'
        ? 'Cá nhân nộp thuế'
        : 'Doanh nghiệp vừa và nhỏ';

    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        fullName: displayName || email.split('@')[0],
        passwordHash: hashPasswordScrypt('FirebaseOAuthUser@2026'),
        role: selectedRole,
        audienceLock,
        organizationName: orgName,
        taxCode: '',
        allowedVaults: JSON.stringify([1, 4]),
      })
      .onConflictDoUpdate({
        target: users.email,
        set: { fullName: displayName || email },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database query failed in upsertFirebaseUser:', error);
    throw new Error('Không thể đồng bộ tài khoản Google vào hệ thống.', { cause: error });
  }
}

export async function getAuditLogsList() {
  try {
    return await db.select().from(auditLogs).orderBy(desc(auditLogs.id));
  } catch (error) {
    console.error('Database query failed in getAuditLogsList:', error);
    throw new Error('Không thể tải nhật ký Audit Trail.', { cause: error });
  }
}
