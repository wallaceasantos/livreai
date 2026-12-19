import React from 'react';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASS: Record<NonNullable<BrandMarkProps['size']>, string> = {
  sm: 'text-[1.3rem]',
  md: 'text-[1.65rem]',
  lg: 'text-[2.1rem]',
};

export function BrandMark({ size = 'md', className = '' }: BrandMarkProps) {
  return (
    <span
      className={`inline-flex items-baseline whitespace-nowrap font-display leading-none tracking-[-0.025em] text-paper ${SIZE_CLASS[size]} ${className}`}
    >
      <span>Livre</span>
      <span className="ml-[0.2em] font-mono text-[0.44em] font-medium uppercase leading-none tracking-[0.2em] text-acid">
        AI
      </span>
    </span>
  );
}
