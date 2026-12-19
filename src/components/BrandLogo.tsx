import React from 'react';

interface BrandLogoProps {
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ variant = 'dark', size = 'md' }) => {
  const iconSize = size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-10 h-10' : 'w-8 h-8';
  const textSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';
  const primaryText = variant === 'light' ? 'text-white' : 'text-[#111111]';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <svg
        viewBox="0 0 64 64"
        className={`${iconSize} shrink-0`}
        aria-hidden="true"
      >
        <path
          d="M32 6L8 56h13l11-24 11 24h13L32 6z"
          fill={variant === 'light' ? '#FFFFFF' : '#111111'}
        />
        <path
          d="M6 56C20 40 36 28 56 22 40 31 26 42 15 56H6z"
          fill="var(--brand-accent, #ED111C)"
        />
      </svg>
      <span className={`font-display font-bold tracking-tight ${textSize} ${primaryText}`}>
        Afro-lancers<span className="text-[var(--brand-accent)]">.com</span>
      </span>
    </span>
  );
};
