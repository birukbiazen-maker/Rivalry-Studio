'use client';

import { DEFAULT_MEME_SPEC, type MemeSpec } from '@sceneai/shared';
import { RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { MemePreview } from '@/components/meme-preview';
import { Segmented } from '@/components/ui/form';
import { cn } from '@/lib/cn';
import { useLocale, useT } from '@/i18n/provider';

/**
 * Marketing demo: composes a meme live with the real compositor from a small
 * set of curated sample lines. Signed-in users get AI-written lines instead.
 */
const CLUBS = [
  { id: 'sge', name: 'Saint George', am: 'ቅዱስ ጊዮርጊስ', short: 'SGE', primary: '#F2B705', secondary: '#B3121B' },
  { id: 'bun', name: 'Ethiopian Coffee', am: 'ኢትዮጵያ ቡና', short: 'BUN', primary: '#6B3E26', secondary: '#F2C14E' },
  { id: 'ars', name: 'Arsenal', am: 'አርሰናል', short: 'ARS', primary: '#EF0107', secondary: '#F6F3EC' },
  { id: 'che', name: 'Chelsea', am: 'ቼልሲ', short: 'CHE', primary: '#034694', secondary: '#F6F3EC' },
  { id: 'mun', name: 'Man United', am: 'ማን ዩናይትድ', short: 'MUN', primary: '#DA291C', secondary: '#FBE122' },
  { id: 'liv', name: 'Liverpool', am: 'ሊቨርፑል', short: 'LIV', primary: '#C8102E', secondary: '#00B2A9' },
] as const;

const LINES = {
  en: [
    { t: 'template', template: 'split_derby', top: '{rival} fans in August', bottom: '"This is our year"' },
    { t: 'template', template: 'headline', top: '{rival} trophy cabinet declared a quiet zone', bottom: 'Local spider says the rent is very reasonable' },
    { t: 'template', template: 'versus', top: '{rival} on paper', bottom: '{rival} on the pitch' },
    { t: 'template', template: 'scoreboard', top: 'Me checking the score at 5am', bottom: 'Purely for the banter' },
  ],
  am: [
    { t: 'template', template: 'reaction', top: 'የ{rival} የዋንጫ ካቢኔ', bottom: 'ሸረሪቷ ብቻ ናት የምትኖርበት' },
    { t: 'template', template: 'split_derby', top: 'ከጨዋታው በፊት፦ "ተመልሰናል"', bottom: 'ከጨዋታው በኋላ፦ ዝምታ' },
    { t: 'template', template: 'versus', top: '{rival} በ45ኛው ደቂቃ', bottom: '{rival} በ90ኛው ደቂቃ' },
  ],
} as const;

export function HeroDemo() {
  const t = useT();
  const { locale } = useLocale();
  const [club, setClub] = useState<(typeof CLUBS)[number]['id']>('sge');
  const [rival, setRival] = useState<(typeof CLUBS)[number]['id']>('bun');
  // The demo meme starts in the interface language; the toggle below changes only the meme.
  const [lang, setLang] = useState<'en' | 'am'>(locale);
  const [i, setI] = useState(0);
  const c = CLUBS.find((x) => x.id === club)!;
  const r = CLUBS.find((x) => x.id === rival)!;
  const spec: MemeSpec = useMemo(() => {
    const line = LINES[lang][i % LINES[lang].length]!;
    const rivalName = lang === 'am' ? r.am : r.name;
    return {
      ...DEFAULT_MEME_SPEC,
      template: line.template,
      topText: line.top.replaceAll('{rival}', rivalName),
      bottomText: line.bottom.replaceAll('{rival}', rivalName),
      primaryColor: c.primary,
      secondaryColor: r.primary,
      homeLabel: c.short,
      awayLabel: r.short,
      font: lang === 'am' ? 'noto_ethiopic' : 'anton',
    };
  }, [c, r, lang, i]);

  const pick = (which: 'club' | 'rival', id: (typeof CLUBS)[number]['id']) => {
    if (which === 'club') {
      if (id === rival) setRival(club);
      setClub(id);
    } else {
      if (id === club) setClub(rival);
      setRival(id);
    }
  };

  return (
    <div className="relative min-w-0 rounded-[28px] bg-ink p-3 shadow-[var(--shadow-pop)] sm:p-4">
      <div className="relative overflow-hidden rounded-[20px]">
        <MemePreview spec={spec} className="aspect-square w-full" />
        <span className="absolute bottom-3 left-3 rounded-full bg-ink/80 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider text-lime backdrop-blur">{t.landing.demo.live}</span>
      </div>
      <div className="space-y-3 px-1 pb-1 pt-4 text-chalk">
        {(['club', 'rival'] as const).map((which) => (
          <div key={which}>
            <div className="eyebrow mb-1.5 text-chalk/60">{which === 'club' ? t.landing.demo.yourClub : t.landing.demo.yourRival}</div>
            <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
              {CLUBS.map((x) => {
                const on = (which === 'club' ? club : rival) === x.id;
                return (
                  <button
                    key={x.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => pick(which, x.id)}
                    className={cn('flex shrink-0 items-center gap-1.5 rounded-full py-1 pl-1 pr-3 text-[12.5px] font-semibold transition', on ? 'bg-chalk text-ink' : 'bg-white/10 text-chalk/80 hover:bg-white/15')}
                  >
                    <span className="size-5 rounded-full ring-2 ring-white/30" style={{ background: `linear-gradient(135deg, ${x.primary} 50%, ${x.secondary} 50%)` }} />
                    {lang === 'am' ? x.am : x.name}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <div className="flex items-center justify-between gap-2 pt-1">
          <Segmented
            ariaLabel={t.landing.demo.language}
            size="sm"
            value={lang}
            onChange={(v) => {
              setLang(v);
              setI(0);
            }}
            options={[
              { value: 'en', label: 'English' },
              { value: 'am', label: 'አማርኛ' },
            ]}
            className="bg-white/10 [&_[aria-checked=false]]:text-chalk/70"
          />
          <button type="button" onClick={() => setI((n) => n + 1)} className="inline-flex items-center gap-1.5 rounded-full bg-lime px-4 py-2 text-[13px] font-bold text-ink transition hover:bg-lime-600 active:scale-95">
            <RefreshCw className="size-4" /> {t.landing.demo.another}
          </button>
        </div>
        <p className="text-[11px] text-chalk/50">{t.landing.demo.note}</p>
      </div>
    </div>
  );
}
