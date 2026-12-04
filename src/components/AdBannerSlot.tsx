// src/components/AdBannerSlot.tsx
// Khung hiển thị banner quảng cáo cố định theo vị trí (D1–D5).
// - Luôn có nhãn "Quảng cáo" rõ ràng và nút đóng (×) trong phiên.
// - Tuân thủ giới hạn tần suất theo ngày, không giật bố cục (khung cố định), tự thu gọn khi lỗi ảnh.
// - Không hiển thị với Gói Đặc biệt, vai trò nội bộ, hoặc bản in (no-print).

import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { Button } from './ui/index.ts';
import type { AdSlotCode, PlanCode, UserRole } from '../types.ts';

interface ServedBanner {
  bannerCode: string;
  internalTitle: string;
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  targetUrl: string;
  altText: string;
  slotCode: AdSlotCode;
  isHouseAd: boolean;
}

interface AdBannerSlotProps {
  slot: AdSlotCode;
  screen: string;
  authToken?: string | null;
  userRole?: UserRole | null;
  planCode?: PlanCode | null;
  onNavigateInternal?: (path: string) => void;
  className?: string;
}

const INTERNAL_ROLES = new Set(['AGENT', 'EDITOR', 'EXPERT', 'ADMIN']);

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function isDismissedInSession(slot: AdSlotCode, bannerCode: string): boolean {
  try {
    return sessionStorage.getItem(`hv_ad_dismissed_${slot}_${bannerCode}`) === '1';
  } catch {
    return false;
  }
}

function markDismissedInSession(slot: AdSlotCode, bannerCode: string): void {
  try {
    sessionStorage.setItem(`hv_ad_dismissed_${slot}_${bannerCode}`, '1');
  } catch {
    // ignore storage restriction
  }
}

function getDailyImpressionsCount(bannerCode: string): number {
  try {
    const raw = localStorage.getItem(`hv_ad_cap_${getTodayKey()}_${bannerCode}`);
    return Number(raw || 0);
  } catch {
    return 0;
  }
}

function incrementDailyImpressionsCount(bannerCode: string): void {
  try {
    const key = `hv_ad_cap_${getTodayKey()}_${bannerCode}`;
    const current = Number(localStorage.getItem(key) || 0);
    localStorage.setItem(key, String(current + 1));
  } catch {
    // ignore storage restriction
  }
}

export const AdBannerSlot: React.FC<AdBannerSlotProps> = ({
  slot,
  screen,
  authToken,
  userRole,
  planCode,
  onNavigateInternal,
  className = '',
}) => {
  const [banner, setBanner] = useState<ServedBanner | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const impressionSentRef = useRef<string | null>(null);

  const clientBlocked =
    (userRole && INTERNAL_ROLES.has(userRole)) || planCode === 'SPECIAL';

  useEffect(() => {
    if (clientBlocked) {
      setBanner(null);
      return;
    }

    let cancelled = false;
    setDismissed(false);
    setImageFailed(false);

    const headers: Record<string, string> = {};
    if (authToken) headers.Authorization = `Bearer ${authToken}`;

    fetch(`/api/v1/ads/serve?slot=${encodeURIComponent(slot)}&screen=${encodeURIComponent(screen)}`, {
      headers,
    })
      .then((res) => (res.ok ? res.json() : { banner: null }))
      .then((data) => {
        if (cancelled) return;
        const served: ServedBanner | null = data?.banner || null;
        const cap = Number(data?.frequencyCapPerDay || 3);
        if (!served) {
          setBanner(null);
          return;
        }
        if (isDismissedInSession(slot, served.bannerCode)) {
          setBanner(null);
          return;
        }
        if (getDailyImpressionsCount(served.bannerCode) >= cap) {
          setBanner(null);
          return;
        }
        setBanner(served);
      })
      .catch(() => {
        if (!cancelled) setBanner(null);
      });

    return () => {
      cancelled = true;
    };
  }, [slot, screen, authToken, clientBlocked, planCode]);

  useEffect(() => {
    if (!banner || dismissed || imageFailed) return;
    if (impressionSentRef.current === `${slot}:${banner.bannerCode}`) return;
    impressionSentRef.current = `${slot}:${banner.bannerCode}`;
    incrementDailyImpressionsCount(banner.bannerCode);

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    fetch('/api/v1/ads/event', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        bannerCode: banner.bannerCode,
        slotCode: slot,
        eventType: 'IMPRESSION',
      }),
    }).catch(() => {
      // silent fail
    });
  }, [banner, dismissed, imageFailed, slot, authToken]);

  if (clientBlocked || !banner || dismissed || imageFailed) {
    return null;
  }

  const isCompactCard = slot === 'SIDEBAR_BOTTOM' || slot === 'TICKET_SIDE' || slot === 'LOGIN_SIDE';
  const isInternalLink = banner.targetUrl.startsWith('/');

  const trackClick = () => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    fetch('/api/v1/ads/event', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        bannerCode: banner.bannerCode,
        slotCode: slot,
        eventType: 'CLICK',
      }),
    }).catch(() => {
      // silent fail
    });
  };

  const handleInternalClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    trackClick();
    if (isInternalLink && onNavigateInternal) {
      e.preventDefault();
      onNavigateInternal(banner.targetUrl);
    }
  };

  return (
    <aside
      aria-label="Quảng cáo"
      className={`no-print relative overflow-hidden rounded-md border border-border bg-surface shadow-level-1 ${className}`}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-border bg-surface-muted/70">
        <span className="text-xs font-semibold text-text-secondary">
          Quảng cáo{banner.isHouseAd ? ' · Giới thiệu gói' : ''}
        </span>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Đóng quảng cáo"
          onClick={() => {
            markDismissedInSession(slot, banner.bannerCode);
            setDismissed(true);
          }}
          className="!min-h-[28px] !min-w-[28px] !px-1 !py-0.5 text-text-secondary"
          icon={<X className="w-3.5 h-3.5" />}
        />
      </div>

      <a
        href={banner.targetUrl}
        target={isInternalLink ? undefined : '_blank'}
        rel={isInternalLink ? undefined : 'noopener sponsored'}
        onClick={handleInternalClick}
        className="group block relative focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <div
          className={`relative w-full overflow-hidden bg-surface-muted ${
            isCompactCard ? 'aspect-[16/10] max-h-[190px]' : 'aspect-[16/3] min-h-[84px] max-h-[124px]'
          }`}
        >
          <img
            src={banner.imageUrl}
            alt={banner.altText}
            width={banner.imageWidth}
            height={banner.imageHeight}
            loading="lazy"
            onError={() => setImageFailed(true)}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-text-primary/80 via-text-primary/55 to-transparent flex items-center p-3 sm:p-4">
            <div className="max-w-xl space-y-1">
              <p className="text-xs sm:text-sm font-bold text-white leading-snug line-clamp-2">
                {banner.altText}
              </p>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent-soft underline underline-offset-2 group-hover:text-white">
                {isInternalLink ? 'Tìm hiểu thêm' : 'Xem chi tiết'}
                {!isInternalLink && <ExternalLink className="w-3 h-3" aria-hidden="true" />}
              </span>
            </div>
          </div>
        </div>
      </a>
    </aside>
  );
};
