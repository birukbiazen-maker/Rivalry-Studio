import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function Card({ className, interactive, ...rest }: HTMLAttributes<HTMLDivElement> & { interactive?: boolean }) {
  return (
    <div
      className={cn(
        'rounded-[var(--radius-card)] bg-paper shadow-[var(--shadow-card)] ring-1 ring-line/70',
        interactive && 'transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)]',
        className,
      )}
      {...rest}
    />
  );
}

type Tone = 'neutral' | 'pitch' | 'lime' | 'flare' | 'sky' | 'gold' | 'danger' | 'ink';
const tones: Record<Tone, string> = {
  neutral: 'bg-chalk-2 text-ink-2',
  pitch: 'bg-pitch-50 text-pitch',
  lime: 'bg-lime-50 text-[#4a6100] ring-1 ring-lime/60',
  flare: 'bg-flare-50 text-[#b33a0d]',
  sky: 'bg-sky-50 text-sky-700',
  gold: 'bg-gold-50 text-[#8a6200]',
  danger: 'bg-danger-50 text-danger',
  ink: 'bg-ink text-chalk',
};

export function Badge({ tone = 'neutral', className, children, icon }: { tone?: Tone; className?: string; children: ReactNode; icon?: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide', tones[tone], className)}>
      {icon}
      {children}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cn('animate-spin', className)} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-ink/[0.07]', className)} aria-hidden />;
}

/** `label` names the bar for screen readers (e.g. "Render progress"). */
export function ProgressBar({ value, label, className, tone = 'lime' }: { value: number; label: string; className?: string; tone?: 'lime' | 'pitch' }) {
  return (
    <div className={cn('h-2.5 w-full overflow-hidden rounded-full bg-ink/[0.08]', className)} role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div
        className={cn('h-full rounded-full transition-[width] duration-500 ease-out', tone === 'lime' ? 'bg-[linear-gradient(90deg,#a9d61a,#c6f432)]' : 'bg-pitch')}
        style={{ width: `${value > 0 ? Math.max(2, Math.min(100, value)) : 0}%` }}
      />
    </div>
  );
}

export function Avatar({ src, name, size = 40, className, ring }: { src?: string | null; name: string; size?: number; className?: string; ring?: string }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <span
      className={cn('relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-pitch text-chalk font-bold', className)}
      style={{ width: size, height: size, fontSize: size * 0.38, boxShadow: ring ? `0 0 0 2px #fffdf8, 0 0 0 4px ${ring}` : undefined }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="size-full object-cover" />
      ) : (
        <span aria-hidden>{initials}</span>
      )}
      <span className="sr-only">{name}</span>
    </span>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div>
      <div className="display text-3xl text-ink tabular">{value}</div>
      <div className="mt-1 text-xs font-semibold text-ink-3">{label}</div>
      {hint && <div className="mt-0.5 text-[11px] text-ink-4">{hint}</div>}
    </div>
  );
}

export function SectionTitle({ eyebrow, title, action, className }: { eyebrow?: string; title: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-4 flex items-end justify-between gap-4', className)}>
      <div>
        {eyebrow && <div className="eyebrow mb-1 text-ink-3">{eyebrow}</div>}
        <h2 className="display display-normal text-[26px] leading-none text-ink">{title}</h2>
      </div>
      {action}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-line-2 bg-paper px-1.5 py-0.5 font-mono text-[11px] text-ink-3">{children}</kbd>;
}
