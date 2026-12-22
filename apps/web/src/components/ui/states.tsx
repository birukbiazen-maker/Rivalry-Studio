'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { OfflineArt, PitchArt } from '../illustrations';
import { Button } from './button';
import { Skeleton } from './primitives';
import { useT } from '@/i18n/provider';

export function EmptyState({ art, title, body, action, className }: { art?: ReactNode; title: string; body: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center rounded-[var(--radius-card)] border border-dashed border-line-2 bg-paper/60 px-6 py-12 text-center', className)}>
      <div className="mb-4 w-40">{art ?? <PitchArt />}</div>
      <h3 className="display display-normal text-[22px] text-ink">{title}</h3>
      <p className="mt-1.5 max-w-sm text-[14px] leading-relaxed text-ink-3">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ title, error, onRetry, className }: { title?: string; error?: unknown; onRetry?: () => void; className?: string }) {
  const t = useT();
  const message = error instanceof Error ? error.message : t.common.loadFailed;
  return (
    <div role="alert" className={cn('flex flex-col items-center rounded-[var(--radius-card)] bg-paper px-6 py-10 text-center ring-1 ring-line', className)}>
      <OfflineArt className="mb-3 w-32" />
      <h3 className="text-[17px] font-bold text-ink">{title ?? t.common.didntLoad}</h3>
      <p className="mt-1 max-w-sm text-[14px] text-ink-3">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          {t.common.tryAgain}
        </Button>
      )}
    </div>
  );
}

export function ListSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  const t = useT();
  return (
    <div className={cn('space-y-4', className)} aria-busy aria-label={t.common.loading}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="rounded-[var(--radius-card)] bg-paper p-4 ring-1 ring-line/70">
          <div className="flex items-center gap-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-1/3" />
              <Skeleton className="h-3 w-1/5" />
            </div>
          </div>
          <Skeleton className="mt-4 h-48 w-full rounded-2xl" />
        </div>
      ))}
    </div>
  );
}
