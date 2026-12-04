// server.ts
import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { eq, desc } from 'drizzle-orm';
import { db } from './src/db/index.ts';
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
} from './src/db/schema.ts';
import {
  ensureDatabaseSeeded,
  findUserByEmail,
  upsertFirebaseUser,
  hashPasswordScrypt,
  enforceHardNamespaceIsolation,
  AuthenticatedSessionUser,
  getAuditLogsList,
  getVietnameseAudienceName,
  isDemoModeEnabled,
} from './src/db/seedAndRepository.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { maskVietnamesePii } from './src/services/piiMasker.ts';
import {
  executeDeterministicTaxCalculation,
  getTodayHoChiMinhDate,
  runTaxEngineUnitTests,
  TaxCalculationInput,
} from './src/services/taxCalculationEngine.ts';
import {
  evaluateDiagnosticTriage,
  filterRelevantCitations,
  generateSynthesizedTaxAdvice,
  RetrievedCitation,
  StateMachineStepLog,
  ContextCardPayload,
} from './src/services/aiOrchestrator.ts';
import {
  checkServerEntitlement,
  ensureMonetizationSeeded,
  getMonthlyUsageInfo,
  getOrEvaluateUserSubscription,
  incrementAiQueryUsage,
  incrementPriorityTicketsUsage,
} from './src/services/entitlementService.ts';
import { createBillingAndAdsRouter } from './src/routes/billingAndAdsRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '5mb' }));

const SESSION_SECRET =
  process.env.SESSION_SECRET || 'hienvinh_tax_platform_session_secret_2026_v1';
const activeSessions = new Map<string, { user: AuthenticatedSessionUser; expiresAt: number }>();
const revokedTokens = new Set<string>();

function toSessionUser(userRow: typeof users.$inferSelect): AuthenticatedSessionUser {
  let allowedVaults: number[] = [1, 4];
  try {
    allowedVaults = JSON.parse(userRow.allowedVaults);
  } catch {
    allowedVaults = [1, 4];
  }

  return {
    id: userRow.id,
    uid: userRow.uid,
    email: userRow.email,
    fullName: userRow.fullName,
    role: userRow.role as AuthenticatedSessionUser['role'],
    audienceLock: userRow.audienceLock as AuthenticatedSessionUser['audienceLock'],
    organizationName: userRow.organizationName,
    taxCode: userRow.taxCode,
    allowedVaults,
  };
}

function issueSessionToken(userRow: typeof users.$inferSelect): {
  token: string;
  sessionUser: AuthenticatedSessionUser;
} {
  const sessionUser = toSessionUser(userRow);
  const expiresAt = Date.now() + 12 * 60 * 60 * 1000;
  const payloadObj = {
    uid: sessionUser.uid,
    email: sessionUser.email,
    role: sessionUser.role,
    exp: expiresAt,
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf-8').toString('base64url');
  const hmac = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('hex');
  const token = `hv_jwt_${payloadB64}.${hmac}`;

  activeSessions.set(token, {
    user: sessionUser,
    expiresAt,
  });

  return { token, sessionUser };
}

interface AuthenticatedRequest extends Request {
  sessionUser?: AuthenticatedSessionUser;
}

const requireAuthMiddleware = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    await ensureDatabaseSeeded();
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Yêu cầu đăng nhập xác thực tài khoản trước khi truy cập hệ thống.',
        code: 'SESSION_EXPIRED',
      });
    }

    const token = authHeader.split('Bearer ')[1].trim();
    if (!token || revokedTokens.has(token)) {
      activeSessions.delete(token);
      return res.status(401).json({
        error: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
        code: 'SESSION_EXPIRED',
      });
    }

    let sessionRecord = activeSessions.get(token);

    if (!sessionRecord && token.startsWith('hv_jwt_') && token.includes('.')) {
      const rawPart = token.slice('hv_jwt_'.length);
      const [payloadB64, signature] = rawPart.split('.');
      if (payloadB64 && signature) {
        const expectedHmac = crypto
          .createHmac('sha256', SESSION_SECRET)
          .update(payloadB64)
          .digest('hex');
        if (signature === expectedHmac) {
          try {
            const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
            if (parsed && typeof parsed.exp === 'number' && parsed.exp > Date.now() && parsed.email) {
              const userRow = await findUserByEmail(String(parsed.email));
              if (userRow) {
                sessionRecord = {
                  user: toSessionUser(userRow),
                  expiresAt: parsed.exp,
                };
                activeSessions.set(token, sessionRecord);
              }
            }
          } catch {
            // token payload malformed
          }
        }
      }
    }

    if (!sessionRecord || sessionRecord.expiresAt < Date.now()) {
      activeSessions.delete(token);
      return res.status(401).json({
        error: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
        code: 'SESSION_EXPIRED',
      });
    }

    req.sessionUser = sessionRecord.user;
    next();
  } catch (error: any) {
    console.error('Auth middleware error:', error);
    return res.status(500).json({ error: 'Lỗi kiểm tra xác thực hệ thống.' });
  }
};

const optionalAuthMiddleware = async (
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split('Bearer ')[1].trim();
      if (token && !revokedTokens.has(token)) {
        let sessionRecord = activeSessions.get(token);
        if (!sessionRecord && token.startsWith('hv_jwt_') && token.includes('.')) {
          const rawPart = token.slice('hv_jwt_'.length);
          const [payloadB64, signature] = rawPart.split('.');
          if (payloadB64 && signature) {
            const expectedHmac = crypto
              .createHmac('sha256', SESSION_SECRET)
              .update(payloadB64)
              .digest('hex');
            if (signature === expectedHmac) {
              try {
                const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
                if (parsed && typeof parsed.exp === 'number' && parsed.exp > Date.now() && parsed.email) {
                  const userRow = await findUserByEmail(String(parsed.email));
                  if (userRow) {
                    sessionRecord = { user: toSessionUser(userRow), expiresAt: parsed.exp };
                    activeSessions.set(token, sessionRecord);
                  }
                }
              } catch {
                // ignore malformed token for optional auth
              }
            }
          }
        }
        if (sessionRecord && sessionRecord.expiresAt >= Date.now()) {
          req.sessionUser = sessionRecord.user;
        }
      }
    }
  } catch {
    // ignore optional auth errors
  }
  next();
};

type UserRoleType = AuthenticatedSessionUser['role'];

const ALL_AUTHENTICATED_ROLES: UserRoleType[] = [
  'SME_USER',
  'HKD_USER',
  'INDIVIDUAL_USER',
  'AGENT',
  'EDITOR',
  'EXPERT',
  'ADMIN',
];

const requireRole = (allowedRoles: UserRoleType[]) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const user = req.sessionUser;
    if (!user) {
      return res.status(401).json({
        error: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
        code: 'SESSION_EXPIRED',
      });
    }
    if (!allowedRoles.includes(user.role)) {
      return res.status(403).json({
        error: 'Tài khoản của bạn không có quyền thực hiện thao tác hoặc truy cập mục này.',
      });
    }
    next();
  };
};

// ============================================================================
// 1. IAM & AUTHENTICATION ENDPOINTS (/api/v1/auth/*)
// ============================================================================

app.get('/api/v1/auth/role-directory', async (_req: Request, res: Response) => {
  try {
    if (!isDemoModeEnabled()) {
      return res.status(404).json({
        error: 'Danh mục tài khoản mẫu không khả dụng khi chế độ thử nghiệm đang tắt.',
      });
    }
    await ensureDatabaseSeeded();
    const allUsers = await db.select().from(users).orderBy(users.id);
    const directory = allUsers.map((u) => ({
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      audienceLock: u.audienceLock,
      organizationName: u.organizationName,
      taxCode: u.taxCode,
      allowedVaults: JSON.parse(u.allowedVaults || '[1,4]'),
    }));
    res.json({ accounts: directory });
  } catch (error: any) {
    console.error('Failed to fetch role directory:', error);
    res.status(500).json({ error: 'Không thể tải danh mục vai trò hệ thống.' });
  }
});

app.post('/api/v1/auth/login', async (req: Request, res: Response) => {
  try {
    await ensureDatabaseSeeded();
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ Email và Mật khẩu.' });
    }

    const userRow = await findUserByEmail(String(email).trim().toLowerCase());
    if (!userRow) {
      return res.status(401).json({ error: 'Tài khoản không tồn tại trong hệ thống.' });
    }

    const inputHash = hashPasswordScrypt(String(password));
    if (inputHash !== userRow.passwordHash) {
      return res.status(401).json({ error: 'Mật khẩu không chính xác.' });
    }

    const { token, sessionUser } = issueSessionToken(userRow);
    res.json({ token, user: sessionUser });
  } catch (error: any) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Lỗi xử lý đăng nhập.' });
  }
});

app.post('/api/v1/auth/firebase-login', async (req: Request, res: Response) => {
  try {
    await ensureDatabaseSeeded();
    const { idToken, preferredRole } = req.body || {};
    if (!idToken) {
      return res.status(400).json({ error: 'Không nhận được thông tin xác thực từ Google.' });
    }

    const decoded = await adminAuth.verifyIdToken(String(idToken));
    const normalizedEmail = (decoded.email || `${decoded.uid}@google-auth.vn`)
      .trim()
      .toLowerCase();

    const existingUser = await findUserByEmail(normalizedEmail);
    if (existingUser) {
      const { token, sessionUser } = issueSessionToken(existingUser);
      return res.json({ token, user: sessionUser, isNewUser: false });
    }

    const validRoles = ['SME_USER', 'HKD_USER', 'INDIVIDUAL_USER'] as const;
    if (!preferredRole || !validRoles.includes(preferredRole)) {
      return res.json({
        requiresRoleSelection: true,
        profile: {
          email: normalizedEmail,
          fullName: decoded.name || decoded.email || 'Người dùng Google',
        },
      });
    }

    const userRow = await upsertFirebaseUser(
      decoded.uid,
      normalizedEmail,
      decoded.name || decoded.email || 'Người dùng Google',
      preferredRole
    );

    const { token, sessionUser } = issueSessionToken(userRow);
    res.json({ token, user: sessionUser, isNewUser: true });
  } catch (error: any) {
    console.error('Firebase token verification error:', error);
    res.status(401).json({ error: 'Không thể xác thực tài khoản Google. Vui lòng thử lại.' });
  }
});

app.get(
  '/api/v1/auth/me',
  requireAuthMiddleware,
  requireRole(ALL_AUTHENTICATED_ROLES),
  (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.sessionUser });
  }
);

app.post(
  '/api/v1/auth/logout',
  requireAuthMiddleware,
  requireRole(ALL_AUTHENTICATED_ROLES),
  (req: AuthenticatedRequest, res: Response) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split('Bearer ')[1].trim();
      activeSessions.delete(token);
      revokedTokens.add(token);
    }
    res.json({ success: true });
  }
);

// ============================================================================
// 2. 4-VAULT KNOWLEDGE MANAGEMENT & HARD NAMESPACE ISOLATION (/api/v1/knowledge/*)
// ============================================================================

app.get(
  '/api/v1/knowledge/vaults',
  requireAuthMiddleware,
  requireRole(ALL_AUTHENTICATED_ROLES),
  async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.sessionUser!;
    const requestedVault = Number(req.query.vault || 4) as 1 | 2 | 3 | 4;
    const requestedAudience =
      (req.query.audience as 'SME' | 'HKD' | 'INDIVIDUAL' | undefined) || undefined;
    const searchQuery = String(req.query.q || '').trim().toLowerCase();

    const isolation = enforceHardNamespaceIsolation(user, requestedVault, requestedAudience);
    if (!isolation.allowed) {
      await db.insert(auditLogs).values({
        auditCode: `AUD-SEC-${Date.now()}`,
        userEmail: user.email,
        userRole: user.role,
        audienceContext: user.audienceLock,
        transactionDate: getTodayHoChiMinhDate(),
        actionType: 'NAMESPACE_BLOCK',
        rawInputMasked: `Yêu cầu truy cập trái phép Kho ${requestedVault} (Ngữ cảnh yêu cầu: ${requestedAudience || 'Mặc định'})`,
        piiMaskedCount: 0,
        citedLegalNodes: '[]',
        citedHandbookVersion: 'N/A',
        taxRuleVersionUsed: 'N/A',
        guardrailDecision: 'BLOCKED_NAMESPACE',
        finalResponseSummary: isolation.reason || 'Chặn bởi Hard Namespace Isolation Guard',
        approvedBy: 'IAM_SECURITY_GATE',
      });

      return res.status(403).json({
        error: isolation.reason,
        code: 'HARD_NAMESPACE_ISOLATION_BLOCKED',
      });
    }

    const effAudience = isolation.enforcedAudience;

    if (requestedVault === 1) {
      let rows = await db.select().from(vault1LegalNodes).orderBy(vault1LegalNodes.id);
      if (effAudience === 'SME' || effAudience === 'HKD' || effAudience === 'INDIVIDUAL') {
        rows = rows.filter((r) => r.audienceScope === effAudience || r.audienceScope === 'BOTH');
      }
      if (searchQuery) {
        rows = rows.filter(
          (r) =>
            r.title.toLowerCase().includes(searchQuery) ||
            r.docNumber.toLowerCase().includes(searchQuery) ||
            r.content.toLowerCase().includes(searchQuery)
        );
      }
      const edges = await db.select().from(legalDependencyEdges);
      return res.json({ vault: 1, enforcedAudience: effAudience, items: rows, edges });
    }

    if (requestedVault === 2) {
      let rows = await db.select().from(vault2ExpertDocs).orderBy(vault2ExpertDocs.id);
      if (effAudience === 'SME' || effAudience === 'HKD' || effAudience === 'INDIVIDUAL') {
        rows = rows.filter((r) => r.audienceScope === effAudience || r.audienceScope === 'BOTH');
      }
      if (searchQuery) {
        rows = rows.filter(
          (r) =>
            r.title.toLowerCase().includes(searchQuery) ||
            r.detailedGuidance.toLowerCase().includes(searchQuery)
        );
      }
      return res.json({ vault: 2, enforcedAudience: effAudience, items: rows });
    }

    if (requestedVault === 3) {
      let rows = await db.select().from(vault3QaCallHistory).orderBy(vault3QaCallHistory.id);
      if (effAudience === 'SME' || effAudience === 'HKD' || effAudience === 'INDIVIDUAL') {
        rows = rows.filter((r) => r.audienceScope === effAudience);
      }
      if (searchQuery) {
        rows = rows.filter(
          (r) =>
            r.topicTag.toLowerCase().includes(searchQuery) ||
            r.anonymizedQuestion.toLowerCase().includes(searchQuery)
        );
      }
      return res.json({ vault: 3, enforcedAudience: effAudience, items: rows });
    }

    let rows = await db.select().from(vault4Handbooks).orderBy(vault4Handbooks.id);
    if (effAudience === 'SME' || effAudience === 'HKD' || effAudience === 'INDIVIDUAL') {
      rows = rows.filter((r) => r.audience === effAudience);
    }
    if (
      user.role === 'SME_USER' ||
      user.role === 'HKD_USER' ||
      user.role === 'INDIVIDUAL_USER'
    ) {
      rows = rows.filter((r) => r.publishStatus === 'PUBLISHED' || r.publishStatus === 'NEEDS_REVIEW');
    }
    if (searchQuery) {
      rows = rows.filter(
        (r) =>
          r.title.toLowerCase().includes(searchQuery) ||
          r.summary.toLowerCase().includes(searchQuery) ||
          r.stepByStepGuide.toLowerCase().includes(searchQuery)
      );
    }
    return res.json({ vault: 4, enforcedAudience: effAudience, items: rows });
  } catch (error: any) {
    console.error('Vault query error:', error);
    res.status(500).json({ error: 'Không thể truy vấn kho dữ liệu.' });
  }
});

// ============================================================================
// 3. LEGAL DEPENDENCY GRAPH CASCADE (/api/v1/legal-graph/*)
// ============================================================================

app.post(
  '/api/v1/legal-graph/trigger-change',
  requireAuthMiddleware,
  requireRole(['EDITOR', 'EXPERT', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.sessionUser!;

      const {
        newDocNumber,
        newDocTitle,
        targetNodeCode,
        relationType,
        effectiveDate,
        changeSummary,
      } = req.body || {};

      if (!newDocNumber || !targetNodeCode || !relationType) {
        return res.status(400).json({ error: 'Thiếu thông tin văn bản mới hoặc điều khoản bị tác động.' });
      }

      const targetRows = await db
        .select()
        .from(vault1LegalNodes)
        .where(eq(vault1LegalNodes.nodeCode, String(targetNodeCode)));
      const targetNode = targetRows[0];
      if (!targetNode) {
        return res.status(404).json({ error: 'Không tìm thấy điều khoản pháp lý gốc cần cập nhật.' });
      }

      const newNodeCode = `NEW-${Date.now().toString().slice(-5)}`;
      await db.insert(vault1LegalNodes).values({
        nodeCode: newNodeCode,
        docNumber: String(newDocNumber),
        docTitle: String(newDocTitle || `Văn bản sửa đổi, bổ sung ${targetNode.docNumber}`),
        docType: 'LUAT',
        issuingBody: 'Quốc hội / Chính phủ',
        levelType: 'ARTICLE',
        chapterRef: 'Chương sửa đổi, bổ sung',
        articleRef: 'Điều khoản chuyển tiếp & hiệu lực',
        clauseRef: 'Khoản 1',
        pointRef: 'Điểm a',
        title: String(changeSummary || `Sửa đổi, thay thế quy định tại ${targetNode.docNumber}`),
        content: String(changeSummary || `Văn bản mới ${newDocNumber} sửa đổi hiệu lực của ${targetNode.nodeCode}.`),
        issuedDate: String(effectiveDate || '2026-12-01'),
        effectiveFrom: String(effectiveDate || '2026-12-01'),
        effectiveTo: null,
        audienceScope: targetNode.audienceScope,
        geographicScope: 'TOAN_QUOC',
        status: 'ACTIVE',
      });

      const newStatusForOldNode =
        relationType === 'REPLACES' || relationType === 'SUPERSEDES' ? 'EXPIRED' : 'AMENDED';
      await db
        .update(vault1LegalNodes)
        .set({
          status: newStatusForOldNode,
          effectiveTo: String(effectiveDate || '2026-12-01'),
        })
        .where(eq(vault1LegalNodes.nodeCode, String(targetNodeCode)));

      await db.insert(legalDependencyEdges).values({
        sourceNodeCode: newNodeCode,
        targetNodeCode: String(targetNodeCode),
        relationType: String(relationType),
        description: String(changeSummary || `${newDocNumber} (${relationType}) -> ${targetNodeCode}`),
        effectiveDate: String(effectiveDate || '2026-12-01'),
      });

      const allHandbooks = await db.select().from(vault4Handbooks);
      const affectedHandbooks: string[] = [];

      for (const hb of allHandbooks) {
        const linkedNodes: string[] = JSON.parse(hb.legalNodeCodes || '[]');
        if (linkedNodes.includes(String(targetNodeCode))) {
          affectedHandbooks.push(`${hb.handbookCode}: ${hb.title}`);
          await db
            .update(vault4Handbooks)
            .set({
              publishStatus: 'NEEDS_REVIEW',
              reviewReason: `CẢNH BÁO TỰ ĐỘNG TỪ ĐỒ THỊ PHÁP LÝ: Văn bản căn cứ [${targetNode.docNumber} - ${targetNodeCode}] đã chuyển trạng thái ${newStatusForOldNode} bởi văn bản mới [${newDocNumber}] (Hiệu lực: ${effectiveDate}). Yêu cầu Biên tập viên & Chuyên gia rà soát trước khi áp dụng.`,
            })
            .where(eq(vault4Handbooks.id, hb.id));
        }
      }

      const allQa = await db.select().from(vault3QaCallHistory);
      const affectedQa: string[] = [];
      for (const qa of allQa) {
        const linkedNodes: string[] = JSON.parse(qa.legalNodeCodes || '[]');
        if (linkedNodes.includes(String(targetNodeCode))) {
          affectedQa.push(qa.recordCode);
          await db
            .update(vault3QaCallHistory)
            .set({ reviewStatus: 'NEEDS_REVIEW' })
            .where(eq(vault3QaCallHistory.id, qa.id));
        }
      }

      await db.insert(auditLogs).values({
        auditCode: `AUD-GRAPH-${Date.now()}`,
        userEmail: user.email,
        userRole: user.role,
        audienceContext: targetNode.audienceScope,
        transactionDate: String(effectiveDate || '2026-12-01'),
        actionType: 'LEGAL_GRAPH_CASCADE',
        rawInputMasked: `Cập nhật văn bản ${newDocNumber} (${relationType}) tác động lên ${targetNodeCode}`,
        piiMaskedCount: 0,
        citedLegalNodes: JSON.stringify([newNodeCode, targetNodeCode]),
        citedHandbookVersion: affectedHandbooks.join('; ') || 'None',
        taxRuleVersionUsed: 'N/A',
        guardrailDecision: 'SAFE_ANSWER',
        finalResponseSummary: `Đã tự động đánh dấu NEEDS_REVIEW cho ${affectedHandbooks.length} bài Cẩm nang (Kho 4) và ${affectedQa.length} bản ghi Q&A (Kho 3).`,
        approvedBy: user.fullName,
      });

      res.json({
        success: true,
        newNodeCode,
        updatedTargetNode: targetNodeCode,
        newTargetStatus: newStatusForOldNode,
        affectedHandbooks,
        affectedQaRecords: affectedQa,
      });
    } catch (error: any) {
      console.error('Legal graph cascade error:', error);
      res.status(500).json({ error: 'Lỗi xử lý lan truyền Đồ thị Hiệu lực Pháp lý.' });
    }
  }
);

// ============================================================================
// 4. DETERMINISTIC TAX CALCULATION ENGINE (/api/v1/tax/*)
// ============================================================================

app.get(
  '/api/v1/tax/rules',
  requireAuthMiddleware,
  requireRole(ALL_AUTHENTICATED_ROLES),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const rules = await db.select().from(taxRules).orderBy(taxRules.id);
      res.json({ rules });
    } catch (error: any) {
      res.status(500).json({ error: 'Không thể tải bảng quy tắc tính thuế.' });
    }
  }
);

app.post(
  '/api/v1/tax/calculate',
  requireAuthMiddleware,
  requireRole(ALL_AUTHENTICATED_ROLES),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.sessionUser!;
      const input = req.body as TaxCalculationInput;

      const enforcedAudience: 'SME' | 'HKD' | 'INDIVIDUAL' =
        user.audienceLock === 'SME'
          ? 'SME'
          : user.audienceLock === 'HKD'
          ? 'HKD'
          : user.audienceLock === 'INDIVIDUAL'
          ? 'INDIVIDUAL'
          : input.audience || 'SME';

      const result = executeDeterministicTaxCalculation({
        ...input,
        audience: enforcedAudience,
      });

      await db.insert(auditLogs).values({
        auditCode: `AUD-TAX-${Date.now()}`,
        userEmail: user.email,
        userRole: user.role,
        audienceContext: enforcedAudience,
        transactionDate: result.transactionDate,
        actionType: 'TAX_CALCULATION',
        rawInputMasked: `Tính thuế xác định [${result.category}] cho đối tượng ${getVietnameseAudienceName(
          enforcedAudience
        )} tại ngày giao dịch ${result.transactionDate}`,
        piiMaskedCount: 0,
        citedLegalNodes: JSON.stringify(result.legalBasis),
        citedHandbookVersion: 'N/A (Deterministic Engine Direct)',
        taxRuleVersionUsed: `${result.ruleCodeUsed} (${result.ruleVersionUsed})`,
        taxCalculationResultJson: JSON.stringify({
          totalTaxPayableVnd: result.totalTaxPayableVnd,
          checksum: result.deterministicChecksum,
        }),
        guardrailDecision: 'SAFE_ANSWER',
        finalResponseSummary: `Tổng số thuế tính xác định: ${result.totalTaxPayableVnd.toLocaleString('vi-VN')} VNĐ`,
        approvedBy: 'DETERMINISTIC_TAX_ENGINE',
      });

      res.json({ calculation: result });
    } catch (error: any) {
      console.error('Tax calculation error:', error);
      res.status(500).json({ error: 'Lỗi thực thi phép tính tại Tax Calculation Engine.' });
    }
  }
);

app.post(
  '/api/v1/tax/unit-tests',
  requireAuthMiddleware,
  requireRole(ALL_AUTHENTICATED_ROLES),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const report = runTaxEngineUnitTests();
      res.json(report);
    } catch (error: any) {
      res.status(500).json({ error: 'Không thể chạy bộ Unit Test của Tax Engine.' });
    }
  }
);

// ============================================================================
// 5. AI ORCHESTRATOR STATE MACHINE (/api/v1/ai/consult)
// ============================================================================

app.post(
  '/api/v1/ai/consult',
  requireAuthMiddleware,
  requireRole(ALL_AUTHENTICATED_ROLES),
  async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.sessionUser!;
    const {
      question,
      requestedAudience,
      transactionDate,
      triageAnswers,
      optionalTaxParams,
    } = req.body || {};

    if (!question || !String(question).trim()) {
      return res.status(400).json({ error: 'Vui lòng nhập câu hỏi hoặc tình huống thuế cần tư vấn.' });
    }

    // Kiểm tra hạn mức hỏi đáp thuế theo gói dịch vụ phía máy chủ (chặn bằng 403 ENTITLEMENT_REQUIRED)
    const aiEntitlement = await checkServerEntitlement(user, 'AI_QUOTA');
    if (!aiEntitlement.allowed) {
      return res.status(403).json(aiEntitlement.body);
    }

    const stateMachineLogs: StateMachineStepLog[] = [];

    // STEP 1: Profile & Temporal Router
    const step1Start = Date.now();
    const audienceLocked: 'SME' | 'HKD' | 'INDIVIDUAL' =
      user.audienceLock === 'SME'
        ? 'SME'
        : user.audienceLock === 'HKD'
        ? 'HKD'
        : user.audienceLock === 'INDIVIDUAL'
        ? 'INDIVIDUAL'
        : requestedAudience === 'HKD'
        ? 'HKD'
        : requestedAudience === 'INDIVIDUAL'
        ? 'INDIVIDUAL'
        : 'SME';

    if (
      user.audienceLock !== 'ALL' &&
      requestedAudience &&
      requestedAudience !== user.audienceLock
    ) {
      return res.status(403).json({
        error: `CÁCH LY CỨNG NGỮ CẢNH PHÁP LÝ: Tài khoản của bạn đang khóa ở ngữ cảnh "${getVietnameseAudienceName(
          user.audienceLock
        )}", hệ thống chặn việc chuyển sang ngữ cảnh "${getVietnameseAudienceName(
          requestedAudience
        )}".`,
      });
    }

    const txDate = String(transactionDate || getTodayHoChiMinhDate());
    stateMachineLogs.push({
      stepOrder: 1,
      stateName: 'Kiểm tra đối tượng và ngày giao dịch',
      status: 'COMPLETED',
      detail: `Đã áp dụng đối tượng "${getVietnameseAudienceName(
        audienceLocked
      )}" và ngày giao dịch ${txDate}.`,
      durationMs: Date.now() - step1Start + 4,
    });

    // STEP 2: PII Masking Filter
    const step2Start = Date.now();
    const piiReport = maskVietnamesePii(String(question));
    stateMachineLogs.push({
      stepOrder: 2,
      stateName: 'Đã ẩn thông tin cá nhân',
      status: 'COMPLETED',
      detail:
        piiReport.maskedCount > 0
          ? `Đã phát hiện và ẩn ${piiReport.maskedCount} thông tin cá nhân (mã số thuế, số điện thoại, email, tên đơn vị) trước khi phân tích.`
          : 'Không phát hiện thông tin cá nhân nhạy cảm trong câu hỏi.',
      durationMs: Date.now() - step2Start + 3,
    });

    // STEP 3: Diagnostic Triage
    const step3Start = Date.now();
    const triageQuestions = evaluateDiagnosticTriage(
      piiReport.maskedText,
      audienceLocked,
      triageAnswers
    );

    if (triageQuestions.length > 0) {
      stateMachineLogs.push({
        stepOrder: 3,
        stateName: 'Cần thêm vài thông tin',
        status: 'ACTION_REQUIRED',
        detail: `Thiếu ${triageQuestions.length} thông tin quan trọng. Vui lòng chọn các câu hỏi làm rõ bên dưới.`,
        durationMs: Date.now() - step3Start + 5,
      });

      return res.json({
        stateReached: 'NEEDS_TRIAGE',
        audienceLocked,
        transactionDateVerified: txDate,
        piiMaskingReport: piiReport,
        stateMachineLogs,
        triageQuestions,
        citations: [],
        guardrailStatus: {
          isSafeToConclude: false,
          riskLevel: 'LOW',
          reasons: ['Đang chờ bổ sung dữ kiện tại bước Cần thêm vài thông tin'],
        },
        finalAnswerMarkdown:
          'Để đảm bảo tư vấn đúng quy định pháp luật và tính thuế chính xác, vui lòng chọn các thông tin làm rõ bên dưới:',
        modelTelemetry: {
          provider: 'Bước làm rõ thông tin',
          modelAlias: 'Kiểm tra dữ kiện đầu vào',
          latencyMs: 12,
          piiProtected: true,
        },
      });
    }

    stateMachineLogs.push({
      stepOrder: 3,
      stateName: 'Cần thêm vài thông tin',
      status: 'COMPLETED',
      detail: 'Đã đủ dữ kiện đầu vào để tiến hành tra cứu kho tri thức và đối chiếu pháp lý.',
      durationMs: Date.now() - step3Start + 3,
    });

    // STEP 4: Tiered Hybrid Retrieval
    const step4Start = Date.now();
    const allHandbooks = await db.select().from(vault4Handbooks);
    const matchingHandbooks = allHandbooks.filter((hb) => hb.audience === audienceLocked);

    const allLegalNodes = await db.select().from(vault1LegalNodes);
    const matchingLegalNodes = allLegalNodes.filter(
      (ln) => ln.audienceScope === audienceLocked || ln.audienceScope === 'BOTH'
    );

    const allCandidateCitations: RetrievedCitation[] = [];

    for (const hb of matchingHandbooks) {
      allCandidateCitations.push({
        sourceVault: 'VAULT_4_HANDBOOK',
        code: hb.handbookCode,
        title: `${hb.title} (${hb.version})`,
        docNumber: hb.handbookCode,
        articleClause: `Chủ đề: ${hb.topicCategory} | Duyệt bởi: ${hb.approverName}`,
        effectiveFrom: hb.approvedAt,
        effectiveTo: null,
        status: hb.publishStatus,
        excerpt: `${hb.summary}\n${hb.stepByStepGuide}`,
      });
    }

    for (const ln of matchingLegalNodes) {
      allCandidateCitations.push({
        sourceVault: 'VAULT_1_LEGAL',
        code: ln.nodeCode,
        title: ln.title,
        docNumber: ln.docNumber,
        articleClause: `${ln.articleRef} - ${ln.clauseRef}`,
        effectiveFrom: ln.effectiveFrom,
        effectiveTo: ln.effectiveTo,
        status: ln.status,
        excerpt: ln.content,
      });
    }

    const isInternalRole = ['AGENT', 'EDITOR', 'EXPERT', 'ADMIN'].includes(user.role);
    if (isInternalRole) {
      const expertDocs = await db.select().from(vault2ExpertDocs);
      for (const ed of expertDocs.filter(
        (d) => d.audienceScope === audienceLocked || d.audienceScope === 'BOTH'
      )) {
        allCandidateCitations.push({
          sourceVault: 'VAULT_2_EXPERT',
          code: ed.docCode,
          title: ed.title,
          docNumber: ed.docCode,
          articleClause: 'Tài liệu chuyên gia nội bộ',
          effectiveFrom: 'Nội bộ',
          effectiveTo: null,
          status: 'INTERNAL_ONLY',
          excerpt: `${ed.detailedGuidance} | Cảnh báo: ${ed.riskWarning}`,
        });
      }
    }

    const citations = filterRelevantCitations(
      allCandidateCitations,
      piiReport.maskedText,
      triageAnswers,
      optionalTaxParams
    );

    let taxOutput = undefined;
    if (optionalTaxParams && optionalTaxParams.category) {
      const cat = optionalTaxParams.category;
      const hasRequiredData =
        (cat === 'SME_VAT_CIT' &&
          typeof optionalTaxParams.smeRevenueExclVat === 'number' &&
          !Number.isNaN(optionalTaxParams.smeRevenueExclVat)) ||
        (cat === 'HKD_TT40' &&
          typeof optionalTaxParams.hkdAnnualRevenue === 'number' &&
          !Number.isNaN(optionalTaxParams.hkdAnnualRevenue) &&
          Boolean(optionalTaxParams.hkdBusinessSector)) ||
        (cat === 'LATE_PAYMENT_PIT' &&
          ((typeof optionalTaxParams.pitGrossMonthlyIncome === 'number' &&
            !Number.isNaN(optionalTaxParams.pitGrossMonthlyIncome)) ||
            (typeof optionalTaxParams.pitFreelanceIncome === 'number' &&
              !Number.isNaN(optionalTaxParams.pitFreelanceIncome)) ||
            (typeof optionalTaxParams.pitRealEstateTransferValue === 'number' &&
              !Number.isNaN(optionalTaxParams.pitRealEstateTransferValue)) ||
            (typeof optionalTaxParams.overdueTaxAmount === 'number' &&
              !Number.isNaN(optionalTaxParams.overdueTaxAmount)))) ||
        (cat === 'FCT_SCT' &&
          ((typeof optionalTaxParams.fctContractValue === 'number' &&
            !Number.isNaN(optionalTaxParams.fctContractValue)) ||
            (typeof optionalTaxParams.sctSellingPriceExclVat === 'number' &&
              !Number.isNaN(optionalTaxParams.sctSellingPriceExclVat))));

      if (hasRequiredData) {
        taxOutput = executeDeterministicTaxCalculation({
          ...(optionalTaxParams as TaxCalculationInput),
          audience: audienceLocked,
          transactionDate: txDate,
        });
      }
    }

    stateMachineLogs.push({
      stepOrder: 4,
      stateName: 'Tra cứu kho tri thức và tính thuế',
      status: 'COMPLETED',
      detail: `Đã đối chiếu ${citations.length} nguồn dữ liệu cho ${getVietnameseAudienceName(
        audienceLocked
      )}${taxOutput ? ` và tính thuế: ${taxOutput.totalTaxPayableVnd.toLocaleString('vi-VN')} đồng` : ''}.`,
      durationMs: Date.now() - step4Start + 8,
    });

    // STEP 5: Legal & Risk Guardrail
    const step5Start = Date.now();
    const guardrailReasons: string[] = [];
    const qLower = piiReport.maskedText.toLowerCase();

    for (const c of citations) {
      if (c.status === 'EXPIRED' || c.status === 'AMENDED') {
        const statusVn = c.status === 'EXPIRED' ? 'Hết hiệu lực' : 'Đã sửa đổi, bổ sung';
        guardrailReasons.push(
          `Văn bản pháp lý [${c.docNumber} - ${c.code}] đang ở trạng thái "${statusVn}".`
        );
      }
      if (c.status === 'NEEDS_REVIEW') {
        guardrailReasons.push(
          `Bài cẩm nang [${c.code}] đang ở trạng thái "Đang rà soát do luật thay đổi".`
        );
      }
      if (c.effectiveFrom && c.effectiveFrom !== 'Nội bộ' && txDate < c.effectiveFrom) {
        guardrailReasons.push(
          `Ngày giao dịch (${txDate}) phát sinh trước ngày có hiệu lực (${c.effectiveFrom}) của [${c.docNumber}].`
        );
      }
    }

    if (
      qLower.includes('thanh tra') ||
      qLower.includes('truy thu') ||
      qLower.includes('ấn định thuế') ||
      qLower.includes('thẻ cá nhân') ||
      qLower.includes('hóa đơn bất hợp pháp') ||
      qLower.includes('trùng mã số thuế')
    ) {
      guardrailReasons.push(
        'Tình huống thuộc nhóm rủi ro thanh tra/kiểm tra thuế cao, cần Chuyên gia thuế thẩm định hồ sơ chứng từ thực tế.'
      );
    }

    const isHighRisk = guardrailReasons.length > 0;

    stateMachineLogs.push({
      stepOrder: 5,
      stateName: 'Cảnh báo rủi ro',
      status: isHighRisk ? 'WARNING' : 'COMPLETED',
      detail: isHighRisk
        ? `Phát hiện ${guardrailReasons.length} cảnh báo rủi ro → Đã tạo sẵn Tóm tắt gửi chuyên gia.`
        : 'Tất cả văn bản trích dẫn đều đang có hiệu lực hợp lệ tại ngày giao dịch.',
      durationMs: Date.now() - step5Start + 4,
    });

    const aiSynth = await generateSynthesizedTaxAdvice({
      audience: audienceLocked,
      transactionDate: txDate,
      maskedQuestion: piiReport.maskedText,
      triageAnswers,
      citations,
      taxOutput,
      guardrailReasons,
      isHighRisk,
    });

    const contextCardForEscalation: ContextCardPayload = {
      cardId: `CTX-${audienceLocked}-${Date.now().toString().slice(-5)}`,
      audience: audienceLocked,
      transactionDate: txDate,
      maskedQuestion: piiReport.maskedText,
      triageCollected: triageAnswers || {},
      detectedRiskReasons:
        guardrailReasons.length > 0
          ? guardrailReasons
          : ['Khách hàng yêu cầu kết nối trực tiếp Tư vấn viên / Chuyên gia để rà soát chứng từ'],
      citedLegalCodes: citations.map((c) => c.code),
      recommendedRoutingTier: isHighRisk ? 'TIER_2_EXPERT' : 'TIER_1_AGENT',
      taxCalculationSummary: taxOutput
        ? `Tổng thuế: ${taxOutput.totalTaxPayableVnd.toLocaleString('vi-VN')} VNĐ (${taxOutput.ruleVersionUsed})`
        : undefined,
    };

    await db.insert(auditLogs).values({
      auditCode: `AUD-AI-${Date.now()}`,
      userEmail: user.email,
      userRole: user.role,
      audienceContext: audienceLocked,
      transactionDate: txDate,
      actionType: 'AI_CONSULTATION',
      rawInputMasked: piiReport.maskedText,
      piiMaskedCount: piiReport.maskedCount,
      citedLegalNodes: JSON.stringify(citations.map((c) => c.code)),
      citedHandbookVersion:
        citations.find((c) => c.sourceVault === 'VAULT_4_HANDBOOK')?.code || 'N/A',
      taxRuleVersionUsed: taxOutput ? `${taxOutput.ruleCodeUsed} (${taxOutput.ruleVersionUsed})` : 'NONE',
      taxCalculationResultJson: taxOutput ? JSON.stringify(taxOutput) : null,
      guardrailDecision: isHighRisk ? 'ESCALATED_HIGH_RISK' : 'SAFE_ANSWER',
      finalResponseSummary: aiSynth.text.slice(0, 350),
      approvedBy: isHighRisk ? 'PENDING_EXPERT_ESCALATION' : 'LEGAL_GUARDRAIL_AUTO_VERIFIED',
    });

    // Chỉ cộng lượt sử dụng AI khi đã trả lời đầy đủ (không tính câu hỏi làm rõ hoặc lỗi)
    await incrementAiQueryUsage(user);

    res.json({
      stateReached: isHighRisk ? 'GUARDRAIL_ESCALATED' : 'ANSWERED_WITH_CITATION',
      audienceLocked,
      transactionDateVerified: txDate,
      piiMaskingReport: piiReport,
      stateMachineLogs,
      citations,
      taxCalculation: taxOutput,
      guardrailStatus: {
        isSafeToConclude: !isHighRisk,
        riskLevel: isHighRisk ? 'HIGH_ESCALATE' : 'LOW',
        reasons: guardrailReasons,
      },
      finalAnswerMarkdown: aiSynth.text,
      contextCardForEscalation,
      modelTelemetry: {
        provider: 'Backend AI Model Adapter',
        modelAlias: aiSynth.modelUsed,
        latencyMs: aiSynth.latencyMs,
        piiProtected: true,
      },
    });
  } catch (error: any) {
    console.error('AI Orchestrator error:', error);
    res.status(500).json({ error: 'Lỗi điều phối tại AI Orchestrator Engine.' });
  }
});

// ============================================================================
// 6. CALL CENTER CRM & 2-TIER ROUTING (/api/v1/call-center/*)
// ============================================================================

app.get(
  '/api/v1/call-center/tickets',
  requireAuthMiddleware,
  requireRole(['SME_USER', 'HKD_USER', 'INDIVIDUAL_USER', 'AGENT', 'EXPERT', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.sessionUser!;
      let rows = await db.select().from(callCenterTickets).orderBy(desc(callCenterTickets.id));
      const isCustomerRole = ['SME_USER', 'HKD_USER', 'INDIVIDUAL_USER'].includes(user.role);
      if (isCustomerRole) {
        // Yêu cầu 2: Khách hàng chỉ xem phiếu hỗ trợ của chính mình
        rows = rows.filter(
          (r) =>
            (r.createdByUid && r.createdByUid === user.uid) ||
            (r.createdByEmail && r.createdByEmail === user.email)
        );
      }
      res.json({ tickets: rows });
    } catch (error: any) {
      res.status(500).json({ error: 'Không thể tải danh sách phiếu hỗ trợ.' });
    }
  }
);

app.post(
  '/api/v1/call-center/tickets',
  requireAuthMiddleware,
  requireRole(['SME_USER', 'HKD_USER', 'INDIVIDUAL_USER', 'AGENT', 'EXPERT', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.sessionUser!;
      const {
        subject,
        customerPhone,
        transactionDate,
        routingTier,
        priority,
        contextCard,
        voipProvider,
      } = req.body || {};

      const normalizedPhone = String(customerPhone || '')
        .trim()
        .replace(/[\s.-]/g, '');
      const vnPhoneRegex = /^(?:\+84|0)(?:3|5|7|8|9)\d{8}$/;
      if (!normalizedPhone || !vnPhoneRegex.test(normalizedPhone)) {
        return res.status(400).json({
          error:
            'Vui lòng nhập số điện thoại liên hệ đúng định dạng Việt Nam (10 chữ số bắt đầu bằng 03, 05, 07, 08, 09 hoặc +84).',
        });
      }

      const enforcedAudience =
        user.audienceLock === 'SME'
          ? 'SME'
          : user.audienceLock === 'HKD'
          ? 'HKD'
          : user.audienceLock === 'INDIVIDUAL'
          ? 'INDIVIDUAL'
          : contextCard?.audience || 'SME';

      // Không cho gửi trùng phiếu hỗ trợ từ cùng một bản tóm tắt (cardId) của cùng người dùng
      if (contextCard?.cardId) {
        const existingTickets = await db
          .select()
          .from(callCenterTickets)
          .where(eq(callCenterTickets.createdByEmail, user.email));
        const duplicate = existingTickets.find((t) => {
          try {
            const parsed = JSON.parse(t.contextCardJson || '{}');
            return parsed?.cardId === contextCard.cardId;
          } catch {
            return false;
          }
        });
        if (duplicate) {
          return res.status(409).json({
            error: `Yêu cầu này đã được gửi cho chuyên gia (mã phiếu ${duplicate.ticketCode}).`,
            ticket: duplicate,
          });
        }
      }

      // Áp dụng quyền lợi gói dịch vụ phía máy chủ cho định tuyến phiếu hỗ trợ
      const { subscription: userSub, plan: userPlan } = await getOrEvaluateUserSubscription(user);
      const userUsage = await getMonthlyUsageInfo(user, userPlan);
      let effectiveRoutingTier = String(routingTier || 'TIER_1_AGENT');
      let effectivePriority = String(priority || 'NORMAL');
      let appliedPlanQueueNote = 'Tiếp nhận tự động kèm phiếu bối cảnh đầy đủ.';

      if (!userSub.isInternalBypass) {
        if (userPlan.code === 'SPECIAL') {
          effectiveRoutingTier = 'TIER_2_EXPERT';
          effectivePriority = effectivePriority === 'CRITICAL_LEGAL_RISK' ? 'CRITICAL_LEGAL_RISK' : 'HIGH';
          appliedPlanQueueNote = `Ưu tiên Gói Đặc biệt (${userPlan.slaText}) — chuyển thẳng Chuyên gia thuế.`;
          await incrementPriorityTicketsUsage(user);
        } else if (
          userPlan.code === 'ADVANCED' &&
          (userPlan.priorityTicketLimit < 0 || userUsage.priorityTicketsUsed < userPlan.priorityTicketLimit)
        ) {
          effectivePriority = effectivePriority === 'CRITICAL_LEGAL_RISK' ? 'CRITICAL_LEGAL_RISK' : 'HIGH';
          appliedPlanQueueNote = `Phiếu ưu tiên Gói Nâng cao (${userPlan.slaText}).`;
          await incrementPriorityTicketsUsage(user);
        } else if (effectivePriority !== 'CRITICAL_LEGAL_RISK') {
          effectivePriority = 'NORMAL';
        }
      }

      const ticketCode = `TCK-2026-${Math.floor(1000 + Math.random() * 9000)}`;
      const enrichedContextCard = {
        ...(contextCard || {
          cardId: `CTX-${ticketCode}`,
          audience: enforcedAudience,
          maskedQuestion: subject,
          detectedRiskReasons: ['Khách hàng chủ động đặt lịch tư vấn chuyên gia'],
        }),
        customerPlanCode: userPlan.code,
        customerPlanName: userPlan.name,
        slaText: userPlan.slaText,
      };

      const inserted = await db
        .insert(callCenterTickets)
        .values({
          ticketCode,
          createdByEmail: user.email,
          createdByUid: user.uid,
          customerName: user.organizationName || user.fullName,
          customerTaxCode: user.taxCode,
          customerPhone: normalizedPhone,
          audience: enforcedAudience,
          transactionDate: String(transactionDate || getTodayHoChiMinhDate()),
          routingTier: effectiveRoutingTier,
          priority: effectivePriority,
          status: effectiveRoutingTier === 'TIER_2_EXPERT' ? 'ESCALATED_TO_EXPERT' : 'QUEUED',
          subject: String(subject || 'Yêu cầu tư vấn chuyên gia từ Phiếu bối cảnh'),
          contextCardJson: JSON.stringify(enrichedContextCard),
          agentNotes: appliedPlanQueueNote,
          expertResolution: null,
          voipProvider: String(voipProvider || 'STRINGEE_ADAPTER'),
          qualityScore: null,
        })
        .returning();

      res.json({ ticket: inserted[0] });
    } catch (error: any) {
      console.error('Create ticket error:', error);
      res.status(500).json({ error: 'Không thể khởi tạo phiếu hỗ trợ.' });
    }
  }
);

app.post(
  '/api/v1/call-center/update-ticket',
  requireAuthMiddleware,
  requireRole(['AGENT', 'EXPERT', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { ticketCode, status, routingTier, agentNotes, expertResolution } =
        req.body || {};

      const existing = await db
        .select()
        .from(callCenterTickets)
        .where(eq(callCenterTickets.ticketCode, String(ticketCode)));
      if (!existing[0]) {
        return res.status(404).json({ error: 'Không tìm thấy phiếu hỗ trợ.' });
      }

      const nextStatus = String(status || existing[0].status);
      const nextResolution =
        expertResolution !== undefined ? String(expertResolution) : existing[0].expertResolution;

      if (nextStatus === 'RESOLVED' && (!nextResolution || !nextResolution.trim())) {
        return res.status(400).json({
          error: 'Phải có nội dung lời giải đáp gửi khách hàng trước khi đánh dấu hoàn tất tư vấn.',
        });
      }

      await db
        .update(callCenterTickets)
        .set({
          status: nextStatus,
          routingTier: String(routingTier || existing[0].routingTier),
          agentNotes: String(agentNotes ?? existing[0].agentNotes),
          expertResolution: nextResolution,
        })
        .where(eq(callCenterTickets.ticketCode, String(ticketCode)));

      res.json({ success: true, ticketCode });
    } catch (error: any) {
      res.status(500).json({ error: 'Không thể cập nhật trạng thái phiếu hỗ trợ.' });
    }
  }
);

// ============================================================================
// 7. AUDIO-TO-KNOWLEDGE PIPELINE (DATA FLYWHEEL) (/api/v1/flywheel/*)
// ============================================================================

app.get(
  '/api/v1/flywheel/jobs',
  requireAuthMiddleware,
  requireRole(['AGENT', 'EDITOR', 'EXPERT', 'ADMIN']),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const jobs = await db
        .select()
        .from(audioFlywheelPipeline)
        .orderBy(desc(audioFlywheelPipeline.id));
      res.json({ jobs });
    } catch (error: any) {
      res.status(500).json({ error: 'Không thể tải danh sách tiến trình chuyển hóa cuộc gọi.' });
    }
  }
);

app.post(
  '/api/v1/flywheel/process-call',
  requireAuthMiddleware,
  requireRole(['AGENT', 'EDITOR', 'EXPERT', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.sessionUser!;

      const { audience, topicCluster, rawTranscript, weeklyCallCount, ticketCode } = req.body || {};
      if (!rawTranscript || !topicCluster) {
        return res.status(400).json({ error: 'Vui lòng cung cấp nội dung cuộc gọi và chủ đề.' });
      }

      const piiResult = maskVietnamesePii(String(rawTranscript));
      const freq = Math.max(3, Number(weeklyCallCount || 3));
      const targetAudience: 'SME' | 'HKD' | 'INDIVIDUAL' =
        audience === 'HKD' ? 'HKD' : audience === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'SME';
      const jobCode = `FLY-2026-${Date.now().toString().slice(-4)}`;
      const draftCode = `HB-${targetAudience}-${Date.now().toString().slice(-3)}`;

      const aiDraft = {
        proposedHandbookCode: draftCode,
        title: `Cẩm nang Thực hành: ${topicCluster}`,
        audience: targetAudience,
        topicCategory:
          targetAudience === 'HKD'
            ? 'THUE_KHOAN_HKD'
            : targetAudience === 'INDIVIDUAL'
            ? 'THUE_TNCN'
            : 'THUE_TNDN',
        summary: `Bài hướng dẫn thực hành cho ${getVietnameseAudienceName(
          targetAudience
        )} được tổng hợp tự động qua Data Flywheel từ ${freq} cuộc gọi tư vấn trùng chủ đề trong tuần (Đã ẩn danh ${piiResult.maskedCount} thực thể PII).`,
        stepByStepGuide: `Bước 1: Đối chiếu hồ sơ thực tế của ${getVietnameseAudienceName(
          targetAudience
        )} với nội dung hướng dẫn chuyên gia trong cuộc gọi:\n"${piiResult.maskedText}"\nBước 2: Chuẩn bị bộ chứng từ hợp lệ và tờ khai theo quy định hiện hành.\nBước 3: Lưu trữ hồ sơ điện tử phục vụ đối chiếu kỳ quyết toán.`,
        documentChecklist: [
          'Tờ khai thuế điện tử theo mẫu hiện hành',
          'Chứng từ thanh toán / Chứng từ khấu trừ thuế hợp lệ',
          'Biên bản đối chiếu / Hồ sơ chứng minh giảm trừ',
        ],
        legalNodeCodes:
          targetAudience === 'HKD'
            ? ['TT40-2021-C2-D10-PL1', 'TT88-2021-C2-D4-D5']
            : targetAudience === 'INDIVIDUAL'
            ? ['TT111-2013-D7-NQ954-TNCN', 'LQLT38-2019-D44-QUYET-TOAN-TNCN']
            : ['TT96-2015-D4-CP-THUE-TNDN', 'ND72-2024-D1-GIAM-GTGT-8'],
      };

      const inserted = await db
        .insert(audioFlywheelPipeline)
        .values({
          jobCode,
          ticketCode: String(ticketCode || 'TCK-CALL-DIRECT'),
          audience: targetAudience,
          topicCluster: String(topicCluster),
          weeklyCallCount: freq,
          sttModelUsed: 'Google Chirp-2 / Whisper Vietnamese Tax Hotwords Adapter',
          rawAudioMeta: `CALL_REC_${jobCode}.wav (16kHz PCM | Hotwords: khấu trừ, thuế khoán, quyết toán TNCN)`,
          piiMaskedTranscript: piiResult.maskedText,
          piiEntitiesDetected: JSON.stringify(piiResult.entitiesDetected),
          aiHandbookDraftJson: JSON.stringify(aiDraft),
          pipelineStage: 'AI_DRAFT_READY',
          editorReviewer: user.fullName,
          expertApprover: null,
          publishedHandbookCode: null,
        })
        .returning();

      res.json({ job: inserted[0], piiReport: piiResult });
    } catch (error: any) {
      console.error('Flywheel process error:', error);
      res.status(500).json({ error: 'Lỗi xử lý Audio-to-Knowledge Pipeline.' });
    }
  }
);

app.post(
  '/api/v1/flywheel/approve-publish',
  requireAuthMiddleware,
  requireRole(['EXPERT', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.sessionUser!;

      const { jobCode, editedTitle, editedGuide } = req.body || {};
      const rows = await db
        .select()
        .from(audioFlywheelPipeline)
        .where(eq(audioFlywheelPipeline.jobCode, String(jobCode)));
      const job = rows[0];
      if (!job) {
        return res.status(404).json({ error: 'Không tìm thấy bản nháp Flywheel.' });
      }

      const draft = JSON.parse(job.aiHandbookDraftJson);
      const finalHandbookCode =
        draft.proposedHandbookCode || `HB-${job.audience}-${Date.now().toString().slice(-3)}`;

      await db.insert(vault4Handbooks).values({
        handbookCode: finalHandbookCode,
        title: String(editedTitle || draft.title),
        audience: job.audience,
        topicCategory: draft.topicCategory || 'THUE_TNCN',
        summary: draft.summary,
        stepByStepGuide: String(editedGuide || draft.stepByStepGuide),
        documentChecklist: JSON.stringify(draft.documentChecklist || []),
        templateForms: JSON.stringify(['Biểu mẫu tờ khai chuẩn theo Thông tư Bộ Tài chính']),
        practicalScenario: `Tình huống thực tế trích xuất từ ${job.weeklyCallCount} cuộc gọi Call Center (Đã ẩn danh PII): ${job.piiMaskedTranscript}`,
        audioSummaryScript: `Audio tóm tắt Cẩm nang ${finalHandbookCode}: ${draft.summary}`,
        legalNodeCodes: JSON.stringify(draft.legalNodeCodes || []),
        editorName: job.editorReviewer || 'Phạm Bảo Ngọc (Editor)',
        approverName: user.fullName,
        approvedAt: new Date().toISOString().slice(0, 10),
        version: 'v1.0-Flywheel',
        publishStatus: 'PUBLISHED',
        reviewReason: null,
      });

      await db.insert(vault3QaCallHistory).values({
        recordCode: `QA-FLY-${Date.now().toString().slice(-4)}`,
        audienceScope: job.audience,
        topicTag: job.topicCluster,
        anonymizedQuestion: `Tổng hợp từ ${job.weeklyCallCount} cuộc gọi về chủ đề: ${job.topicCluster}`,
        anonymizedTranscript: job.piiMaskedTranscript,
        expertResolution: String(editedGuide || draft.stepByStepGuide),
        answeredDate: new Date().toISOString().slice(0, 10),
        legalNodeCodes: JSON.stringify(draft.legalNodeCodes || []),
        sensitivity: 'internal_only',
        reviewStatus: 'VALID',
        handledBy: user.fullName,
      });

      await db
        .update(audioFlywheelPipeline)
        .set({
          pipelineStage: 'EXPERT_APPROVED_PUBLISHED',
          expertApprover: user.fullName,
          publishedHandbookCode: finalHandbookCode,
        })
        .where(eq(audioFlywheelPipeline.jobCode, String(jobCode)));

      await db.insert(auditLogs).values({
        auditCode: `AUD-FLY-${Date.now()}`,
        userEmail: user.email,
        userRole: user.role,
        audienceContext: job.audience,
        transactionDate: new Date().toISOString().slice(0, 10),
        actionType: 'FLYWHEEL_PUBLISH',
        rawInputMasked: `Phê duyệt xuất bản bản nháp Data Flywheel [${job.jobCode}] thành Cẩm nang Kho 4 [${finalHandbookCode}]`,
        piiMaskedCount: JSON.parse(job.piiEntitiesDetected || '[]').length,
        citedLegalNodes: JSON.stringify(draft.legalNodeCodes || []),
        citedHandbookVersion: `${finalHandbookCode} (v1.0-Flywheel)`,
        taxRuleVersionUsed: 'N/A',
        guardrailDecision: 'SAFE_ANSWER',
        finalResponseSummary: `Đã chuyển hóa thành công dữ liệu Call Center (${job.weeklyCallCount} cuộc gọi/tuần) thành Cẩm nang Thực hành Kho 4.`,
        approvedBy: user.fullName,
      });

      res.json({
        success: true,
        publishedHandbookCode: finalHandbookCode,
      });
    } catch (error: any) {
      console.error('Approve flywheel error:', error);
      res.status(500).json({ error: 'Không thể phê duyệt xuất bản bản nháp.' });
    }
  }
);

app.get(
  '/api/v1/admin/audit-logs',
  requireAuthMiddleware,
  requireRole(['ADMIN']),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const logs = await getAuditLogsList();
      res.json({ logs });
    } catch (error: any) {
      res.status(500).json({ error: 'Không thể tải nhật ký kiểm toán.' });
    }
  }
);

app.get(
  '/api/v1/docs/phase0',
  requireAuthMiddleware,
  requireRole(['ADMIN']),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const docFiles = [
        { id: 'REQUIREMENTS', filename: 'REQUIREMENTS.md', title: '1. Đặc tả Yêu cầu Hệ thống (REQUIREMENTS.md)' },
        { id: 'BUSINESS_ANALYSIS', filename: 'BUSINESS_ANALYSIS.md', title: '2. Phân tích Nghiệp vụ & Ma trận Phân quyền (BUSINESS_ANALYSIS.md)' },
        { id: 'SYSTEM_ARCHITECTURE', filename: 'SYSTEM_ARCHITECTURE.md', title: '3. Thiết kế Kiến trúc Tổng thể (SYSTEM_ARCHITECTURE.md)' },
        { id: 'MODULE_SPECIFICATION', filename: 'MODULE_SPECIFICATION.md', title: '4. Đặc tả Chi tiết Module (MODULE_SPECIFICATION.md)' },
        { id: 'MVP_SCOPE', filename: 'MVP_SCOPE.md', title: '5. Phạm vi MVP & Kiểm soát Rủi ro (MVP_SCOPE.md)' },
        { id: 'RISK_REGISTER', filename: 'RISK_REGISTER.md', title: '6. Sổ Đăng ký Rủi ro (RISK_REGISTER.md)' },
        { id: 'DATABASE_DESIGN', filename: 'DATABASE_DESIGN.md', title: '7. Thiết kế Cơ sở dữ liệu 4 Kho (DATABASE_DESIGN.md)' },
        { id: 'API_SPECIFICATION', filename: 'API_SPECIFICATION.md', title: '8. Đặc tả REST API OpenAPI v1 (API_SPECIFICATION.md)' },
        { id: 'SECURITY_DESIGN', filename: 'SECURITY_DESIGN.md', title: '9. Thiết kế Bảo mật & Hard Namespace Isolation (SECURITY_DESIGN.md)' },
        { id: 'TEST_REPORT', filename: 'TEST_REPORT.md', title: '10. Báo cáo Kiểm thử Nghiệp vụ & Bảo mật (TEST_REPORT.md)' },
        { id: 'PROJECT_PLAN', filename: 'PROJECT_PLAN.md', title: '11. Kế hoạch Triển khai & Hướng dẫn Vận hành (PROJECT_PLAN.md)' },
      ];

      const loaded = docFiles.map((d) => {
        const fullPath = path.resolve(__dirname, d.filename);
        const content = fs.existsSync(fullPath)
          ? fs.readFileSync(fullPath, 'utf-8')
          : `# ${d.title}`;
        return { ...d, content };
      });

      res.json({ documents: loaded });
    } catch (error: any) {
      res.status(500).json({ error: 'Không thể tải bộ hồ sơ kiến trúc Giai đoạn 0.' });
    }
  }
);

// Gắn các tuyến API thu phí theo gói, gọi chuyên gia trực tiếp và banner quảng cáo
app.use(
  createBillingAndAdsRouter({
    requireAuthMiddleware,
    optionalAuthMiddleware,
    requireRole: (roles: string[]) => requireRole(roles as UserRoleType[]),
  })
);

async function startServer() {
  try {
    await ensureDatabaseSeeded();
    await ensureMonetizationSeeded();
  } catch (err) {
    console.error('Initial database seed error:', err);
  }

  const distPath = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distPath);

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Hien Vinh AI Tax Knowledge Platform & Call Center Server running on port ${PORT}`);
  });
}

startServer();
