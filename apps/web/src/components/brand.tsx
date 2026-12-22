'use client';

import Link from 'next/link';
import { cn } from '@/lib/cn';
import { useT } from '@/i18n/provider';

/** Brand mark: two halves of a match ball split by a slash. */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden>
      <defs>
        <clipPath id="rv-c">
          <circle cx="20" cy="20" r="18" />
        </clipPath>
      </defs>
      <g clipPath="url(#rv-c)">
        <rect width="40" height="40" fill="#0E5C3A" />
        <path d="M26 -2 L44 -2 L44 42 L10 42 Z" fill="#C6F432" />
        <path d="M23.5 -2 L27.5 -2 L13.5 42 L9.5 42 Z" fill="#14161A" />
      </g>
      <circle cx="20" cy="20" r="18" fill="none" stroke="#14161A" strokeWidth="2.5" />
    </svg>
  );
}

export function Wordmark({ className, inverse }: { className?: string; inverse?: boolean }) {
  const { wordmarkName: name, wordmarkAccent: accent } = useT().brand;
  return (
    <span className={cn('display whitespace-nowrap text-[26px] leading-none tracking-[0.01em]', inverse ? 'text-chalk' : 'text-ink', className)}>
      {name} <span className={inverse ? 'text-lime' : 'text-pitch'}>{accent}</span>
    </span>
  );
}

export function Logo({ href = '/', inverse, className }: { href?: string; inverse?: boolean; className?: string }) {
  const t = useT();
  return (
    <Link href={href} className={cn('inline-flex items-center gap-2', className)} aria-label={t.brand.home}>
      <LogoMark />
      <Wordmark inverse={inverse} />
    </Link>
  );
}
