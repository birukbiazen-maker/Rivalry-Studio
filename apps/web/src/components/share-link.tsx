'use client';

import { Copy, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '@/i18n/provider';
import { Button } from './ui/button';
import { Input } from './ui/form';
import { errorMessage, useToast } from './ui/toast';

/** A link for friends: to read, to send with the phone's own share sheet, and to copy. */
export function ShareLink({ path, label, text }: { path: string; label: string; text: string }) {
  const words = useT();
  const t = words.friendFan;
  const toast = useToast();
  const url = `${window.location.origin}${path}`;
  const [canSend, setCanSend] = useState(false);
  useEffect(() => setCanSend(typeof navigator.share === 'function'), []);
  const run = async (how: () => Promise<void>, done?: string) => {
    try {
      await how();
      if (done) toast({ tone: 'success', title: done, description: words.post.linkCopiedBody });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast({ tone: 'error', title: t.notSent, description: errorMessage(e) });
    }
  };
  return (
    <div className="space-y-2">
      <Input readOnly aria-label={label} value={url} onFocus={(e) => e.target.select()} className="text-[13px]" />
      <div className="flex flex-wrap gap-2">
        {canSend && (
          <Button size="sm" variant="accent" icon={<Send className="size-4" aria-hidden />} onClick={() => void run(() => navigator.share({ title: 'SceneAi', text, url }))}>
            {t.send}
          </Button>
        )}
        <Button size="sm" variant={canSend ? 'secondary' : 'accent'} icon={<Copy className="size-4" aria-hidden />} onClick={() => void run(() => navigator.clipboard.writeText(url), words.common.linkCopied)}>
          {words.common.copyLink}
        </Button>
      </div>
    </div>
  );
}
