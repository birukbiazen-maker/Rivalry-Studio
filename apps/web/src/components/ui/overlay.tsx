'use client';

import * as RDialog from '@radix-ui/react-dialog';
import * as RMenu from '@radix-ui/react-dropdown-menu';
import * as RTooltip from '@radix-ui/react-tooltip';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { useT } from '@/i18n/provider';

/** `reading`: a long text with nothing to press in it, so the text itself takes the focus and scrolls with the arrow keys. */
export function Dialog({ open, onOpenChange, title, description, children, footer, size = 'md', reading }: { open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; description?: ReactNode; children?: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg'; reading?: boolean }) {
  const closeLabel = useT().common.close;
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-[2px] data-[state=open]:animate-[fade-in_.15s_ease-out]" />
        <RDialog.Content
          className={cn(
            'fixed z-50 flex max-h-[92dvh] flex-col bg-paper shadow-[var(--shadow-pop)] focus:outline-none',
            // Bottom sheet on phones, centred dialog from sm up.
            'inset-x-0 bottom-0 rounded-t-3xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl',
            size === 'sm' ? 'sm:w-[420px]' : size === 'lg' ? 'sm:w-[720px]' : 'sm:w-[540px]',
            'animate-rise',
          )}
        >
          <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-ink/15 sm:hidden" aria-hidden />
          <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-5">
            <div>
              <RDialog.Title className="display display-normal text-[24px] leading-tight text-ink">{title}</RDialog.Title>
              {description && <RDialog.Description className="mt-1 text-[14px] text-ink-3">{description}</RDialog.Description>}
            </div>
            <RDialog.Close className="grid size-9 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-ink/5 hover:text-ink" aria-label={closeLabel}>
              <X className="size-5" />
            </RDialog.Close>
          </div>
          <div className="overflow-y-auto px-6 pb-2" tabIndex={reading ? 0 : undefined}>{children}</div>
          {footer && <div className="safe-bottom flex flex-col-reverse gap-2 border-t border-line px-6 pt-4 sm:flex-row sm:justify-end">{footer}</div>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function Menu({ trigger, items, align = 'end' }: { trigger: ReactNode; items: { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean }[]; align?: 'start' | 'end' }) {
  return (
    <RMenu.Root>
      <RMenu.Trigger asChild>{trigger}</RMenu.Trigger>
      <RMenu.Portal>
        <RMenu.Content align={align} sideOffset={6} className="z-50 min-w-48 rounded-2xl bg-paper p-1.5 shadow-[var(--shadow-pop)] animate-rise">
          {items.map((it) => (
            <RMenu.Item
              key={it.label}
              disabled={it.disabled}
              onSelect={it.onSelect}
              className={cn(
                'flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-[14px] font-medium outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-ink/[0.06]',
                it.danger ? 'text-danger' : 'text-ink',
              )}
            >
              {it.icon}
              {it.label}
            </RMenu.Item>
          ))}
        </RMenu.Content>
      </RMenu.Portal>
    </RMenu.Root>
  );
}

export function Tooltip({ content, children }: { content: ReactNode; children: ReactNode }) {
  return (
    <RTooltip.Provider delayDuration={250}>
      <RTooltip.Root>
        <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
        <RTooltip.Portal>
          <RTooltip.Content sideOffset={6} className="z-50 max-w-64 rounded-lg bg-ink px-2.5 py-1.5 text-[12px] font-medium text-chalk shadow-lg">
            {content}
            <RTooltip.Arrow className="fill-ink" />
          </RTooltip.Content>
        </RTooltip.Portal>
      </RTooltip.Root>
    </RTooltip.Provider>
  );
}
