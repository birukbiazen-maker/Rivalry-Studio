'use client';

import { type AspectRatio, MAX_RECORDING_SECONDS, RECORDING_ROLES, type RecordingRole } from '@sceneai/shared';
import { Camera, Check, Pause, Play, RotateCcw, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/overlay';
import { Segmented } from '@/components/ui/form';
import { cn } from '@/lib/cn';
import { useCamera } from '@/lib/use-camera';
import { useT } from '@/i18n/provider';

const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Records the creator: a live picture, start, pause, stop, watch it, and use it or go again. */
export function CameraDialog({ open, onClose, shape, onUse }: { open: boolean; onClose: () => void; shape: AspectRatio; onUse: (take: { file: File; role: RecordingRole }) => void }) {
  const t = useT().mashup;
  const cam = useCamera(MAX_RECORDING_SECONDS, shape);
  const [role, setRole] = useState<RecordingRole>('reaction');
  const live = useRef<HTMLVideoElement>(null);
  const { state, stream, off } = cam;
  useEffect(() => {
    if (live.current && live.current.srcObject !== stream) live.current.srcObject = stream;
  }, [stream, state.kind]);
  useEffect(() => {
    if (!open) off();
  }, [open, off]);
  const filming = state.kind === 'recording' || state.kind === 'paused';
  const frame = cn('relative mx-auto overflow-hidden rounded-2xl bg-ink', shape === '16:9' ? 'aspect-video w-full' : shape === '1:1' ? 'aspect-square w-[min(100%,46dvh)]' : 'aspect-[9/16] w-[min(100%,calc(46dvh*9/16))]');
  return (
    <Dialog
      open={open}
      // A take isn't lost to a tap beside the window.
      onOpenChange={(o) => !o && !filming && onClose()}
      title={t.cameraTitle}
      description={t.cameraIntro}
      footer={
        state.kind === 'review' ? (
          <>
            <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => void cam.open()}>
              {t.again}
            </Button>
            <Button variant="accent" icon={<Check className="size-4" />} disabled={state.seconds < 1.1} onClick={() => onUse({ file: new File([state.blob], `${t.role[role]}${state.name.slice(state.name.lastIndexOf('.'))}`, { type: state.blob.type }), role })}>
              {t.useTake}
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="space-y-4 pb-4">
        <div>
          <div className="mb-1.5 text-[13px] font-semibold text-ink-2">{t.roleLabel}</div>
          <div className="no-scrollbar -mx-1 overflow-x-auto px-1">
            <Segmented ariaLabel={t.roleLabel} size="sm" value={role} options={RECORDING_ROLES.map((r) => ({ value: r, label: t.role[r] }))} onChange={setRole} />
          </div>
          <p className="mt-1.5 text-[12.5px] text-ink-3">{t.roleHint[role]}</p>
        </div>
        <div className={frame}>
          {state.kind === 'review' ? (
            <video src={state.url} controls playsInline aria-label={t.yourTake} className="size-full object-cover" data-testid="take" />
          ) : (
            // Mirrored while filming, as people know themselves; the recording is the right way round.
            <video ref={live} autoPlay muted playsInline aria-label={t.livePicture} className={cn('size-full -scale-x-100 object-cover', !stream && 'invisible')} />
          )}
          {!stream && state.kind !== 'review' && (
            <div className="absolute inset-0 grid place-items-center p-5 text-center">
              {state.kind === 'asking' ? (
                <p className="text-[14px] font-semibold text-chalk">{t.cameraAsking}</p>
              ) : (
                <div>
                  <Camera className="mx-auto size-8 text-lime" aria-hidden />
                  {state.kind === 'error' && (
                    <p role="alert" className="mt-3 text-[13.5px] font-semibold text-chalk">
                      {t.cameraError[state.reason]}
                    </p>
                  )}
                  <Button variant="accent" className="mt-4" onClick={() => void cam.open()}>
                    {t.cameraOn}
                  </Button>
                </div>
              )}
            </div>
          )}
          {filming && (
            <span className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-ink/80 px-2.5 py-1 text-[12px] font-bold text-chalk" role="status">
              <span className={cn('size-2.5 rounded-full bg-danger', state.kind === 'recording' && 'animate-pulse-soft')} />
              {state.kind === 'recording' ? t.recordingNow : t.paused}
            </span>
          )}
          {filming && (
            <span className="tabular absolute right-3 top-3 rounded-full bg-ink/80 px-2.5 py-1 text-[12px] font-bold text-chalk">
              {time(cam.elapsed)} / {time(MAX_RECORDING_SECONDS)}
            </span>
          )}
        </div>
        {stream && (
          <>
            <div className="mx-auto h-1.5 w-48 overflow-hidden rounded-full bg-ink/10" role="meter" aria-label={t.microphone} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(cam.level * 100)}>
              <div className="h-full rounded-full bg-pitch" style={{ width: `${cam.level * 100}%` }} />
            </div>
            <div className="flex justify-center gap-2">
              {!filming ? (
                <Button variant="danger" size="lg" icon={<span className="size-3 rounded-full bg-white" />} onClick={cam.start}>
                  {t.startRecording}
                </Button>
              ) : (
                <>
                  <Button variant="secondary" size="lg" icon={state.kind === 'recording' ? <Pause className="size-4" /> : <Play className="size-4" />} onClick={state.kind === 'recording' ? cam.pause : cam.goOn}>
                    {state.kind === 'recording' ? t.pauseRecording : t.goOnRecording}
                  </Button>
                  <Button size="lg" icon={<Square className="size-3.5 fill-chalk" />} onClick={cam.stop}>
                    {t.stopRecording}
                  </Button>
                </>
              )}
            </div>
          </>
        )}
        {state.kind === 'review' && state.seconds < 1.1 && <p className="text-center text-[13px] font-semibold text-danger">{t.tooShort}</p>}
      </div>
    </Dialog>
  );
}
