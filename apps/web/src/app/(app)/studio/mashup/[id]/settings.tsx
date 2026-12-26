'use client';

import { ASPECT_RATIO_KEYS, type AspectRatio, CAPTION_FONTS, CAPTION_POSITIONS, COMMENTARY_STYLES, type CommentaryStyle, LATIN_FONTS, mashupCaptionSize, type MashupDto, type MashupSettings, MAX_CAPTION_SIZE, MUSIC_TRACK_KEYS, VIDEO_LANGUAGE_META, type VideoSettings } from '@sceneai/shared';
import { Pause, Play } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { IconButton } from '@/components/ui/button';
import { Field, Segmented, Select, Slider, Switch } from '@/components/ui/form';
import { VoiceFields } from '@/components/voice-fields';
import { useT } from '@/i18n/provider';

/** What holds for the whole video: its language, shape, voices, music, sounds and captions. */
export function MashupSettingsPanel({ settings: s, style, onChange, onStyle, canRemoveWatermark, premiumVoices, natural, language, languageField }: { settings: VideoSettings; style: CommentaryStyle; onChange: (p: MashupSettings) => void; onStyle: (s: CommentaryStyle) => void; canRemoveWatermark: boolean; premiumVoices: boolean; /** Whether the language has a voice like a person's. */ natural: boolean; language: MashupDto['language']; languageField: ReactNode }) {
  const t = useT();
  const v = t.videoEditor;
  const [heard, setHeard] = useState<HTMLAudioElement | null>(null);
  useEffect(() => () => heard?.pause(), [heard]);
  const percent = (n: number) => `${Math.round(n * 100)}%`;
  return (
    <div className="space-y-5">
      {languageField}
      <section className="space-y-2 border-t border-line pt-4">
        <h3 className="text-[14px] font-bold text-ink">{t.mashup.shapeLabel}</h3>
        <Segmented
          ariaLabel={t.mashup.shapeLabel}
          size="sm"
          value={s.aspectRatio as AspectRatio}
          options={ASPECT_RATIO_KEYS.map((a) => ({ value: a, label: `${t.mashup.shapes[a].label} ${a}` }))}
          // A size nobody touched goes with the shape.
          onChange={(aspectRatio) => onChange({ aspectRatio, ...(s.captionSize === mashupCaptionSize(s.aspectRatio, language) ? { captionSize: mashupCaptionSize(aspectRatio, language) } : {}) })}
        />
      </section>
      <section className="space-y-3 border-t border-line pt-4">
        <h3 className="text-[14px] font-bold text-ink">{t.mashup.commentary}</h3>
        <Switch label={t.mashup.commentarySwitch} description={t.mashup.commentarySwitchHint} checked={s.voiceEnabled} onCheckedChange={(voiceEnabled) => onChange({ voiceEnabled })} />
        {s.voiceEnabled && (
          <>
            <Field label={t.mashup.manner} htmlFor="mashup-style">
              <Select id="mashup-style" value={style} onChange={(e) => onStyle(e.target.value as CommentaryStyle)}>
                {COMMENTARY_STYLES.map((o) => (
                  <option key={o} value={o}>
                    {t.mashup.styles[o].label}
                  </option>
                ))}
              </Select>
            </Field>
            <VoiceFields settings={s} language={language} premium={premiumVoices} first={{ label: t.mashup.voiceA }} second={{ label: t.mashup.voiceB }} onChange={(p) => onChange(p as MashupSettings)} />
            {!natural && <p className="text-[12.5px] text-ink-2">{t.mashup.computerVoice(t.languages[language])}</p>}
            <p className="text-[12px] text-ink-3">{t.mashup.voiceChange}</p>
          </>
        )}
      </section>
      <section className="space-y-3 border-t border-line pt-4">
        <h3 className="text-[14px] font-bold text-ink">{v.musicTitle}</h3>
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Field label={v.track} htmlFor="mashup-music">
              <Select id="mashup-music" value={s.musicTrack} onChange={(e) => (heard?.pause(), setHeard(null), onChange({ musicTrack: e.target.value }))}>
                {MUSIC_TRACK_KEYS.map((m) => (
                  <option key={m} value={m}>
                    {v.music[m].label} · {v.music[m].mood}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <IconButton
            label={heard ? v.stopPreview : v.previewTrack}
            variant="secondary"
            className="size-12 shrink-0"
            disabled={s.musicTrack === 'none'}
            onClick={() => {
              if (heard) return heard.pause(), setHeard(null);
              const a = new Audio(`/api/video/music/${s.musicTrack}`);
              a.volume = 0.6;
              a.onended = () => setHeard(null);
              void a.play().catch(() => setHeard(null));
              setHeard(a);
            }}
          >
            {heard ? <Pause className="size-4" /> : <Play className="size-4" />}
          </IconButton>
        </div>
        <Slider label={v.musicVolume} value={s.musicVolume} min={0} max={1} step={0.02} onChange={(musicVolume) => onChange({ musicVolume })} format={percent} />
        <Switch label={v.soundEffects} description={t.mashup.soundEffectsHint} checked={s.soundEffects} onCheckedChange={(soundEffects) => onChange({ soundEffects })} />
        {s.soundEffects && <Slider label={v.soundVolume} value={s.soundVolume} min={0} max={1.5} step={0.05} onChange={(soundVolume) => onChange({ soundVolume })} format={percent} />}
      </section>
      <section className="space-y-3 border-t border-line pt-4">
        <h3 className="text-[14px] font-bold text-ink">{v.captions}</h3>
        <Switch label={v.burnIn} checked={s.captionsEnabled} onCheckedChange={(captionsEnabled) => onChange({ captionsEnabled })} />
        {s.captionsEnabled && (
          <>
            <div className="grid grid-cols-2 gap-3">
              {VIDEO_LANGUAGE_META[language].script === 'latin' && (
                <Field label={v.font} htmlFor="mashup-font">
                  <Select id="mashup-font" value={s.captionFont} onChange={(e) => onChange({ captionFont: e.target.value })}>
                    {LATIN_FONTS.map((f) => (
                      <option key={f} value={f}>
                        {CAPTION_FONTS[f].label}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label={v.positionLabel} htmlFor="mashup-position">
                <Select id="mashup-position" value={s.captionPosition} onChange={(e) => onChange({ captionPosition: e.target.value as VideoSettings['captionPosition'] })}>
                  {CAPTION_POSITIONS.map((p) => (
                    <option key={p} value={p}>
                      {v.position[p]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Slider label={v.captionSize} value={s.captionSize} min={36} max={MAX_CAPTION_SIZE} step={2} onChange={(captionSize) => onChange({ captionSize })} />
          </>
        )}
      </section>
      <section className="border-t border-line pt-3">
        <Switch label={v.watermark} description={canRemoveWatermark ? undefined : v.creatorRemoves} checked={s.watermark || !canRemoveWatermark} disabled={!canRemoveWatermark} onCheckedChange={(watermark) => onChange({ watermark })} />
      </section>
    </div>
  );
}
