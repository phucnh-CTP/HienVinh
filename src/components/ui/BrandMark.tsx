// src/components/ui/BrandMark.tsx
import React from 'react';

export interface BrandMarkProps {
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Biểu tượng nhận diện thương hiệu Hiển Vinh:
 * Khối hình học tối giản kết hợp trang sách luật thuế và dấu kiểm tin cậy.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({ size = 'md', className = '' }) => {
  const dim = size === 'sm' ? 'w-8 h-8' : 'w-10 h-10';
  return (
    <span
      className={`inline-flex items-center justify-center rounded-sm bg-primary text-white shrink-0 ${dim} ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={size === 'sm' ? 'w-5 h-5' : 'w-6 h-6'}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z" />
        <path d="M8 8h8" />
        <path d="M8 12h5" />
        <path d="m14.5 15.5 1.5 1.5 3-3" />
      </svg>
    </span>
  );
};
