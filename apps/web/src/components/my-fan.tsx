'use client';

import { FAN_STAGE_S, fanPortraitSvg, fanStageSvg, type LookBrand, lookBrand, type MeDto, type MyFan, simFrameSvg, simPartAt, simPlaylist } from '@sceneai/shared';
import { Pause, Play, UserRoundPen } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ButtonLink } from '@/components/ui/button';
import { useT } from '@/i18n/provider';
import { cn } from '@/lib/cn';
import { withNext } from '@/lib/next-path';

/** Our own drawing (made by the shared engine from fixed choices, never from anyone's text), sized by its box. */
export const fillBox = (svg: string) => svg.replace(/^<svg ([^>]*?)width="[\d.]+" height="[\d.]+"/, '<svg $1width="100%" height="100%" preserveAspectRatio="xMidYMid slice"');

/** Head and shoulders on the club's colour. Decorative: whatever stands next to it says who it is. */
export function FanPortrait({ fan, club, className }: { fan: MyFan; club: string; className?: string }) {
  const svg = useMemo(() => fillBox(fanPortraitSvg(fan, 96, club)), [fan, club]);
  return <span aria-hidden="true" className={cn('block shrink-0 overflow-hidden', className)} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** What the drawings need of a club. */
type Club = Parameters<typeof lookBrand>[0];
export const clubColour = (club: Club | undefined) => lookBrand(club ?? null, null, 'en').home;

export type FanView = 'street' | 'pitch';
/** The pitch view: they score, then celebrate. */
const PITCH_S = 7;
const pitchParts = simPlaylist({ moment: 'screamer', beat: 1 }, PITCH_S * 1000);
/** Where each view rests while paused: the fan facing us. */
const STILL: Record<FanView, number> = { street: 1.2, pitch: 5.4 };

/**
 * A drawing that moves: sized by its box, 30 pictures a second as in the videos (easy on a
 * phone), over and over, with a pause button. Starts still, at `still`, for people who ask
 * for less motion. `draw` makes the picture at a time; keep it stable between renders.
 */
export function Moving({ label, draw, seconds, still, testId, className, buttonAt = 'bottom-3' }: { label: string; draw: (t: number, W: number, H: number) => string; seconds: number; still: number; testId: string; className?: string; buttonAt?: 'bottom-3' | 'top-3' }) {
  const t = useT().myFan;
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<[number, number]>([480, 480]);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(still);
  useEffect(() => setPlaying(!window.matchMedia('(prefers-reduced-motion: reduce)').matches), []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(() => el.clientWidth && el.clientHeight && setSize([el.clientWidth, el.clientHeight]));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  useEffect(() => setTime(still), [still]);
  const now = useRef(time);
  now.current = time;
  useEffect(() => {
    if (!playing) return;
    const started = performance.now() - now.current * 1000;
    let raf = 0;
    let last = 0;
    const tick = (at: number) => {
      if (at - last > 30) {
        last = at;
        setTime(((performance.now() - started) / 1000) % seconds);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, seconds, still]);
  const [W, H] = size;
  const svg = useMemo(() => fillBox(draw(time, W, H)), [draw, time, W, H]);
  return (
    <div ref={box} className={cn('relative overflow-hidden bg-pitch', className)}>
      <div role="img" aria-label={label} data-testid={testId} className="absolute inset-0" dangerouslySetInnerHTML={{ __html: svg }} />
      <button
        type="button"
        onClick={() => setPlaying((p) => !p)}
        aria-label={playing ? t.pause : t.play}
        className={cn('absolute right-3 grid size-11 place-items-center rounded-full bg-ink/85 text-chalk transition hover:bg-ink', buttonAt)}
      >
        {playing ? <Pause className="size-5" aria-hidden /> : <Play className="size-5" aria-hidden />}
      </button>
    </div>
  );
}

/** The fan alive, drawn by the engine that draws the videos. */
export function FanPreview({ fan, brand, view, className }: { fan: MyFan; brand: LookBrand; view: FanView; className?: string }) {
  const t = useT().myFan;
  const draw = useCallback(
    (time: number, W: number, H: number) => {
      if (view === 'street') return fanStageSvg(fan, time, W, H, brand);
      const part = simPartAt(pitchParts, time);
      return simFrameSvg(part.scene, part.t, W, H, brand, 'my-fan', { badge: false, camera: 'close', fan });
    },
    [fan, brand, view],
  );
  return <Moving label={t.preview} draw={draw} seconds={view === 'pitch' ? PITCH_S : FAN_STAGE_S} still={STILL[view]} testId="fan-preview" className={className} />;
}

/** "Starring your fan", or the way to design one. `next`: where the designer comes back to. */
export function FanCard({ me, club, next, onLeave, className }: { me: MeDto; club?: Club; next?: string; onLeave?: () => void; className?: string }) {
  const t = useT().myFan;
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-chalk p-3.5 ring-1 ring-line', className)}>
      {me.fan ? (
        <FanPortrait fan={me.fan} club={clubColour(club ?? me.favoriteClub)} className="size-14 rounded-xl" />
      ) : (
        <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-lime text-ink" aria-hidden="true">
          <UserRoundPen className="size-6" />
        </span>
      )}
      <div className="min-w-0 flex-1 basis-40">
        <div className="text-[14px] font-bold text-ink">{me.fan ? t.starring : t.none}</div>
        <p className="text-[12.5px] text-ink-3">{me.fan ? t.starringBody : t.noneBody}</p>
      </div>
      <ButtonLink href={withNext('/studio/fan', next)} size="sm" variant="secondary" onClick={onLeave}>
        {me.fan ? t.change : t.design}
      </ButtonLink>
    </div>
  );
}
