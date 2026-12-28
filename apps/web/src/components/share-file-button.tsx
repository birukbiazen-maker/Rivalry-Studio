'use client';

import { Loader2, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from './ui/button';
import { errorMessage, useToast } from './ui/toast';
import { fetchBlob } from '@/lib/api';
import { useT } from '@/i18n/provider';

const FILES = { VIDEO: ['mp4', 'video/mp4'], MEME: ['png', 'image/png'], IMAGE: ['png', 'image/png'] } as const;
export type ShareableKind = keyof typeof FILES;

/** A saved creation's file, for its owner. */
export const creationFile = (projectId: string) => () => fetchBlob(`/studio/projects/${projectId}/export`);

/** Whether this browser can hand a file of this kind to other apps (phones mostly; not most in-app browsers). */
export function useCanShareFile(kind: string): boolean {
  const [can, setCan] = useState(false);
  useEffect(() => {
    const type = FILES[kind as ShareableKind];
    try {
      setCan(!!type && !!navigator.canShare?.({ files: [new File(['x'], `x.${type[0]}`, { type: type[1] })] }));
    } catch {
      setCan(false);
    }
  }, [kind]);
  return can;
}

/**
 * Sends the video or meme itself to Telegram, TikTok, WhatsApp… through the phone's share
 * sheet. Hidden where that isn't possible (Download is always there). The file is fetched
 * on the tap, not before, to save people's data; if that takes longer than the browser
 * allows a tap to count for, the button asks for one more.
 */
export function ShareFileButton({ load, name, kind, title, onSent, ...button }: { load: () => Promise<Blob>; name: string; kind: string; title: string; onSent?: () => void } & Pick<React.ComponentProps<typeof Button>, 'size' | 'variant' | 'className'>) {
  const t = useT().common;
  const toast = useToast();
  const can = useCanShareFile(kind);
  const [state, setState] = useState<'idle' | 'loading' | 'ready'>('idle');
  const file = useRef<File | null>(null);
  // Another creation (or an edited meme) is another file.
  useEffect(() => {
    file.current = null;
    setState('idle');
  }, [name]);
  if (!can) return null;
  const send = async () => {
    try {
      if (!file.current) {
        setState('loading');
        const [ext, type] = FILES[kind as ShareableKind];
        file.current = new File([await load()], `sceneai-${name}.${ext}`, { type });
      }
      await navigator.share({ files: [file.current], title, text: title });
      setState('idle');
      onSent?.();
    } catch (e) {
      const problem = (e as Error).name;
      // The tap expired while the file was loading: it is here now, so the next tap is instant.
      if (problem === 'NotAllowedError' && file.current) return setState('ready');
      setState('idle');
      if (problem !== 'AbortError') toast({ tone: 'error', title: t.couldNotShareFile, description: errorMessage(e) });
    }
  };
  return (
    <Button {...button} icon={state === 'loading' ? <Loader2 className="size-4 animate-spin" /> : <Share2 className="size-4" />} disabled={state === 'loading'} onClick={() => void send()}>
      <span aria-live="polite">{state === 'loading' ? t.gettingFile : state === 'ready' ? t.tapToShare : kind === 'VIDEO' ? t.shareVideo : t.sharePicture}</span>
    </Button>
  );
}
