'use client';

import * as RSlider from '@radix-ui/react-slider';
import * as RSwitch from '@radix-ui/react-switch';
import { Check, ChevronDown } from 'lucide-react';
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { useFormat, useT } from '@/i18n/provider';

const control =
  'w-full rounded-xl bg-white px-3.5 text-[15px] text-ink ring-1 ring-line-2 transition placeholder:text-ink-4 focus:outline-none focus:ring-2 focus:ring-ink aria-[invalid=true]:ring-danger disabled:opacity-60';

export function Field({ label, hint, error, children, htmlFor, optional }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; htmlFor?: string; optional?: boolean }) {
  const t = useT();
  const fmt = useFormat();
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="flex items-baseline justify-between text-[13px] font-semibold text-ink-2">
        <span>{label}</span>
        {optional && <span className="text-[11px] font-medium text-ink-4">{t.common.optional}</span>}
      </label>
      {children}
      {error ? (
        <p className="text-[13px] font-medium text-danger" role="alert">
          {fmt.validation(error)}
        </p>
      ) : hint ? (
        <p className="text-[12px] text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function Input({ className, invalid, ...rest }, ref) {
  return <input ref={ref} aria-invalid={invalid || undefined} className={cn(control, 'h-12', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(function Textarea({ className, invalid, ...rest }, ref) {
  return <textarea ref={ref} aria-invalid={invalid || undefined} className={cn(control, 'min-h-24 py-3 leading-relaxed', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <div className="relative">
      <select ref={ref} className={cn(control, 'h-12 appearance-none pr-10', className)} {...rest}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
    </div>
  );
});

export function Switch({ checked, onCheckedChange, label, description, disabled }: { checked: boolean; onCheckedChange: (v: boolean) => void; label: string; description?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <label htmlFor={id} className="min-w-0">
        <div className="text-[14px] font-semibold text-ink">{label}</div>
        {description && <div className="text-[12px] text-ink-3">{description}</div>}
      </label>
      <RSwitch.Root
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        className="relative h-7 w-12 shrink-0 rounded-full bg-ink/15 transition data-[state=checked]:bg-pitch disabled:opacity-50"
      >
        <RSwitch.Thumb className="block size-5 translate-x-1 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-6" />
      </RSwitch.Root>
    </div>
  );
}

export function Slider({ value, onChange, min = 0, max = 100, step = 1, label, format }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label: string; format?: (v: number) => string }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[13px] font-semibold text-ink-2">
        <span>{label}</span>
        <span className="tabular text-ink-3">{format ? format(value) : value}</span>
      </div>
      <RSlider.Root className="relative flex h-5 touch-none select-none items-center" value={[value]} min={min} max={max} step={step} onValueChange={(v) => onChange(v[0] ?? value)}>
        <RSlider.Track className="relative h-1.5 grow rounded-full bg-ink/10">
          <RSlider.Range className="absolute h-full rounded-full bg-ink" />
        </RSlider.Track>
        <RSlider.Thumb aria-label={label} aria-valuetext={format ? format(value) : String(value)} className="block size-5 rounded-full bg-white shadow-[0_0_0_2px_#14161a,0_2px_6px_rgb(0_0_0/0.2)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-lime" />
      </RSlider.Root>
    </div>
  );
}

/** Pill segmented control (single choice). */
export function Segmented<T extends string | number>({ options, value, onChange, size = 'md', className, ariaLabel }: { options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; size?: 'sm' | 'md'; className?: string; ariaLabel: string }) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cn('inline-flex rounded-full bg-ink/[0.06] p-1', className)}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded-full font-semibold transition',
            size === 'sm' ? 'px-3 py-1.5 text-[12px]' : 'px-4 py-2 text-[13px]',
            o.value === value ? 'bg-paper text-ink shadow-[var(--shadow-card)]' : 'text-ink-3 hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Large selectable card used in wizards and onboarding. */
export function ChoiceCard({ selected, onClick, title, description, icon, className, disabled, children }: { selected: boolean; onClick: () => void; title: ReactNode; description?: ReactNode; icon?: ReactNode; className?: string; disabled?: boolean; children?: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'group relative flex w-full flex-col items-start gap-2 rounded-2xl bg-paper p-4 text-left ring-1 transition duration-150',
        selected ? 'ring-2 ring-ink shadow-[var(--shadow-lift)]' : 'ring-line hover:ring-ink-3',
        disabled && 'opacity-50',
        className,
      )}
    >
      {selected && (
        <span className="absolute right-3 top-3 grid size-6 place-items-center rounded-full bg-lime text-ink">
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      )}
      {icon}
      <span className="pr-6 text-[15px] font-bold text-ink">{title}</span>
      {description && <span className="text-[13px] leading-snug text-ink-3">{description}</span>}
      {children}
    </button>
  );
}

export function Checkbox({ checked, onChange, label, id }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; id?: string }) {
  const auto = useId();
  const cid = id ?? auto;
  return (
    <label htmlFor={cid} className="flex cursor-pointer items-start gap-3 text-[13px] text-ink-2">
      <input id={cid} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md ring-1 ring-line-2 bg-white transition peer-checked:bg-ink peer-checked:ring-ink peer-focus-visible:ring-4 peer-focus-visible:ring-lime">
        {checked && <Check className="size-3.5 text-lime" strokeWidth={3} />}
      </span>
      <span>{label}</span>
    </label>
  );
}
