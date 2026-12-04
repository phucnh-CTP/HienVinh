// src/App.tsx
import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  lazy,
  Suspense,
} from 'react';
import {
  LogOut,
  BookOpen,
  Calculator,
  MessageSquareText,
  Headphones,
  Settings,
  Calendar,
  Building2,
  Store,
  UserCheck,
  PanelLeftClose,
  PanelLeftOpen,
  MoreHorizontal,
  FileEdit,
  FileCheck2,
  GitBranch,
  Ticket,
  ChevronDown,
  Search,
  SlidersHorizontal,
  Bell,
  CreditCard,
  CheckCheck,
} from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import {
  SessionUser,
  RoleDirectoryAccount,
  UserRole,
  BillingMeResponse,
  PlanCode,
  ServicePlan,
} from './types.ts';
import {
  formatAudienceLabel,
  formatRoleLabel,
  formatVaultLabel,
} from './labels.ts';
import { PLAN_CODE_LABELS } from './billingLabels.ts';
import {
  Button,
  Input,
  Select,
  Skeleton,
  Modal,
  Tooltip,
  BrandMark,
  Badge,
  Toast,
} from './components/ui/index.ts';
import type { GlobalSearchSelection } from './components/GlobalSearchModal.tsx';
import type { KnowledgeTargetSelection } from './components/KnowledgeVaultsView.tsx';
import {
  UpgradePaywallModal,
  type UpgradePaywallContext,
} from './components/UpgradePaywallModal.tsx';
import { ExpertCallModal } from './components/ExpertCallModal.tsx';
import { AdBannerSlot } from './components/AdBannerSlot.tsx';
import { getTodayHoChiMinhDate } from './services/taxCalculationEngine.ts';

// C5: Code splitting bằng React.lazy cho LoginView, GlobalSearchModal và các màn hình nghiệp vụ (tách riêng STAFF, CMS & Gói dịch vụ)
const LoginView = lazy(() => import('./components/LoginView.tsx'));
const GlobalSearchModal = lazy(() => import('./components/GlobalSearchModal.tsx'));
const AiOrchestratorView = lazy(() => import('./components/AiOrchestratorView.tsx'));
const TaxCalculatorView = lazy(() => import('./components/TaxCalculatorView.tsx'));
const KnowledgeVaultsView = lazy(() => import('./components/KnowledgeVaultsView.tsx'));
const AgentWorkspaceView = lazy(() => import('./components/AgentWorkspaceView.tsx'));
const AgentStaffWorkspaceView = lazy(() => import('./components/AgentStaffWorkspaceView.tsx'));
const AdminCmsView = lazy(() => import('./components/AdminCmsView.tsx'));
const BillingPlansView = lazy(() =>
  import('./components/BillingPlansView.tsx').then((m) => ({ default: m.BillingPlansView }))
);

const AUTH_STORAGE_KEY = 'hv_auth_token';

type MenuId =
  | 'ASK_TAX'
  | 'CALC_TAX'
  | 'HANDBOOK_DOCS'
  | 'MY_TICKETS'
  | 'BILLING_PLANS'
  | 'HANDLE_TICKETS'
  | 'DRAFT_CONTENT'
  | 'APPROVE_CONTENT'
  | 'LEGAL_UPDATE'
  | 'SYSTEM_ADMIN';

interface MenuItemConfig {
  id: MenuId;
  label: string;
  shortLabel: string;
  description: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ALL_MENU_ITEMS: Record<MenuId, MenuItemConfig> = {
  ASK_TAX: {
    id: 'ASK_TAX',
    label: 'Hỏi đáp thuế',
    shortLabel: 'Hỏi đáp',
    description:
      'Đặt câu hỏi nghiệp vụ thuế, đối chiếu văn bản đang có hiệu lực và nhận hướng dẫn thực hành rõ ràng.',
    path: '/tu-van',
    icon: MessageSquareText,
  },
  CALC_TAX: {
    id: 'CALC_TAX',
    label: 'Tính thuế',
    shortLabel: 'Tính thuế',
    description:
      'Công cụ tính thuế giá trị gia tăng, thu nhập doanh nghiệp, hộ kinh doanh, thu nhập cá nhân và tiền chậm nộp.',
    path: '/tinh-thue',
    icon: Calculator,
  },
  HANDBOOK_DOCS: {
    id: 'HANDBOOK_DOCS',
    label: 'Cẩm nang và văn bản',
    shortLabel: 'Cẩm nang',
    description:
      'Tra cứu cẩm nang thực hành thuế và văn bản pháp luật theo chủ đề và tình trạng hiệu lực.',
    path: '/kho-tri-thuc',
    icon: BookOpen,
  },
  MY_TICKETS: {
    id: 'MY_TICKETS',
    label: 'Yêu cầu hỗ trợ của tôi',
    shortLabel: 'Yêu cầu',
    description:
      'Theo dõi tiến độ xử lý và lời giải đáp từ chuyên gia cho các yêu cầu hỗ trợ thuế của bạn.',
    path: '/yeu-cau-ho-tro',
    icon: Ticket,
  },
  BILLING_PLANS: {
    id: 'BILLING_PLANS',
    label: 'Gói dịch vụ',
    shortLabel: 'Gói dịch vụ',
    description:
      'So sánh 3 gói dịch vụ, quản lý thuê bao, hạn mức sử dụng và lịch sử thanh toán.',
    path: '/goi-dich-vu',
    icon: CreditCard,
  },
  HANDLE_TICKETS: {
    id: 'HANDLE_TICKETS',
    label: 'Xử lý phiếu',
    shortLabel: 'Xử lý phiếu',
    description:
      'Tiếp nhận, phân loại và phản hồi phiếu yêu cầu tư vấn thuế cho tư vấn viên và chuyên gia.',
    path: '/tong-dai',
    icon: Headphones,
  },
  DRAFT_CONTENT: {
    id: 'DRAFT_CONTENT',
    label: 'Soạn nội dung',
    shortLabel: 'Soạn bài',
    description: 'Biên soạn cẩm nang thực hành thuế mới và chuyển tới chuyên gia thẩm định.',
    path: '/soan-noi-dung',
    icon: FileEdit,
  },
  APPROVE_CONTENT: {
    id: 'APPROVE_CONTENT',
    label: 'Duyệt nội dung',
    shortLabel: 'Duyệt bài',
    description: 'Thẩm định chuyên môn và xuất bản bài cẩm nang thực hành thuế.',
    path: '/duyet-noi-dung',
    icon: FileCheck2,
  },
  LEGAL_UPDATE: {
    id: 'LEGAL_UPDATE',
    label: 'Cập nhật luật',
    shortLabel: 'Cập nhật luật',
    description:
      'Cập nhật hiệu lực văn bản pháp luật và rà soát bài hướng dẫn chịu ảnh hưởng.',
    path: '/cap-nhat-luat',
    icon: GitBranch,
  },
  SYSTEM_ADMIN: {
    id: 'SYSTEM_ADMIN',
    label: 'Quản trị hệ thống',
    shortLabel: 'Quản trị',
    description:
      'Nhật ký kiểm toán, kiểm thử bộ tính thuế, công cụ xử lý cuộc gọi và quản trị hệ thống.',
    path: '/quan-tri',
    icon: Settings,
  },
};

function getMenuItemsForRole(role: UserRole): MenuItemConfig[] {
  const baseCustomerItems: MenuItemConfig[] = [
    ALL_MENU_ITEMS.ASK_TAX,
    ALL_MENU_ITEMS.CALC_TAX,
    ALL_MENU_ITEMS.HANDBOOK_DOCS,
    ALL_MENU_ITEMS.MY_TICKETS,
  ];

  if (role === 'AGENT') {
    return [...baseCustomerItems, ALL_MENU_ITEMS.HANDLE_TICKETS];
  }
  if (role === 'EXPERT') {
    return [
      ...baseCustomerItems,
      ALL_MENU_ITEMS.HANDLE_TICKETS,
      ALL_MENU_ITEMS.APPROVE_CONTENT,
    ];
  }
  if (role === 'EDITOR') {
    return [
      ...baseCustomerItems,
      ALL_MENU_ITEMS.DRAFT_CONTENT,
      ALL_MENU_ITEMS.LEGAL_UPDATE,
    ];
  }
  if (role === 'ADMIN') {
    return [
      ...baseCustomerItems,
      ALL_MENU_ITEMS.HANDLE_TICKETS,
      ALL_MENU_ITEMS.DRAFT_CONTENT,
      ALL_MENU_ITEMS.APPROVE_CONTENT,
      ALL_MENU_ITEMS.LEGAL_UPDATE,
      ALL_MENU_ITEMS.SYSTEM_ADMIN,
    ];
  }
  return [...baseCustomerItems, ALL_MENU_ITEMS.BILLING_PLANS];
}

function getMenuIdFromPathname(pathname: string, role?: UserRole): MenuId {
  if (pathname.startsWith('/tinh-thue')) return 'CALC_TAX';
  if (pathname.startsWith('/kho-tri-thuc')) return 'HANDBOOK_DOCS';
  if (pathname.startsWith('/yeu-cau-ho-tro')) return 'MY_TICKETS';
  if (pathname.startsWith('/goi-dich-vu')) return 'BILLING_PLANS';
  if (pathname.startsWith('/tong-dai')) {
    if (role && ['SME_USER', 'HKD_USER', 'INDIVIDUAL_USER'].includes(role)) {
      return 'MY_TICKETS';
    }
    return 'HANDLE_TICKETS';
  }
  if (pathname.startsWith('/soan-noi-dung')) return 'DRAFT_CONTENT';
  if (pathname.startsWith('/duyet-noi-dung')) return 'APPROVE_CONTENT';
  if (pathname.startsWith('/cap-nhat-luat')) return 'LEGAL_UPDATE';
  if (pathname.startsWith('/quan-tri')) return 'SYSTEM_ADMIN';
  return 'ASK_TAX';
}

function getDefaultMenuForRole(role: UserRole): MenuId {
  if (role === 'AGENT') return 'HANDLE_TICKETS';
  if (role === 'EDITOR') return 'DRAFT_CONTENT';
  if (role === 'ADMIN') return 'SYSTEM_ADMIN';
  return 'ASK_TAX';
}

function getNameInitial(fullName?: string): string {
  if (!fullName) return 'H';
  const cleanName = fullName
    .split('(')[0]
    .replace(/^(?:ThS\.|TS\.|PGS\.|GS\.|CN\.)\s*/i, '')
    .trim();
  if (!cleanName) return 'H';
  const parts = cleanName.split(/\s+/);
  const givenName = parts[parts.length - 1] || cleanName;
  return givenName.charAt(0).toUpperCase();
}

function getShortAudienceLabel(audience: 'SME' | 'HKD' | 'INDIVIDUAL'): string {
  if (audience === 'SME') return 'Doanh nghiệp nhỏ';
  if (audience === 'HKD') return 'Hộ kinh doanh';
  return 'Cá nhân';
}

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(AUTH_STORAGE_KEY));
  const [user, setUser] = useState<SessionUser | null>(null);
  const [sessionChecking, setSessionChecking] = useState<boolean>(() =>
    Boolean(localStorage.getItem(AUTH_STORAGE_KEY))
  );

  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);
  const [roleDirectory, setRoleDirectory] = useState<RoleDirectoryAccount[]>([]);
  const [loginEmail, setLoginEmail] = useState<string>('');
  const [loginPassword, setLoginPassword] = useState<string>('');

  const [pendingGoogleIdToken, setPendingGoogleIdToken] = useState<string | null>(null);
  const [pendingGoogleProfile, setPendingGoogleProfile] = useState<{
    email: string;
    fullName: string;
  } | null>(null);
  const [googlePreferredRole, setGooglePreferredRole] = useState<
    'SME_USER' | 'HKD_USER' | 'INDIVIDUAL_USER' | null
  >(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(false);

  const [activeMenu, setActiveMenu] = useState<MenuId>(() =>
    getMenuIdFromPathname(window.location.pathname)
  );
  const [transactionDate, setTransactionDate] = useState<string>(() => getTodayHoChiMinhDate());
  const [selectedAudienceForInternal, setSelectedAudienceForInternal] = useState<
    'SME' | 'HKD' | 'INDIVIDUAL'
  >('SME');

  // Trạng thái điều hướng & tương tác đầu trang
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState<boolean>(false);
  const [isContextModalOpen, setIsContextModalOpen] = useState<boolean>(false);
  const [isAvatarMenuOpen, setIsAvatarMenuOpen] = useState<boolean>(false);
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState<boolean>(false);

  // Điều hướng trực tiếp từ Tìm kiếm toàn cục (C2)
  const [knowledgeTarget, setKnowledgeTarget] = useState<KnowledgeTargetSelection | null>(null);
  const [ticketTargetCode, setTicketTargetCode] = useState<string | null>(null);

  // Phân hệ Gói dịch vụ, Thông báo trong ứng dụng, Paywall & Gọi chuyên gia
  const [billingMe, setBillingMe] = useState<BillingMeResponse | null>(null);
  const [allPlans, setAllPlans] = useState<ServicePlan[]>([]);
  const [highlightPlan, setHighlightPlan] = useState<PlanCode | null>(() => {
    try {
      const h = new URLSearchParams(window.location.search).get('highlight')?.toUpperCase();
      if (h === 'ADVANCED' || h === 'SPECIAL' || h === 'BASIC') return h;
    } catch {
      // ignore
    }
    return null;
  });
  const [paywallContext, setPaywallContext] = useState<UpgradePaywallContext | null>(null);
  const [expertCallOpen, setExpertCallOpen] = useState<boolean>(false);
  const [expertCallInitialIssue, setExpertCallInitialIssue] = useState<string>('');
  const [isNotifOpen, setIsNotifOpen] = useState<boolean>(false);
  const [appToast, setAppToast] = useState<{
    message: string;
    variant: 'success' | 'warning' | 'danger' | 'info';
  } | null>(null);

  const avatarMenuRef = useRef<HTMLDivElement | null>(null);
  const avatarTriggerRef = useRef<HTMLButtonElement | null>(null);
  const notifMenuRef = useRef<HTMLDivElement | null>(null);
  const notifTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobileMoreRef = useRef<HTMLDivElement | null>(null);
  const mobileMoreTriggerRef = useRef<HTMLButtonElement | null>(null);

  const isInternalRole = Boolean(
    user && ['AGENT', 'EDITOR', 'EXPERT', 'ADMIN'].includes(user.role)
  );
  const canAccessStaffTickets = Boolean(
    user && ['AGENT', 'EXPERT', 'ADMIN'].includes(user.role)
  );
  const canAccessAdminCms = Boolean(
    user && ['EDITOR', 'EXPERT', 'ADMIN'].includes(user.role)
  );

  const allowedMenuItems = useMemo(
    () => (user ? getMenuItemsForRole(user.role) : []),
    [user]
  );

  // A4: Cập nhật tiêu đề trang và thẻ meta description khi chuyển màn hình
  useEffect(() => {
    const titleSuffix = 'Hiển Vinh';
    let pageTitle = `Đăng nhập — ${titleSuffix}`;
    let pageDesc =
      'Cẩm nang thực hành và tư vấn thuế Hiển Vinh: tra cứu văn bản, tính thuế và hỏi đáp đúng quy định.';

    if (token && user) {
      const cfg = ALL_MENU_ITEMS[activeMenu];
      if (cfg) {
        pageTitle = `${cfg.label} — ${titleSuffix}`;
        pageDesc = cfg.description;
      }
    }

    document.title = pageTitle;
    const metaDesc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute('content', pageDesc);
    }
  }, [token, user, activeMenu]);

  const navigateToMenu = useCallback(
    (nextMenu: MenuId, replace = false, currentRole?: UserRole) => {
      const roleToCheck = currentRole || user?.role;
      let targetMenu = nextMenu;
      if (roleToCheck && nextMenu !== 'BILLING_PLANS') {
        const items = getMenuItemsForRole(roleToCheck);
        if (!items.some((item) => item.id === nextMenu)) {
          targetMenu = getDefaultMenuForRole(roleToCheck);
        }
      }

      setActiveMenu(targetMenu);
      setIsMobileMoreOpen(false);
      const targetPath = ALL_MENU_ITEMS[targetMenu]?.path || '/tu-van';
      if (window.location.pathname !== targetPath) {
        if (replace) {
          window.history.replaceState({ menu: targetMenu }, '', targetPath);
        } else {
          window.history.pushState({ menu: targetMenu }, '', targetPath);
        }
      }
    },
    [user?.role]
  );

  const refreshBillingState = useCallback(async () => {
    if (!token) {
      setBillingMe(null);
      return;
    }
    try {
      const [meRes, plansRes] = await Promise.all([
        fetch('/api/v1/billing/me', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch('/api/v1/billing/plans'),
      ]);
      if (meRes.ok) {
        const meData = await meRes.json();
        setBillingMe(meData);
      }
      if (plansRes.ok) {
        const plansData = await plansRes.json();
        setAllPlans(plansData.plans || []);
      }
    } catch {
      // silent fail
    }
  }, [token]);

  useEffect(() => {
    if (token && user) {
      refreshBillingState();
    } else {
      setBillingMe(null);
    }
  }, [token, user, refreshBillingState]);

  const handleRequireUpgrade = useCallback(
    (featureKey: string, requiredPlanCode: PlanCode, customMessage?: string) => {
      setPaywallContext({
        featureKey,
        requiredPlanCode,
        customMessage,
      });
    },
    []
  );

  const handleOpenExpertCall = useCallback(
    (issueSummary = '') => {
      const allowed = Boolean(
        billingMe?.subscription.isInternalBypass || billingMe?.plan.hasDirectExpertCall
      );
      if (!allowed) {
        setPaywallContext({
          featureKey: 'DIRECT_EXPERT_CALL',
          requiredPlanCode: 'SPECIAL',
          customMessage:
            'Chức năng gọi trực tiếp chuyên gia thuế (gọi ngay hoặc đặt lịch) dành riêng cho Gói Đặc biệt.',
        });
        return;
      }
      setExpertCallInitialIssue(issueSummary);
      setExpertCallOpen(true);
    },
    [billingMe]
  );

  const handleNavigateInternalPath = useCallback(
    (rawPath: string) => {
      try {
        const url = new URL(rawPath, window.location.origin);
        const h = url.searchParams.get('highlight')?.toUpperCase();
        if (h === 'ADVANCED' || h === 'SPECIAL' || h === 'BASIC') {
          setHighlightPlan(h);
        } else {
          setHighlightPlan(null);
        }
        const menuId = getMenuIdFromPathname(url.pathname, user?.role);
        navigateToMenu(menuId);
      } catch {
        navigateToMenu('BILLING_PLANS');
      }
    },
    [navigateToMenu, user?.role]
  );

  const handleMarkAllNotificationsRead = useCallback(async () => {
    if (!token) return;
    try {
      await fetch('/api/v1/billing/notifications/read', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      await refreshBillingState();
    } catch {
      // silent
    }
  }, [token, refreshBillingState]);

  const handleExpiredSessionRedirect = useCallback((message?: string) => {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setBillingMe(null);
    setIsAvatarMenuOpen(false);
    setIsNotifOpen(false);
    setIsContextModalOpen(false);
    setIsMobileMoreOpen(false);
    setIsGlobalSearchOpen(false);
    setPaywallContext(null);
    setExpertCallOpen(false);
    setAuthError(message || 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    if (window.location.pathname !== '/dang-nhap') {
      window.history.replaceState({}, '', '/dang-nhap');
    }
  }, []);

  // D1: Chỉ gọi danh bạ vai trò demo khi VITE_DEMO_MODE=true
  useEffect(() => {
    const demoEnvEnabled =
      String(import.meta.env.VITE_DEMO_MODE || 'false').trim().toLowerCase() === 'true';
    if (!demoEnvEnabled) {
      setIsDemoMode(false);
      setRoleDirectory([]);
      return;
    }

    fetch('/api/v1/auth/role-directory')
      .then(async (res) => {
        if (!res.ok) {
          setIsDemoMode(false);
          setRoleDirectory([]);
          return;
        }
        const data = await res.json();
        if (Array.isArray(data.accounts)) {
          setIsDemoMode(true);
          setRoleDirectory(data.accounts);
        }
      })
      .catch(() => {
        setIsDemoMode(false);
        setRoleDirectory([]);
      });
  }, []);

  useEffect(() => {
    const savedToken = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!savedToken) {
      setSessionChecking(false);
      return;
    }

    let cancelled = false;
    fetch('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${savedToken}` },
    })
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          handleExpiredSessionRedirect('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
          return;
        }
        const data = await res.json();
        if (data.user) {
          setToken(savedToken);
          setUser(data.user);
          const currentPath = window.location.pathname;
          if (currentPath === '/' || currentPath === '/dang-nhap') {
            navigateToMenu(getDefaultMenuForRole(data.user.role), true, data.user.role);
          } else {
            navigateToMenu(
              getMenuIdFromPathname(currentPath, data.user.role),
              true,
              data.user.role
            );
          }
        } else {
          handleExpiredSessionRedirect('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
        }
      })
      .catch(() => {
        if (!cancelled) {
          handleExpiredSessionRedirect(
            'Không thể xác thực phiên làm việc. Vui lòng đăng nhập lại.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setSessionChecking(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [handleExpiredSessionRedirect, navigateToMenu]);

  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname;
      if (token && user) {
        setActiveMenu(getMenuIdFromPathname(path, user.role));
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [token, user]);

  // C2: Phím tắt mở tìm kiếm toàn cục Ctrl/Cmd + K hoặc /
  useEffect(() => {
    if (!token || !user) return;
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTypingTarget = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsAvatarMenuOpen(false);
        setIsMobileMoreOpen(false);
        setIsGlobalSearchOpen((prev) => !prev);
        return;
      }

      if (
        e.key === '/' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !isTypingTarget &&
        !isGlobalSearchOpen &&
        !isContextModalOpen
      ) {
        e.preventDefault();
        setIsAvatarMenuOpen(false);
        setIsMobileMoreOpen(false);
        setIsGlobalSearchOpen(true);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [token, user, isGlobalSearchOpen, isContextModalOpen]);

  // Đưa focus vào phần tử đầu khi mở menu ảnh đại diện, thông báo hoặc menu "Thêm", đóng bằng Esc và trả focus về nút mở
  useEffect(() => {
    if (!isAvatarMenuOpen && !isMobileMoreOpen && !isNotifOpen) return;

    const focusTimer = window.setTimeout(() => {
      if (isAvatarMenuOpen && avatarMenuRef.current) {
        const firstFocusable = avatarMenuRef.current.querySelector<HTMLElement>(
          '[role="menu"] button:not([disabled]), [role="menu"] a[href]'
        );
        firstFocusable?.focus();
      }
      if (isMobileMoreOpen && mobileMoreRef.current) {
        const firstFocusable = mobileMoreRef.current.querySelector<HTMLElement>(
          '[role="menu"] button:not([disabled]), [role="menu"] a[href]'
        );
        firstFocusable?.focus();
      }
    }, 15);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isAvatarMenuOpen) {
          setIsAvatarMenuOpen(false);
          avatarTriggerRef.current?.focus();
        }
        if (isNotifOpen) {
          setIsNotifOpen(false);
          notifTriggerRef.current?.focus();
        }
        if (isMobileMoreOpen) {
          setIsMobileMoreOpen(false);
          mobileMoreTriggerRef.current?.focus();
        }
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (isAvatarMenuOpen && avatarMenuRef.current && !avatarMenuRef.current.contains(target)) {
        setIsAvatarMenuOpen(false);
      }
      if (isNotifOpen && notifMenuRef.current && !notifMenuRef.current.contains(target)) {
        setIsNotifOpen(false);
      }
      if (isMobileMoreOpen && mobileMoreRef.current && !mobileMoreRef.current.contains(target)) {
        setIsMobileMoreOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handlePointerDown);
    };
  }, [isAvatarMenuOpen, isMobileMoreOpen, isNotifOpen]);

  useEffect(() => {
    if (!token) return;

    const onSessionExpiredEvent = () => {
      handleExpiredSessionRedirect('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    };
    window.addEventListener('hv:session-expired', onSessionExpiredEvent);

    const verifyActiveSession = () => {
      fetch('/api/v1/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => {
          if (res.status === 401) {
            handleExpiredSessionRedirect('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
          }
        })
        .catch(() => {});
    };
    window.addEventListener('focus', verifyActiveSession);

    let restoreFetch: (() => void) | null = null;
    try {
      const descriptor = Object.getOwnPropertyDescriptor(window, 'fetch');
      if (!descriptor || descriptor.writable || descriptor.configurable) {
        const originalFetch = window.fetch.bind(window);
        const wrappedFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
          const response = await originalFetch(input, init);
          const urlStr =
            typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          const isPublicAuthRoute =
            urlStr.includes('/api/v1/auth/login') ||
            urlStr.includes('/api/v1/auth/firebase-login') ||
            urlStr.includes('/api/v1/auth/role-directory');
          if (response.status === 401 && !isPublicAuthRoute) {
            handleExpiredSessionRedirect('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
          }
          return response;
        };
        Object.defineProperty(window, 'fetch', {
          value: wrappedFetch,
          configurable: true,
          writable: true,
        });
        restoreFetch = () => {
          try {
            if (descriptor) {
              Object.defineProperty(window, 'fetch', descriptor);
            }
          } catch {
            // Bỏ qua nếu môi trường khóa thuộc tính fetch
          }
        };
      }
    } catch {
      // Môi trường trình duyệt khóa ghi đè window.fetch, sử dụng kiểm tra qua /api/v1/auth/me
    }

    return () => {
      window.removeEventListener('hv:session-expired', onSessionExpiredEvent);
      window.removeEventListener('focus', verifyActiveSession);
      if (restoreFetch) restoreFetch();
    };
  }, [token, handleExpiredSessionRedirect]);

  const handlePasswordLogin = async (e?: React.FormEvent, overrideEmail?: string) => {
    if (e) e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);
    const targetEmail = (overrideEmail ?? loginEmail).trim();
    if (!targetEmail || !loginPassword) {
      setAuthError('Vui lòng nhập đầy đủ địa chỉ email và mật khẩu.');
      setAuthLoading(false);
      return;
    }
    try {
      const response = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: targetEmail,
          password: loginPassword,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setAuthError(data.error || 'Đăng nhập không thành công.');
      } else {
        localStorage.setItem(AUTH_STORAGE_KEY, data.token);
        setToken(data.token);
        setUser(data.user);
        setLoginPassword('');
        navigateToMenu(getDefaultMenuForRole(data.user.role), false, data.user.role);
      }
    } catch {
      setAuthError('Không thể kết nối tới máy chủ đăng nhập.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const [{ signInWithPopup }, { auth, googleAuthProvider }] = await Promise.all([
        import('firebase/auth'),
        import('./lib/firebase.ts'),
      ]);
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();
      const response = await fetch('/api/v1/auth/firebase-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const data = await response.json();
      if (!response.ok) {
        setAuthError(data.error || 'Đăng nhập bằng Google không thành công.');
      } else if (data.requiresRoleSelection) {
        setPendingGoogleIdToken(idToken);
        setPendingGoogleProfile(data.profile || null);
        setGooglePreferredRole(null);
      } else {
        localStorage.setItem(AUTH_STORAGE_KEY, data.token);
        setToken(data.token);
        setUser(data.user);
        setPendingGoogleIdToken(null);
        setPendingGoogleProfile(null);
        navigateToMenu(getDefaultMenuForRole(data.user.role), false, data.user.role);
      }
    } catch (err: any) {
      setAuthError(
        err?.message ||
          'Đăng nhập bằng Google bị hủy hoặc trình duyệt chặn cửa sổ bật lên.'
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleCompleteGoogleOnboarding = async () => {
    if (!pendingGoogleIdToken || !googlePreferredRole) {
      setAuthError('Vui lòng chọn nhóm đối tượng của bạn trước khi tiếp tục.');
      return;
    }
    setAuthLoading(true);
    setAuthError(null);
    try {
      const response = await fetch('/api/v1/auth/firebase-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken: pendingGoogleIdToken,
          preferredRole: googlePreferredRole,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.token || !data.user) {
        setAuthError(data.error || 'Không thể hoàn tất đăng nhập bằng Google.');
      } else {
        localStorage.setItem(AUTH_STORAGE_KEY, data.token);
        setToken(data.token);
        setUser(data.user);
        setPendingGoogleIdToken(null);
        setPendingGoogleProfile(null);
        setGooglePreferredRole(null);
        navigateToMenu('ASK_TAX', false, data.user.role);
      }
    } catch {
      setAuthError('Không thể kết nối tới máy chủ đăng nhập.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    if (token) {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    localStorage.removeItem(AUTH_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setAuthError(null);
    setPendingGoogleIdToken(null);
    setPendingGoogleProfile(null);
    setGooglePreferredRole(null);
    setIsAvatarMenuOpen(false);
    setIsContextModalOpen(false);
    setIsMobileMoreOpen(false);
    setIsGlobalSearchOpen(false);
    window.history.pushState({}, '', '/dang-nhap');
  };

  const handleGlobalSearchSelect = useCallback(
    (selection: GlobalSearchSelection) => {
      if (selection.type === 'HANDBOOK') {
        setKnowledgeTarget({
          vault: 4,
          code: selection.code,
          query: selection.query,
        });
        navigateToMenu('HANDBOOK_DOCS');
        return;
      }
      if (selection.type === 'LEGAL') {
        setKnowledgeTarget({
          vault: 1,
          code: selection.code,
          query: selection.query,
        });
        navigateToMenu('HANDBOOK_DOCS');
        return;
      }
      setTicketTargetCode(selection.code);
      if (canAccessStaffTickets) {
        navigateToMenu('HANDLE_TICKETS');
      } else {
        navigateToMenu('MY_TICKETS');
      }
    },
    [canAccessStaffTickets, navigateToMenu]
  );

  const effectiveAudience: 'SME' | 'HKD' | 'INDIVIDUAL' =
    user?.audienceLock === 'SME'
      ? 'SME'
      : user?.audienceLock === 'HKD'
      ? 'HKD'
      : user?.audienceLock === 'INDIVIDUAL'
      ? 'INDIVIDUAL'
      : selectedAudienceForInternal;

  if (sessionChecking) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-screen bg-background flex items-center justify-center p-6">
          <div className="max-w-md w-full space-y-4">
            <p className="text-base font-medium text-text-secondary text-center">
              Đang kiểm tra phiên đăng nhập...
            </p>
            <Skeleton lines={3} />
          </div>
        </div>
      </MotionConfig>
    );
  }

  // Màn hình chưa đăng nhập (D1)
  if (!token || !user) {
    return (
      <MotionConfig reducedMotion="user">
        <Suspense
          fallback={
            <div className="min-h-screen bg-background flex items-center justify-center p-6">
              <div className="max-w-md w-full">
                <Skeleton variant="card" lines={4} />
              </div>
            </div>
          }
        >
          <LoginView
            isDemoMode={isDemoMode}
            roleDirectory={roleDirectory}
            loginEmail={loginEmail}
            loginPassword={loginPassword}
            authError={authError}
            authLoading={authLoading}
            pendingGoogleIdToken={pendingGoogleIdToken}
            pendingGoogleProfile={pendingGoogleProfile}
            googlePreferredRole={googlePreferredRole}
            onChangeEmail={setLoginEmail}
            onChangePassword={setLoginPassword}
            onSubmitPasswordLogin={handlePasswordLogin}
            onGoogleSignIn={handleGoogleSignIn}
            onSelectGoogleRole={setGooglePreferredRole}
            onCompleteGoogleOnboarding={handleCompleteGoogleOnboarding}
            onCancelGoogleOnboarding={() => {
              setPendingGoogleIdToken(null);
              setPendingGoogleProfile(null);
              setGooglePreferredRole(null);
              setAuthError(null);
            }}
            onClearAuthError={() => setAuthError(null)}
          />
        </Suspense>
      </MotionConfig>
    );
  }

  // Không gian làm việc đã đăng nhập (C2, C4, C5, E2, E3)
  const hasMobileExtraItems = allowedMenuItems.length > 4;
  const mobilePrimaryItems = hasMobileExtraItems
    ? allowedMenuItems.slice(0, 3)
    : allowedMenuItems.slice(0, 4);
  const mobileExtraItems = hasMobileExtraItems ? allowedMenuItems.slice(3) : [];
  const isActiveInMobileExtra = mobileExtraItems.some((item) => item.id === activeMenu);

  const AudienceIcon =
    effectiveAudience === 'SME'
      ? Building2
      : effectiveAudience === 'HKD'
      ? Store
      : UserCheck;

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-density={isInternalRole ? 'compact' : 'comfortable'}
        className="min-h-screen bg-background text-text-primary flex flex-col overflow-x-hidden"
      >
        {/* Liên kết bỏ qua điều hướng cho người dùng bàn phím */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-primary focus:text-white focus:rounded-sm focus:shadow-level-2"
        >
          Chuyển thẳng tới nội dung chính
        </a>

        {/* C4: Thanh đầu trang cố định chiều cao 64px (h-16), không xuống 2 dòng */}
        <header className="sticky top-0 z-40 h-16 bg-surface border-b border-border shadow-level-2 px-3 sm:px-4 lg:px-6 flex items-center print:hidden">
          <div className="max-w-[1440px] w-full mx-auto flex items-center justify-between gap-2 sm:gap-3 flex-nowrap min-w-0">
            {/* Thương hiệu (không bị xuống dòng) */}
            <a
              href="/tu-van"
              onClick={(e) => {
                e.preventDefault();
                navigateToMenu('ASK_TAX');
              }}
              className="inline-flex items-center gap-2.5 shrink-0 whitespace-nowrap rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              aria-label="Hiển Vinh — Về màn hình Hỏi đáp thuế"
            >
              <BrandMark size="sm" />
              <span className="text-base sm:text-lg font-bold tracking-tight text-text-primary font-display">
                Hiển Vinh
              </span>
            </a>

            {/* C2: Nút mở Tìm kiếm toàn cục (desktop/tablet hiện thanh tìm kiếm + Ctrl+K, mobile hiện nút biểu tượng) */}
            <div className="flex-1 flex justify-end md:justify-center min-w-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsGlobalSearchOpen(true)}
                aria-label="Tìm kiếm nhanh toàn hệ thống"
                className="hidden md:inline-flex w-full max-w-md !h-11 !justify-between !bg-surface-muted/70 hover:!bg-surface-muted !border-border !text-text-secondary !font-normal !px-3.5"
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <Search className="w-4 h-4 text-text-secondary shrink-0" aria-hidden="true" />
                  <span className="truncate text-sm">Tìm văn bản, cẩm nang, phiếu...</span>
                </span>
                <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 text-xs font-mono font-medium text-text-secondary bg-surface border border-border rounded">
                  Ctrl+K
                </kbd>
              </Button>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsGlobalSearchOpen(true)}
                aria-label="Mở tìm kiếm nhanh"
                className="md:hidden !min-w-[44px] !h-11 !px-2 text-text-secondary"
                icon={<Search className="w-5 h-5" />}
              />
            </div>

            {/* Cụm phải: Ngữ cảnh (Đối tượng · Ngày giao dịch · Đổi) + Chuông thông báo + Menu ảnh đại diện */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-nowrap">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setIsAvatarMenuOpen(false);
                  setIsNotifOpen(false);
                  setIsContextModalOpen(true);
                }}
                aria-label={`Đổi đối tượng (${formatAudienceLabel(effectiveAudience)}) và ngày giao dịch (${transactionDate})`}
                className="!h-11 !px-2.5 sm:!px-3 !bg-surface-muted/60 hover:!bg-surface-muted !border-border !text-text-primary shrink-0 whitespace-nowrap"
              >
                <span className="inline-flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm">
                  <AudienceIcon className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  <span className="hidden xl:inline font-semibold">
                    {getShortAudienceLabel(effectiveAudience)}
                  </span>
                  <span aria-hidden="true" className="hidden xl:inline text-text-disabled">
                    ·
                  </span>
                  <span className="hidden sm:inline tabular-nums font-medium text-text-secondary">
                    {transactionDate}
                  </span>
                  <SlidersHorizontal
                    className="w-3.5 h-3.5 text-primary sm:hidden"
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline text-primary font-semibold">Đổi</span>
                </span>
              </Button>

              {/* Chuông thông báo trong ứng dụng (vòng đời gói, thanh toán, hạn mức) */}
              {(() => {
                const notifications = billingMe?.notifications || [];
                const unreadCount = notifications.filter((n) => !n.isRead).length;
                return (
                  <div ref={notifMenuRef} className="relative shrink-0">
                    <Button
                      ref={notifTriggerRef}
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setIsAvatarMenuOpen(false);
                        setIsNotifOpen((prev) => !prev);
                      }}
                      aria-expanded={isNotifOpen}
                      aria-haspopup="menu"
                      aria-label={
                        unreadCount > 0
                          ? `Thông báo (${unreadCount} chưa đọc)`
                          : 'Thông báo tài khoản'
                      }
                      className="relative !min-w-[44px] !h-11 !px-2 !bg-surface !border-border shrink-0"
                    >
                      <Bell className="w-4 h-4 text-text-secondary" aria-hidden="true" />
                      {unreadCount > 0 && (
                        <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-danger text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                          {unreadCount > 9 ? '9+' : unreadCount}
                        </span>
                      )}
                    </Button>

                    {isNotifOpen && (
                      <div
                        role="menu"
                        aria-label="Thông báo trong ứng dụng"
                        className="absolute right-0 top-full mt-2 z-50 w-[calc(100vw-1.5rem)] max-w-sm bg-surface border border-border rounded-lg shadow-level-3 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
                          <span className="text-sm font-bold text-text-primary">
                            Thông báo ({unreadCount} mới)
                          </span>
                          {unreadCount > 0 && (
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<CheckCheck className="w-3.5 h-3.5" />}
                              onClick={handleMarkAllNotificationsRead}
                              className="!h-auto !min-h-0 !py-1 !px-2 text-xs"
                            >
                              Đã đọc tất cả
                            </Button>
                          )}
                        </div>

                        {notifications.length === 0 ? (
                          <p className="text-sm text-text-secondary py-3 text-center">
                            Chưa có thông báo mới về thuê bao hoặc hạn mức.
                          </p>
                        ) : (
                          <div className="max-h-72 overflow-y-auto space-y-2">
                            {notifications.slice(0, 10).map((item) => (
                              <div
                                key={item.id}
                                className={`rounded-md border p-2.5 text-xs space-y-1 ${
                                  item.isRead
                                    ? 'border-border bg-surface-muted/40 text-text-secondary'
                                    : 'border-primary-border bg-primary-soft/40 text-text-primary'
                                }`}
                              >
                                <div className="font-semibold text-text-primary">
                                  {item.title}
                                </div>
                                <p className="leading-relaxed">{item.message}</p>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="pt-2 border-t border-border">
                          <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            onClick={() => {
                              setIsNotifOpen(false);
                              navigateToMenu('BILLING_PLANS');
                            }}
                          >
                            Mở trang Gói dịch vụ & Thuê bao
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Menu ảnh đại diện */}
              <div ref={avatarMenuRef} className="relative shrink-0">
                <Button
                  ref={avatarTriggerRef}
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setIsNotifOpen(false);
                    setIsAvatarMenuOpen((prev) => !prev);
                  }}
                  aria-expanded={isAvatarMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Mở thông tin tài khoản và đăng xuất"
                  className="!h-11 !px-2 sm:!px-2.5 !bg-surface !border-border shrink-0"
                >
                  <span className="w-7 h-7 rounded-sm bg-primary text-white font-bold text-xs flex items-center justify-center shrink-0 font-display">
                    {getNameInitial(user.fullName)}
                  </span>
                  <span className="hidden lg:inline text-sm font-semibold text-text-primary max-w-[136px] truncate">
                    {user.fullName}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-text-secondary transition-transform duration-150 ${
                      isAvatarMenuOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </Button>

                {isAvatarMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Tài khoản người dùng"
                    className="absolute right-0 top-full mt-2 z-50 w-[calc(100vw-1.5rem)] max-w-xs bg-surface border border-border rounded-lg shadow-level-3 p-4 space-y-4"
                  >
                    <div className="space-y-1.5 pb-3.5 border-b border-border">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-primary">
                          {formatRoleLabel(user.role)}
                        </span>
                        {billingMe && !billingMe.subscription.isInternalBypass && (
                          <Badge
                            tone={
                              billingMe.subscription.planCode === 'SPECIAL'
                                ? 'accent'
                                : billingMe.subscription.planCode === 'ADVANCED'
                                  ? 'primary'
                                  : 'neutral'
                            }
                          >
                            {PLAN_CODE_LABELS[billingMe.subscription.planCode] ||
                              billingMe.subscription.planCode}
                          </Badge>
                        )}
                      </div>
                      <div className="text-base font-bold text-text-primary break-words">
                        {user.fullName}
                      </div>
                      <div className="text-sm text-text-secondary break-all">{user.email}</div>
                    </div>

                    <div className="space-y-2 text-sm text-text-secondary">
                      <div>
                        <span>Đơn vị:</span>{' '}
                        <strong className="text-text-primary">{user.organizationName}</strong>
                      </div>
                      <div>
                        <span>Mã số thuế:</span>{' '}
                        <span className="font-mono font-semibold text-text-primary">
                          {user.taxCode}
                        </span>
                      </div>
                      <div>
                        <span>Phạm vi kho dữ liệu:</span>{' '}
                        <strong className="text-text-primary">
                          {user.allowedVaults.map((v) => formatVaultLabel(v)).join(', ')}
                        </strong>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-border space-y-2">
                      <Button
                        variant="secondary"
                        fullWidth
                        onClick={() => {
                          setIsAvatarMenuOpen(false);
                          navigateToMenu('BILLING_PLANS');
                        }}
                        icon={<CreditCard className="w-4 h-4" />}
                      >
                        Gói dịch vụ và thuê bao
                      </Button>
                      <Button
                        variant="outline"
                        fullWidth
                        onClick={handleLogout}
                        icon={<LogOut className="w-4 h-4" />}
                      >
                        Đăng xuất
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Khung làm việc chính: Điều hướng 3 tầng (C4) + Vùng nội dung chính */}
        <div className="flex-1 flex max-w-[1440px] w-full mx-auto pb-20 md:pb-0 min-w-0">
          {/* Tầng 2 — Máy tính bảng (768px–1023px): Cột trái CHỈ biểu tượng + tooltip, không thanh đáy */}
          <aside
            aria-label="Điều hướng máy tính bảng"
            className="hidden md:flex lg:hidden flex-col shrink-0 w-[72px] p-2.5 bg-surface border-r border-border print:hidden"
          >
            <nav className="space-y-1.5" aria-label="Menu chính">
              {allowedMenuItems.map((item) => {
                const IconComp = item.icon;
                const isActive = activeMenu === item.id;
                return (
                  <Tooltip key={item.id} content={item.label} position="right">
                    <Button
                      variant="ghost"
                      fullWidth
                      onClick={() => navigateToMenu(item.id)}
                      aria-label={item.label}
                      aria-current={isActive ? 'page' : undefined}
                      className={`!px-0 !justify-center ${
                        isActive
                          ? '!bg-primary-soft !text-primary-text'
                          : '!text-text-secondary hover:!bg-surface-muted hover:!text-text-primary'
                      }`}
                    >
                      <IconComp
                        className={`w-5 h-5 shrink-0 ${
                          isActive ? 'text-primary' : 'text-text-secondary'
                        }`}
                        aria-hidden="true"
                      />
                    </Button>
                  </Tooltip>
                );
              })}
            </nav>
          </aside>

          {/* Tầng 3 — Máy tính (>=1024px): Cột trái đầy đủ, thu gọn được thành chỉ biểu tượng + tooltip */}
          <aside
            aria-label="Điều hướng máy tính"
            className={`hidden lg:flex lg:flex-col shrink-0 bg-surface border-r border-border transition-[width] duration-150 justify-between print:hidden ${
              isSidebarCollapsed ? 'w-[72px] p-2.5' : 'w-64 p-4'
            }`}
          >
            <nav className="space-y-1.5" aria-label="Menu chính">
              {allowedMenuItems.map((item) => {
                const IconComp = item.icon;
                const isActive = activeMenu === item.id;
                return (
                  <Tooltip
                    key={item.id}
                    content={item.label}
                    position="right"
                    disabled={!isSidebarCollapsed}
                  >
                    <Button
                      variant="ghost"
                      fullWidth
                      onClick={() => navigateToMenu(item.id)}
                      aria-label={isSidebarCollapsed ? item.label : undefined}
                      aria-current={isActive ? 'page' : undefined}
                      className={`${
                        isSidebarCollapsed
                          ? '!px-0 !justify-center'
                          : '!px-3.5 !justify-start'
                      } ${
                        isActive
                          ? '!bg-primary-soft !text-primary-text'
                          : '!text-text-secondary hover:!bg-surface-muted hover:!text-text-primary'
                      }`}
                    >
                      <IconComp
                        className={`w-5 h-5 shrink-0 ${
                          isActive ? 'text-primary' : 'text-text-secondary'
                        }`}
                        aria-hidden="true"
                      />
                      {!isSidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </Button>
                  </Tooltip>
                );
              })}
            </nav>

            <div className="space-y-3 pt-4 border-t border-border">
              {!isSidebarCollapsed && (
                <AdBannerSlot
                  slot="SIDEBAR_BOTTOM"
                  screen={activeMenu}
                  authToken={token}
                  userRole={user.role}
                  planCode={billingMe?.subscription.planCode}
                  onNavigateInternal={handleNavigateInternalPath}
                />
              )}

              <Tooltip
                content="Mở rộng menu"
                position="right"
                disabled={!isSidebarCollapsed}
              >
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => setIsSidebarCollapsed((prev) => !prev)}
                  aria-label={isSidebarCollapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
                  className={`${
                    isSidebarCollapsed
                      ? '!px-0 !justify-center'
                      : '!px-3.5 !justify-start'
                  } !text-text-secondary hover:!text-text-primary`}
                >
                  {isSidebarCollapsed ? (
                    <PanelLeftOpen className="w-5 h-5 shrink-0" aria-hidden="true" />
                  ) : (
                    <>
                      <PanelLeftClose className="w-5 h-5 shrink-0" aria-hidden="true" />
                      <span className="truncate">Thu gọn menu</span>
                    </>
                  )}
                </Button>
              </Tooltip>
            </div>
          </aside>

          {/* Vùng hiển thị màn hình chính với Suspense (C5) và chuyển cảnh nhẹ (E3) */}
          <main
            id="main-content"
            className="flex-1 min-w-0 p-3 sm:p-4 md:p-6 lg:p-8 overflow-y-auto overflow-x-hidden"
          >
            <Suspense fallback={<Skeleton variant="page" />}>
              <motion.div
                key={activeMenu}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
              >
                {activeMenu === 'ASK_TAX' && (
                  <AiOrchestratorView
                    token={token}
                    user={user}
                    transactionDate={transactionDate}
                    activeAudience={effectiveAudience}
                    onTicketCreated={() => refreshBillingState()}
                    onViewTickets={() => navigateToMenu('MY_TICKETS')}
                    planCode={billingMe?.subscription.planCode}
                    hasDirectExpertCall={Boolean(
                      billingMe?.subscription.isInternalBypass ||
                        billingMe?.plan.hasDirectExpertCall
                    )}
                    onRequireUpgrade={handleRequireUpgrade}
                    onOpenExpertCall={handleOpenExpertCall}
                    onNavigateInternal={handleNavigateInternalPath}
                    onUsageChanged={() => refreshBillingState()}
                  />
                )}

                {activeMenu === 'CALC_TAX' && (
                  <TaxCalculatorView
                    token={token}
                    user={user}
                    transactionDate={transactionDate}
                    activeAudience={effectiveAudience}
                    planCode={billingMe?.subscription.planCode}
                    onRequireUpgrade={handleRequireUpgrade}
                    onNavigateInternal={handleNavigateInternalPath}
                    onUsageChanged={() => refreshBillingState()}
                  />
                )}

                {activeMenu === 'HANDBOOK_DOCS' && (
                  <KnowledgeVaultsView
                    token={token}
                    user={user}
                    activeAudience={effectiveAudience}
                    targetSelection={knowledgeTarget}
                    onTargetSelectionConsumed={() => setKnowledgeTarget(null)}
                    planCode={billingMe?.subscription.planCode}
                    onRequireUpgrade={handleRequireUpgrade}
                    onNavigateInternal={handleNavigateInternalPath}
                  />
                )}

                {activeMenu === 'MY_TICKETS' && (
                  <AgentWorkspaceView
                    token={token}
                    user={user}
                    viewMode="CUSTOMER"
                    initialTicketCode={ticketTargetCode}
                    onInitialTicketConsumed={() => setTicketTargetCode(null)}
                    planCode={billingMe?.subscription.planCode}
                    hasDirectExpertCall={Boolean(
                      billingMe?.subscription.isInternalBypass ||
                        billingMe?.plan.hasDirectExpertCall
                    )}
                    slaText={billingMe?.plan.slaText}
                    onOpenExpertCall={handleOpenExpertCall}
                    onRequireUpgrade={handleRequireUpgrade}
                    onNavigateInternal={handleNavigateInternalPath}
                  />
                )}

                {activeMenu === 'BILLING_PLANS' && (
                  <BillingPlansView
                    token={token}
                    user={user}
                    billingMe={billingMe}
                    highlightPlan={highlightPlan}
                    onRefreshBilling={refreshBillingState}
                    onOpenExpertCall={() => handleOpenExpertCall()}
                    onRequireUpgrade={handleRequireUpgrade}
                    onNotify={(message, tone = 'info') =>
                      setAppToast({ message, variant: tone })
                    }
                  />
                )}

                {activeMenu === 'HANDLE_TICKETS' && canAccessStaffTickets && (
                  <AgentStaffWorkspaceView
                    token={token}
                    user={user}
                    initialTicketCode={ticketTargetCode}
                    onInitialTicketConsumed={() => setTicketTargetCode(null)}
                  />
                )}

                {activeMenu === 'DRAFT_CONTENT' && canAccessAdminCms && (
                  <AdminCmsView token={token} user={user} section="DRAFT_CONTENT" />
                )}

                {activeMenu === 'APPROVE_CONTENT' && canAccessAdminCms && (
                  <AdminCmsView token={token} user={user} section="APPROVE_CONTENT" />
                )}

                {activeMenu === 'LEGAL_UPDATE' && canAccessAdminCms && (
                  <AdminCmsView token={token} user={user} section="LEGAL_UPDATE" />
                )}

                {activeMenu === 'SYSTEM_ADMIN' && canAccessAdminCms && (
                  <AdminCmsView token={token} user={user} section="SYSTEM_ADMIN" />
                )}
              </motion.div>
            </Suspense>
          </main>
        </div>

        {/* Tầng 1 — Điện thoại (<768px): Thanh đáy 4 mục, mục còn lại nằm trong "Thêm" */}
        <nav
          aria-label="Điều hướng di động"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-surface border-t border-border shadow-level-2 px-1.5 py-1 print:hidden"
        >
          <div className="grid grid-cols-4 gap-1 max-w-lg mx-auto">
            {mobilePrimaryItems.map((item) => {
              const IconComp = item.icon;
              const isActive = activeMenu === item.id;
              return (
                <Button
                  key={item.id}
                  variant="ghost"
                  onClick={() => navigateToMenu(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`!flex-col !gap-1 !px-1 !py-1.5 !min-h-[52px] !h-auto !text-xs ${
                    isActive
                      ? '!bg-primary-soft !text-primary-text'
                      : '!text-text-secondary hover:!bg-surface-muted'
                  }`}
                >
                  <IconComp
                    className={`w-5 h-5 shrink-0 ${
                      isActive ? 'text-primary' : 'text-text-secondary'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate max-w-full font-semibold leading-tight">
                    {item.shortLabel}
                  </span>
                </Button>
              );
            })}

            {hasMobileExtraItems && (
              <div ref={mobileMoreRef} className="relative">
                <Button
                  ref={mobileMoreTriggerRef}
                  variant="ghost"
                  fullWidth
                  onClick={() => setIsMobileMoreOpen((prev) => !prev)}
                  aria-expanded={isMobileMoreOpen}
                  aria-haspopup="menu"
                  aria-label="Mở thêm các mục điều hướng"
                  className={`!flex-col !gap-1 !px-1 !py-1.5 !min-h-[52px] !h-auto !text-xs ${
                    isActiveInMobileExtra || isMobileMoreOpen
                      ? '!bg-primary-soft !text-primary-text'
                      : '!text-text-secondary hover:!bg-surface-muted'
                  }`}
                >
                  <MoreHorizontal className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span className="truncate max-w-full font-semibold leading-tight">Thêm</span>
                </Button>

                {isMobileMoreOpen && (
                  <div
                    role="menu"
                    aria-label="Các mục điều hướng khác"
                    className="absolute right-0 bottom-full mb-2 w-60 bg-surface border border-border rounded-lg shadow-level-3 p-2 space-y-1"
                  >
                    {mobileExtraItems.map((item) => {
                      const IconComp = item.icon;
                      const isActive = activeMenu === item.id;
                      return (
                        <Button
                          key={item.id}
                          variant="ghost"
                          fullWidth
                          onClick={() => navigateToMenu(item.id)}
                          aria-current={isActive ? 'page' : undefined}
                          className={`!justify-start !px-3 !py-2.5 ${
                            isActive
                              ? '!bg-primary-soft !text-primary-text'
                              : '!text-text-secondary hover:!bg-surface-muted hover:!text-text-primary'
                          }`}
                        >
                          <IconComp
                            className={`w-4 h-4 shrink-0 ${
                              isActive ? 'text-primary' : 'text-text-secondary'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate">{item.label}</span>
                        </Button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </nav>

        {/* Hộp thoại đổi Đối tượng và Ngày giao dịch */}
        <Modal
          open={isContextModalOpen}
          onClose={() => setIsContextModalOpen(false)}
          title="Đổi đối tượng và ngày giao dịch"
          description="Hệ thống áp dụng mức thuế và hiệu lực văn bản pháp luật theo ngày phát sinh giao dịch."
          size="sm"
        >
          <div className="space-y-4">
            {user.audienceLock === 'ALL' ? (
              <Select
                label="Đối tượng cần tư vấn"
                value={selectedAudienceForInternal}
                onChange={(e) =>
                  setSelectedAudienceForInternal(
                    e.target.value as 'SME' | 'HKD' | 'INDIVIDUAL'
                  )
                }
                options={[
                  { value: 'SME', label: 'Doanh nghiệp vừa và nhỏ' },
                  { value: 'HKD', label: 'Hộ kinh doanh' },
                  { value: 'INDIVIDUAL', label: 'Cá nhân nộp thuế thu nhập cá nhân' },
                ]}
              />
            ) : (
              <div className="space-y-1.5">
                <div className="text-sm font-semibold text-text-primary">
                  Đối tượng cần tư vấn
                </div>
                <div className="p-3 rounded-md bg-surface-muted border border-border text-sm text-text-primary font-medium">
                  {formatAudienceLabel(user.audienceLock)} (cố định theo tài khoản của bạn)
                </div>
              </div>
            )}

            <Input
              label="Ngày phát sinh giao dịch"
              type="date"
              value={transactionDate}
              onChange={(e) => setTransactionDate(e.target.value)}
              hint="Mặc định lấy theo ngày hiện tại (múi giờ Việt Nam)."
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setTransactionDate(getTodayHoChiMinhDate())}
                icon={<Calendar className="w-4 h-4" />}
              >
                Hôm nay ({getTodayHoChiMinhDate()})
              </Button>
              <Button variant="primary" onClick={() => setIsContextModalOpen(false)}>
                Xong
              </Button>
            </div>
          </div>
        </Modal>

        {/* C2: Hộp thoại Tìm kiếm toàn cục (chỉ tải chunk khi người dùng mở) */}
        {isGlobalSearchOpen && (
          <Suspense fallback={null}>
            <GlobalSearchModal
              open={isGlobalSearchOpen}
              onClose={() => setIsGlobalSearchOpen(false)}
              token={token}
              activeAudience={effectiveAudience}
              isStaffRole={canAccessStaffTickets}
              onSelect={handleGlobalSearchSelect}
            />
          </Suspense>
        )}

        {/* Hộp thoại nâng cấp gói thống nhất toàn ứng dụng (B5) */}
        <UpgradePaywallModal
          open={Boolean(paywallContext)}
          context={paywallContext}
          plans={allPlans}
          currentPlanCode={billingMe?.subscription.planCode || 'BASIC'}
          onClose={() => setPaywallContext(null)}
          onGoToPlans={(targetPlan) => {
            setHighlightPlan(targetPlan);
            navigateToMenu('BILLING_PLANS');
          }}
        />

        {/* Hộp thoại gọi trực tiếp chuyên gia thuế (C1–C3) */}
        <ExpertCallModal
          open={expertCallOpen}
          token={token}
          initialIssueSummary={expertCallInitialIssue}
          onClose={() => setExpertCallOpen(false)}
          onCallFinished={() => refreshBillingState()}
          onOpenTicketPage={() => navigateToMenu('MY_TICKETS')}
          onNotify={(message, tone = 'info') => setAppToast({ message, variant: tone })}
        />

        {/* Thông báo nổi toàn ứng dụng */}
        <Toast
          message={appToast?.message || null}
          variant={appToast?.variant || 'info'}
          onClose={() => setAppToast(null)}
        />
      </div>
    </MotionConfig>
  );
}
