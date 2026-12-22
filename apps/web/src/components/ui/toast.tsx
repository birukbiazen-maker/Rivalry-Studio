'use client';

import * as RToast from '@radix-ui/react-toast';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { clientLocale } from '@/i18n/client-locale';
import { localizeError } from '@/i18n/errors';
import { useT } from '@/i18n/provider';

type Tone = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  tone: Tone;
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
}

const Ctx = createContext<(t: Omit<Toast, 'id'>) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>) => setToasts((all) => [...all.slice(-2), { ...t, id: Date.now() + Math.random() }]), []);
  const Icon = { success: CheckCircle2, error: AlertTriangle, info: Info };
  const tr = useT();
  return (
    <Ctx.Provider value={push}>
      <RToast.Provider swipeDirection="down" duration={5000}>
        {children}
        {toasts.map((t) => {
          const I = Icon[t.tone];
          return (
            <RToast.Root
              key={t.id}
              onOpenChange={(open) => !open && setToasts((all) => all.filter((x) => x.id !== t.id))}
              className="flex items-start gap-3 rounded-2xl bg-ink p-4 pr-3 text-chalk shadow-[var(--shadow-pop)] animate-rise data-[swipe=end]:translate-y-full data-[state=closed]:opacity-0"
            >
              <I className={cn('mt-0.5 size-5 shrink-0', t.tone === 'success' ? 'text-lime' : t.tone === 'error' ? 'text-[#ff8a8a]' : 'text-[#9cc0ff]')} />
              <div className="min-w-0 flex-1">
                <RToast.Title className="text-[14px] font-semibold">{t.title}</RToast.Title>
                {t.description && <RToast.Description className="mt-0.5 text-[13px] text-chalk/70">{t.description}</RToast.Description>}
              </div>
              {t.action && (
                <RToast.Action altText={t.action.label} onClick={t.action.onClick} className="rounded-full bg-lime px-3 py-1 text-[12px] font-bold text-ink">
                  {t.action.label}
                </RToast.Action>
              )}
              <RToast.Close aria-label={tr.common.dismiss} className="rounded-full p-1 text-chalk/60 hover:text-chalk">
                <X className="size-4" />
              </RToast.Close>
            </RToast.Root>
          );
        })}
        <RToast.Viewport label={tr.common.notificationsRegion.replace(" (F8)", " ({hotkey})")} className="fixed bottom-24 left-1/2 z-[60] flex w-[min(92vw,420px)] -translate-x-1/2 flex-col gap-2 outline-none lg:bottom-6 lg:left-auto lg:right-6 lg:translate-x-0" />
      </RToast.Provider>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);

/** Shows an API/unknown error as a friendly toast. */
export function errorMessage(err: unknown) {
  // ApiError messages are already in the interface language (see lib/api.ts).
  return err instanceof Error ? err.message : localizeError('http_error', 'Something went wrong. Please try again.', clientLocale());
}
