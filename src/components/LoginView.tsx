// src/components/LoginView.tsx
import React, { useState, useEffect } from 'react';
import {
  Building2,
  Store,
  UserCheck,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  ShieldCheck,
  Scale,
  PhoneCall,
} from 'lucide-react';
import loginHeroWebp from '../assets/images/login-hero.webp';
import { RoleDirectoryAccount } from '../types.ts';
import { formatRoleLabel } from '../labels.ts';
import {
  Button,
  Input,
  Card,
  Alert,
  BrandMark,
} from './ui/index.ts';
import { AdBannerSlot } from './AdBannerSlot.tsx';

export interface LoginViewProps {
  isDemoMode: boolean;
  roleDirectory: RoleDirectoryAccount[];
  loginEmail: string;
  loginPassword: string;
  authError: string | null;
  authLoading: boolean;
  pendingGoogleIdToken: string | null;
  pendingGoogleProfile: { email: string; fullName: string } | null;
  googlePreferredRole: 'SME_USER' | 'HKD_USER' | 'INDIVIDUAL_USER' | null;
  onChangeEmail: (val: string) => void;
  onChangePassword: (val: string) => void;
  onSubmitPasswordLogin: (e?: React.FormEvent, overrideEmail?: string) => void;
  onGoogleSignIn: () => void;
  onSelectGoogleRole: (role: 'SME_USER' | 'HKD_USER' | 'INDIVIDUAL_USER') => void;
  onCompleteGoogleOnboarding: () => void;
  onCancelGoogleOnboarding: () => void;
  onClearAuthError: () => void;
}

const TRUST_POINTS = [
  {
    icon: Scale,
    title: 'Đúng hiệu lực văn bản theo ngày giao dịch',
    detail: 'Tự động đối chiếu điều khoản đang có hiệu lực tại thời điểm phát sinh nghiệp vụ.',
  },
  {
    icon: ShieldCheck,
    title: 'Ẩn thông tin cá nhân trước khi phân tích',
    detail: 'Mã số thuế, số điện thoại và thông tin định danh được che tự động.',
  },
  {
    icon: PhoneCall,
    title: 'Kết nối chuyên gia khi phát sinh rủi ro cao',
    detail: 'Chuyển thẳng tóm tắt vụ việc sang tư vấn viên hoặc chuyên gia thuế thẩm định.',
  },
];

export const LoginView: React.FC<LoginViewProps> = ({
  isDemoMode,
  roleDirectory,
  loginEmail,
  loginPassword,
  authError,
  authLoading,
  pendingGoogleIdToken,
  pendingGoogleProfile,
  googlePreferredRole,
  onChangeEmail,
  onChangePassword,
  onSubmitPasswordLogin,
  onGoogleSignIn,
  onSelectGoogleRole,
  onCompleteGoogleOnboarding,
  onCancelGoogleOnboarding,
  onClearAuthError,
}) => {
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isDemoRolesOpen, setIsDemoRolesOpen] = useState<boolean>(false);
  const [heroImgFailed, setHeroImgFailed] = useState<boolean>(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktopViewport(e.matches);
    setIsDesktopViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Yêu cầu D1: Chỉ hiện khối tài khoản demo khi biến môi trường VITE_DEMO_MODE=true
  const allowDemoUi =
    String(import.meta.env.VITE_DEMO_MODE || 'false').trim().toLowerCase() === 'true' &&
    isDemoMode &&
    roleDirectory.length > 0;

  const onboardingCards: Array<{
    role: 'SME_USER' | 'HKD_USER' | 'INDIVIDUAL_USER';
    title: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      role: 'SME_USER',
      title: 'Doanh nghiệp nhỏ',
      description:
        'Kế toán, chủ doanh nghiệp vừa và nhỏ kê khai thuế giá trị gia tăng và thu nhập doanh nghiệp.',
      icon: Building2,
    },
    {
      role: 'HKD_USER',
      title: 'Hộ kinh doanh',
      description: 'Chủ cửa hàng, hộ và cá nhân kinh doanh nộp thuế theo phương pháp kê khai.',
      icon: Store,
    },
    {
      role: 'INDIVIDUAL_USER',
      title: 'Cá nhân',
      description:
        'Người nộp thuế thu nhập cá nhân từ tiền lương, tiền công và các nguồn thu nhập khác.',
      icon: UserCheck,
    },
  ];

  return (
    <div className="min-h-screen bg-background text-text-primary flex items-center justify-center px-4 py-8 lg:p-8">
      <main className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
        {/* Cột trái (chỉ render trên desktop >= 1024px — đảm bảo đúng 1 thẻ H1 trong DOM) */}
        {isDesktopViewport && (
          <section
            aria-label="Giới thiệu nền tảng Hiển Vinh"
            className="flex lg:col-span-6 flex-col justify-between bg-surface border border-border rounded-xl p-8 shadow-level-1 space-y-6"
          >
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <BrandMark size="md" />
                <div className="text-lg font-bold tracking-tight text-text-primary font-display">
                  Hiển Vinh
                </div>
              </div>

              <div className="space-y-3">
                <h1 className="text-3xl font-bold tracking-tight text-text-primary font-display leading-tight">
                  Cẩm nang thực hành và tư vấn thuế Hiển Vinh
                </h1>
                <p className="text-base text-text-secondary leading-relaxed">
                  Tra cứu văn bản pháp luật, tính thuế chính xác và hỏi đáp đúng quy định cho doanh
                  nghiệp nhỏ, hộ kinh doanh và cá nhân nộp thuế.
                </p>
              </div>

              <ul className="space-y-3.5 pt-2">
                {TRUST_POINTS.map((point) => {
                  const IconComp = point.icon;
                  return (
                    <li key={point.title} className="flex items-start gap-3">
                      <span
                        className="w-9 h-9 rounded-sm bg-primary-soft text-primary flex items-center justify-center shrink-0 mt-0.5"
                        aria-hidden="true"
                      >
                        <IconComp className="w-4 h-4" />
                      </span>
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-sm font-bold text-text-primary">{point.title}</div>
                        <p className="text-sm text-text-secondary leading-relaxed">{point.detail}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Ảnh hero WebP (≤150 KB, không dùng lazy loading vì hiển thị ngay màn hình đầu) */}
            <div className="rounded-lg overflow-hidden border border-border bg-surface-muted aspect-[16/10]">
              {heroImgFailed ? (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-primary-soft/60 text-primary-text">
                  <Scale className="w-10 h-10 mb-2" aria-hidden="true" />
                  <div className="text-sm font-semibold">
                    Thư viện pháp luật và công cụ thực hành thuế Hiển Vinh
                  </div>
                </div>
              ) : (
                <img
                  src={loginHeroWebp}
                  alt="Bộ sách Luật thuế Việt Nam và máy tính bảng hiển thị biểu đồ doanh thu, số thuế phải nộp đặt trên bàn làm việc"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              )}
            </div>

            {/* Vị trí quảng cáo LOGIN_SIDE — chỉ hiện khi Quản trị viên chuyển chế độ cột bên đăng nhập sang Quảng cáo */}
            <AdBannerSlot slot="LOGIN_SIDE" screen="LOGIN" />
          </section>
        )}

        {/* Cột phải (trên di động/máy tính bảng hiện logo + H1 duy nhất + biểu mẫu) */}
        <section className="lg:col-span-6 flex flex-col justify-center">
          <div className="w-full max-w-md mx-auto space-y-6">
            {!isDesktopViewport && (
              <div className="text-center space-y-3">
                <div className="inline-flex items-center justify-center gap-2.5">
                  <BrandMark size="md" />
                  <span className="text-lg font-bold tracking-tight text-text-primary font-display">
                    Hiển Vinh
                  </span>
                </div>
                <h1 className="text-2xl font-bold tracking-tight text-text-primary font-display">
                  Cẩm nang thực hành và tư vấn thuế Hiển Vinh
                </h1>
                <p className="text-sm text-text-secondary leading-relaxed">
                  Tra cứu văn bản, tính thuế và hỏi đáp đúng quy định cho doanh nghiệp nhỏ, hộ kinh
                  doanh và cá nhân.
                </p>
              </div>
            )}

            {pendingGoogleIdToken ? (
              <Card>
                <div className="space-y-5">
                  <div className="space-y-1">
                    <h2 className="text-xl font-bold text-text-primary font-display">Bạn là ai?</h2>
                    <p className="text-sm text-text-secondary leading-relaxed">
                      {pendingGoogleProfile?.fullName
                        ? `Xin chào ${pendingGoogleProfile.fullName}, vui lòng chọn nhóm của bạn để hệ thống áp dụng đúng quy định thuế.`
                        : 'Vui lòng chọn nhóm của bạn để hệ thống áp dụng đúng quy định thuế.'}
                    </p>
                  </div>

                  <div className="space-y-3" role="radiogroup" aria-label="Bạn là ai?">
                    {onboardingCards.map((item) => {
                      const IconComp = item.icon;
                      const isSelected = googlePreferredRole === item.role;
                      return (
                        <Button
                          key={item.role}
                          variant="outline"
                          fullWidth
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => {
                            onSelectGoogleRole(item.role);
                            onClearAuthError();
                          }}
                          className={`!h-auto !py-4 !px-4 !justify-start !whitespace-normal text-left ${
                            isSelected
                              ? '!border-primary !bg-primary-soft !text-primary-text'
                              : '!border-border hover:!bg-surface-muted'
                          }`}
                        >
                          <div className="flex items-start gap-3.5 w-full">
                            <span
                              className={`w-10 h-10 rounded-sm flex items-center justify-center shrink-0 mt-0.5 ${
                                isSelected
                                  ? 'bg-primary text-white'
                                  : 'bg-surface-muted text-text-secondary'
                              }`}
                              aria-hidden="true"
                            >
                              <IconComp className="w-5 h-5" />
                            </span>
                            <span className="flex-1 min-w-0 space-y-1">
                              <span className="text-base font-bold flex items-center justify-between gap-2 text-text-primary">
                                <span>{item.title}</span>
                                {isSelected && (
                                  <CheckCircle2
                                    className="w-5 h-5 text-primary shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                              </span>
                              <span className="block text-sm font-normal text-text-secondary leading-relaxed">
                                {item.description}
                              </span>
                            </span>
                          </div>
                        </Button>
                      );
                    })}
                  </div>

                  {authError && <Alert variant="danger">{authError}</Alert>}

                  <div className="space-y-2.5 pt-1">
                    <Button
                      type="button"
                      variant="primary"
                      size="lg"
                      fullWidth
                      loading={authLoading}
                      disabled={!googlePreferredRole}
                      onClick={onCompleteGoogleOnboarding}
                    >
                      {authLoading ? 'Đang thiết lập tài khoản...' : 'Tiếp tục'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      fullWidth
                      disabled={authLoading}
                      onClick={onCancelGoogleOnboarding}
                    >
                      Quay lại đăng nhập
                    </Button>
                  </div>
                </div>
              </Card>
            ) : (
              <Card>
                <div className="space-y-6">
                  <div className="space-y-1">
                    <h2 className="text-xl font-bold text-text-primary font-display">
                      Đăng nhập hệ thống
                    </h2>
                    <p className="text-sm text-text-secondary">
                      Sử dụng tài khoản đã đăng ký hoặc tài khoản Google của bạn.
                    </p>
                  </div>

                  <form onSubmit={(e) => onSubmitPasswordLogin(e)} className="space-y-4">
                    <Input
                      id="login-email-input"
                      label="Email"
                      type="email"
                      required
                      autoComplete="email"
                      value={loginEmail}
                      onChange={(e) => onChangeEmail(e.target.value)}
                      placeholder="Nhập địa chỉ email của bạn"
                    />

                    <Input
                      id="login-password-input"
                      label="Mật khẩu"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => onChangePassword(e.target.value)}
                      placeholder="Nhập mật khẩu"
                      rightElement={
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                          className="!px-2.5 text-text-secondary"
                          icon={
                            showPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )
                          }
                        >
                          {showPassword ? 'Ẩn' : 'Hiện'}
                        </Button>
                      }
                    />

                    {authError && <Alert variant="danger">{authError}</Alert>}

                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      fullWidth
                      loading={authLoading}
                    >
                      {authLoading ? 'Đang đăng nhập...' : 'Đăng nhập'}
                    </Button>
                  </form>

                  <div className="flex items-center gap-3">
                    <div className="h-px flex-1 bg-border" />
                    <span className="text-sm text-text-secondary">Hoặc</span>
                    <div className="h-px flex-1 bg-border" />
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    fullWidth
                    onClick={onGoogleSignIn}
                    disabled={authLoading}
                  >
                    Đăng nhập bằng Google
                  </Button>
                </div>
              </Card>
            )}

            {/* Yêu cầu D1: Chỉ hiện khối tài khoản demo khi VITE_DEMO_MODE=true */}
            {allowDemoUi && !pendingGoogleIdToken && (
              <div className="bg-surface border border-border rounded-lg overflow-hidden shadow-level-1">
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => setIsDemoRolesOpen((prev) => !prev)}
                  aria-expanded={isDemoRolesOpen}
                  className="!justify-between !rounded-none !px-4 !py-3 text-text-primary"
                  iconRight={
                    <ChevronDown
                      className={`w-4 h-4 text-text-secondary transition-transform duration-150 ${
                        isDemoRolesOpen ? 'rotate-180' : ''
                      }`}
                    />
                  }
                >
                  Dùng thử theo vai trò
                </Button>

                {isDemoRolesOpen && (
                  <div className="px-4 pb-4 pt-3 border-t border-border space-y-2.5">
                    <p className="text-sm text-text-secondary">
                      Chọn một vai trò để điền nhanh địa chỉ email dùng thử:
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      {roleDirectory.map((acc) => {
                        const selected = loginEmail === acc.email;
                        return (
                          <Button
                            key={acc.email}
                            variant="outline"
                            fullWidth
                            onClick={() => {
                              onChangeEmail(acc.email);
                              onClearAuthError();
                            }}
                            className={`!h-auto !py-2.5 !px-3.5 !justify-between !whitespace-normal text-left ${
                              selected
                                ? '!border-primary !bg-primary-soft !text-primary-text'
                                : '!border-border'
                            }`}
                          >
                            <span className="min-w-0">
                              <span className="block text-sm font-bold text-text-primary truncate">
                                {formatRoleLabel(acc.role)}
                              </span>
                              <span className="block text-sm font-normal text-text-secondary truncate">
                                {acc.email}
                              </span>
                            </span>
                            {selected && (
                              <CheckCircle2
                                className="w-4 h-4 text-primary shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
};

export default LoginView;
