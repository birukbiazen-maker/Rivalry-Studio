'use client';

import { allReadyMade, type MashupDto, type TimelineClip, VIDEO_LANGUAGE_META, VIDEO_LANGUAGES, type VideoLanguage } from '@sceneai/shared';
import { Field, Select } from '@/components/ui/form';
import { useT } from '@/i18n/provider';

/** The six languages, each by its own name and by the page's. */
export function LanguageOptions() {
  const t = useT();
  return VIDEO_LANGUAGES.map((l) => {
    const { native } = VIDEO_LANGUAGE_META[l];
    return (
      <option key={l} value={l} lang={l}>
        {native.startsWith(t.languages[l]) ? native : `${native} · ${t.languages[l]}`}
      </option>
    );
  });
}

/** What the video is written and spoken in. Changing it says every joke in the new one; the cut stays, and nothing is analysed again. */
export function LanguageField({ mashup, clips, disabled, onChange }: { mashup: MashupDto; clips: TimelineClip[]; disabled: boolean; onChange: (l: VideoLanguage) => void }) {
  const t = useT().mashup;
  const { cost } = mashup.copilot;
  const hint = !clips.length ? t.languageFirst : allReadyMade(clips) ? t.languageFree : cost ? t.languageCost(cost) : t.languageOwn;
  return (
    <Field label={t.language} htmlFor="mashup-language" hint={hint}>
      <Select id="mashup-language" value={mashup.language} disabled={disabled} onChange={(e) => onChange(e.target.value as VideoLanguage)}>
        <LanguageOptions />
      </Select>
    </Field>
  );
}
