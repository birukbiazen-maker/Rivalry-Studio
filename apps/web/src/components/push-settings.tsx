'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Switch } from '@/components/ui/form';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { currentSubscription, disablePush, enablePush, type PushConfig, pushSupported } from '@/lib/push';
import { useT } from '@/i18n/provider';

/** "Push notifications on this device" — hidden when the server has push turned off. */
export function PushSettings() {
  const toast = useToast();
  const t = useT();
  const config = useQuery({ queryKey: ['push-config'], queryFn: () => api<PushConfig>('/push/config'), staleTime: 5 * 60_000 });
  const [state, setState] = useState<'loading' | 'unsupported' | 'blocked' | 'on' | 'off'>('loading');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pushSupported()) return setState('unsupported');
    if (Notification.permission === 'denied') return setState('blocked');
    void currentSubscription().then((s) => setState(s ? 'on' : 'off'));
  }, []);

  if (!config.data?.enabled || !config.data.publicKey) return null;
  const publicKey = config.data.publicKey;

  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      if (on) {
        const result = await enablePush(publicKey);
        setState(result === 'on' ? 'on' : 'blocked');
        if (result === 'on') toast({ tone: 'success', title: t.push.on, description: t.push.onBody });
      } else {
        await disablePush();
        setState('off');
      }
    } catch (e) {
      toast({ tone: 'error', title: t.push.failed, description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 rounded-2xl bg-paper p-4 ring-1 ring-line">
      <Switch
        label={t.push.label}
        description={t.push.description}
        checked={state === 'on'}
        disabled={busy || state === 'loading' || state === 'unsupported' || state === 'blocked'}
        onCheckedChange={(v) => void toggle(v)}
      />
      {state === 'unsupported' && (
        <p className="mt-2 text-[13px] text-ink-3">{t.push.unsupported}</p>
      )}
      {state === 'blocked' && <p className="mt-2 text-[13px] text-ink-3">{t.push.blocked}</p>}
    </div>
  );
}
