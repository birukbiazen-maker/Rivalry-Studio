'use client';

import { FileAudio, Mic, RotateCcw, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { cn } from '@/lib/cn';
import { useT } from '@/i18n/provider';

/** The longest take: the longest a scene can be. */
const MAX_SECONDS = 20;
/** What the browser can record, best first: WebM/Opus (Chrome, Firefox), MP4 (Safari). */
const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
const EXT: Record<string, string> = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' };

type State = { kind: 'idle' } | { kind: 'asking' } | { kind: 'recording'; started: number } | { kind: 'review'; blob: Blob; url: string; name: string } | { kind: 'error'; message: string };

const clock = (s: number) => `0:${String(Math.min(MAX_SECONDS, Math.floor(s))).padStart(2, '0')}`;

/**
 * Records the fan's own voice-over for one scene, with the scene's line to read. Nothing
 * is sent until the fan has confirmed it is their own voice and chosen to use the take
 * (or a file). The server cleans it up (silence trimmed, levelled to the music).
 */
export function VoiceRecorder({ open, onOpenChange, script, language, sending, onUse }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  script: string;
  language: string;
  sending: boolean;
  onUse: (audio: Blob, name: string) => void;
}) {
  const t = useT().videoEditor;
  const [agreed, setAgreed] = useState(false);
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const live = useRef<{ stream: MediaStream; recorder: MediaRecorder; ctx: AudioContext; timer: number; frame: number } | null>(null);

  const release = () => {
    const l = live.current;
    if (!l) return;
    window.clearInterval(l.timer);
    cancelAnimationFrame(l.frame);
    l.stream.getTracks().forEach((tr) => tr.stop());
    void l.ctx.close();
    live.current = null;
    setLevel(0);
  };
  const reset = () => {
    release();
    setState((s) => {
      if (s.kind === 'review') URL.revokeObjectURL(s.url);
      return { kind: 'idle' };
    });
    setElapsed(0);
  };

  // Closing the dialog stops the microphone and forgets the take (and the confirmation).
  useEffect(() => {
    if (!open) {
      reset();
      setAgreed(false);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => release, []);

  const start = async () => {
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setState({ kind: 'error', message: t.cantRecord });
      return;
    }
    setState({ kind: 'asking' });
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      const name = (e as DOMException)?.name;
      setState({ kind: 'error', message: name === 'NotAllowedError' || name === 'SecurityError' ? t.micDenied : name === 'NotFoundError' ? t.noMic : t.cantRecord });
      return;
    }
    const type = TYPES.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
    const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const mime = (recorder.mimeType || type || 'audio/webm').split(';')[0]!;
      const blob = new Blob(chunks, { type: mime });
      release();
      setState({ kind: 'review', blob, url: URL.createObjectURL(blob), name: `take.${EXT[mime] ?? 'webm'}` });
    };
    // A level meter, so the fan can see the microphone hears them.
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const meter = () => {
      analyser.getFloatTimeDomainData(buf);
      const rms = Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length);
      setLevel(Math.min(1, rms * 4));
      if (live.current) live.current.frame = requestAnimationFrame(meter);
    };
    const started = performance.now();
    const timer = window.setInterval(() => {
      const s = (performance.now() - started) / 1000;
      setElapsed(s);
      if (s >= MAX_SECONDS && recorder.state === 'recording') recorder.stop();
    }, 100);
    live.current = { stream, recorder, ctx, timer, frame: requestAnimationFrame(meter) };
    recorder.start(250);
    setElapsed(0);
    setState({ kind: 'recording', started });
  };
  const stop = () => {
    const r = live.current?.recorder;
    if (r && r.state === 'recording') r.stop();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t.recorderTitle} description={t.recorderIntro}>
      <div className="space-y-4">
        <div className="rounded-2xl bg-chalk p-4">
          <p className="text-[12px] font-bold uppercase tracking-wide text-ink-3">{t.readThis}</p>
          <p lang={language} className={cn('mt-1 text-[18px] font-semibold leading-snug text-ink', language === 'am' && 'am')}>
            {script.trim() || t.noScript}
          </p>
        </div>

        <Checkbox id="own-voice" checked={agreed} onChange={setAgreed} label={t.ownVoiceConsent} />

        {state.kind === 'review' ? (
          <div className="space-y-3">
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <audio controls src={state.url} className="w-full" aria-label={t.yourTake} />
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={!agreed || sending} onClick={() => onUse(state.blob, state.name)}>
                {sending ? t.cleaningUp : t.useTake}
              </Button>
              <Button variant="secondary" icon={<RotateCcw className="size-4" />} disabled={sending} onClick={reset}>
                {t.recordAgain}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            {state.kind === 'recording' ? (
              <Button variant="primary" icon={<Square className="size-4" />} onClick={stop}>
                {t.stopRecording}
              </Button>
            ) : (
              <Button variant="primary" icon={<Mic className="size-4" />} disabled={!agreed || state.kind === 'asking' || sending} onClick={() => void start()}>
                {t.startRecording}
              </Button>
            )}
            <div className="flex min-w-40 flex-1 items-center gap-2">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-line" role="meter" aria-label={t.micLevel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
                <div className="h-full rounded-full bg-lime transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
              </div>
              <span className="text-[13px] font-semibold tabular text-ink-2" aria-live="polite">
                {state.kind === 'recording' ? t.recordingNow(clock(elapsed)) : `0:00 / 0:${MAX_SECONDS}`}
              </span>
            </div>
          </div>
        )}

        {state.kind === 'error' && (
          <p role="alert" className="rounded-xl bg-flare/10 p-2.5 text-[13px] font-semibold text-ink">
            {state.message}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <span className="min-w-40 flex-1 text-[12px] text-ink-3">{t.orUpload}</span>
          <input
            ref={file}
            type="file"
            accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm,video/mp4"
            className="hidden"
            aria-label={t.chooseRecording}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) onUse(f, f.name);
            }}
          />
          <Button size="sm" variant="secondary" icon={<FileAudio className="size-4" />} disabled={!agreed || sending || state.kind === 'recording'} onClick={() => file.current?.click()}>
            {t.chooseRecording}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
