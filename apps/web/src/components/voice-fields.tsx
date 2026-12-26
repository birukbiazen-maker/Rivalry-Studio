'use client';

import { AUTO_VOICE, MY_VOICE, MY_VOICE_LANGUAGES, rivalVoice, VOICE_IDS, VOICES, type VideoLanguage, type VideoSettings } from '@sceneai/shared';
import { AudioLines } from 'lucide-react';
import Link from 'next/link';
import { useGuest } from '@/components/guest';
import { useMyVoice } from '@/components/my-voice';
import { Field, Select, Slider } from '@/components/ui/form';
import { useT } from '@/i18n/provider';

export type VoiceSettings = Pick<VideoSettings, 'voiceId' | 'rivalVoiceId' | 'voiceVolume'>;
type Labels = { label: string; hint?: string };

/** Who speaks in a video: the first voice (the creator's own saved one, too), the one who answers, and how loud they are. */
export function VoiceFields({ settings: s, language, premium, first, second, disabled, onChange }: { settings: VoiceSettings; language: VideoLanguage; premium: boolean; first: Labels; second: Labels; disabled?: boolean; onChange: (s: Partial<VoiceSettings>) => void }) {
  const t = useT();
  const v = t.videoEditor;
  const { guest } = useGuest();
  const mine = useMyVoice({ enabled: !guest }).data;
  const mineReady = mine?.voice?.status === 'READY';
  const mineSpeaks = MY_VOICE_LANGUAGES.includes(language);
  // A commentator is called the same in every language that has no name of its own for one.
  const nameOf = (id: string) => (v.voice as Record<string, string>)[id] ?? (v.voice as Record<string, string>)[id.replace(/_..$/, '_en')] ?? VOICES[id as keyof typeof VOICES]?.label ?? '';
  const voices = VOICE_IDS.filter((id) => VOICES[id].language === language).map((id) => (
    <option key={id} value={id} disabled={VOICES[id].premium && !premium}>
      {nameOf(id)}
      {VOICES[id].premium ? (premium ? v.pro : v.proOnly) : ''}
    </option>
  ));
  return (
    <>
      <Field label={first.label} htmlFor="voice" hint={first.hint}>
        <Select id="voice" value={s.voiceId} onChange={(e) => onChange({ voiceId: e.target.value })} disabled={disabled}>
          {voices}
          {((mine?.available && mineSpeaks) || s.voiceId === MY_VOICE) && (
            <option value={MY_VOICE} disabled={!mineReady}>
              {t.myVoice.title}
              {mineReady ? '' : v.myVoiceNotSaved}
            </option>
          )}
        </Select>
      </Field>
      {mineReady && !mineSpeaks && <p className="text-[12.5px] text-ink-3">{v.myVoiceOther(t.languages[language])}</p>}
      {mine?.available && mineSpeaks && !mineReady && (
        <Link href="/settings#my-voice" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink underline">
          <AudioLines className="size-4" aria-hidden /> {v.saveMyVoice}
        </Link>
      )}
      {s.voiceId === MY_VOICE && <p className="text-[12.5px] text-ink-3">{v.myVoiceNote}</p>}
      <Field label={second.label} htmlFor="rivalvoice" hint={second.hint}>
        <Select id="rivalvoice" value={s.rivalVoiceId} onChange={(e) => onChange({ rivalVoiceId: e.target.value as VideoSettings['rivalVoiceId'] })} disabled={disabled}>
          <option value={AUTO_VOICE}>{v.rivalVoiceAuto(nameOf(rivalVoice({ ...s, rivalVoiceId: AUTO_VOICE }, language)))}</option>
          {voices}
        </Select>
      </Field>
      <Slider label={v.voiceVolume} value={s.voiceVolume} min={0} max={1.5} step={0.05} onChange={(voiceVolume) => onChange({ voiceVolume })} format={(n) => `${Math.round(n * 100)}%`} />
    </>
  );
}
