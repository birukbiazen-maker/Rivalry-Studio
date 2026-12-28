import { DEFAULT_PLANS } from '@sceneai/shared';
import { ArrowRight, Check, Clapperboard, Languages, Mic2, Shield, Sparkles, Swords, Trophy, Users, Wand2 } from 'lucide-react';
import Link from 'next/link';
import { Logo, LogoMark } from '@/components/brand';
import { HeroDemo } from '@/components/landing/hero-demo';
import { ButtonLink } from '@/components/ui/button';
import { LanguageSwitch } from '@/components/language-switch';
import { pick } from '@/i18n/core';
import { dict } from '@/i18n/dict';
import { money } from '@/i18n/format';
import { requestLocale } from '@/i18n/server';

const TICKER = ['Derby day', 'ደርቢ', 'Banter', 'ቀልድ', 'Memes', 'Bragging rights', 'የጉራ መብት', 'Final whistle', 'Group chat ammo', 'ፈረሰኞቹ', 'Matchday'];

/** Where people start: making a video, no account needed until they download or publish it. */
const TRY = '/studio/video/new';

const FAQ = ['1', '2', '3', '4', '5', '6'] as const;

export default async function Landing() {
  const { locale } = await requestLocale();
  const t = pick(dict, locale);
  const L = t.landing;
  return (
    <div className="grain overflow-x-clip">
      {/* Nav */}
      <header className="sticky top-0 z-40 border-b border-line/70 bg-chalk/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-4 px-5 py-3 sm:px-8">
          <Logo />
          <nav className="hidden items-center gap-7 text-[14px] font-semibold text-ink-2 md:flex" aria-label={L.nav.sections}>
            <a href="#create" className="hover:text-ink">{L.nav.create}</a>
            <a href="#battles" className="hover:text-ink">{L.nav.battles}</a>
            <a href="#pricing" className="hover:text-ink">{L.nav.pricing}</a>
            <a href="#faq" className="hover:text-ink">{L.nav.faq}</a>
          </nav>
          <div className="flex items-center gap-2">
            <LanguageSwitch />
            <ButtonLink href="/login" variant="ghost" size="sm" className="hidden sm:inline-flex">
              {L.nav.signIn}
            </ButtonLink>
            <ButtonLink href={TRY} variant="primary" size="sm">
              {L.nav.startFree}
            </ButtonLink>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative">
        <div className="mx-auto grid max-w-[1240px] items-center gap-12 px-5 pb-16 pt-10 sm:px-8 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16 lg:pb-24 lg:pt-16">
          <div className="min-w-0 animate-rise">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-paper py-1 pl-1 pr-3 text-[12.5px] font-semibold text-ink-2 ring-1 ring-line">
              <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] font-bold text-lime">{L.hero.badgeNew}</span>
              {L.hero.badge}
            </div>
            <h1 className="display text-[52px] text-ink sm:text-[76px] xl:text-[88px]">
              {L.hero.line1}
              <br />
              {L.hero.line2a}{' '}
              <span className="relative inline-block whitespace-nowrap">
                <span className="relative z-10">{L.hero.line2b}</span>
                <span className="absolute inset-x-[-6px] bottom-[6%] z-0 h-[32%] -skew-x-6 bg-lime" aria-hidden />
              </span>
              <br />
              <span className="text-pitch">{L.hero.line3}</span>
            </h1>
            <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-ink-2 sm:text-[19px]">
              {L.hero.body}
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <ButtonLink href={TRY} variant="accent" size="lg" iconRight={<ArrowRight className="size-5" />}>
                {L.hero.cta}
              </ButtonLink>
              <ButtonLink href="#create" variant="secondary" size="lg">
                {L.hero.how}
              </ButtonLink>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[13.5px] font-semibold text-ink-3">
              {[L.hero.point1, L.hero.point2, L.hero.point3].map((p) => (
                <li key={p} className="flex items-center gap-1.5">
                  <Check className="size-4 text-pitch" strokeWidth={3} />
                  {p}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative mx-auto w-full min-w-0 max-w-[460px] lg:max-w-[520px]">
            <div className="absolute -inset-6 -z-10 rotate-3 rounded-[40px] bg-pitch" aria-hidden />
            <div className="pitch-lines absolute -inset-6 -z-10 rotate-3 rounded-[40px] opacity-70" aria-hidden />
            <HeroDemo />
          </div>
        </div>
        {/* Ticker */}
        <div className="relative -rotate-1 overflow-hidden border-y-2 border-ink bg-lime py-3" aria-hidden>
          <div className="flex w-max animate-[ticker_40s_linear_infinite] gap-8 whitespace-nowrap hover:[animation-play-state:paused]">
            {[...TICKER, ...TICKER, ...TICKER].map((word, i) => (
              <span key={i} className="display flex items-center gap-8 text-[28px] text-ink">
                {word}
                <LogoMark size={22} />
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Create */}
      <section id="create" className="mx-auto max-w-[1240px] scroll-mt-20 px-5 py-20 sm:px-8 lg:py-28">
        <div className="max-w-2xl">
          <div className="eyebrow text-pitch">{L.create.eyebrow}</div>
          <h2 className="display mt-2 text-[44px] text-ink sm:text-[64px]">{L.create.title}</h2>
          <p className="mt-4 text-[17px] leading-relaxed text-ink-2">{L.create.body}</p>
        </div>
        <div className="mt-12 grid gap-5 lg:grid-cols-3">
          <article className="flex flex-col rounded-[28px] bg-paper p-7 ring-1 ring-line lg:col-span-2">
            <div className="flex items-center gap-3">
              <span className="grid size-12 place-items-center rounded-2xl bg-lime text-ink">
                <Wand2 className="size-6" />
              </span>
              <h3 className="display display-normal text-[28px] text-ink">{L.create.studioTitle}</h3>
            </div>
            <p className="mt-3 max-w-xl text-[15.5px] leading-relaxed text-ink-2">
              {L.create.studioBody}
            </p>
            <div className="mt-6 grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
              {L.create.styles.split('|').map((s, i) => (
                <div key={s} className={`flex items-end rounded-2xl p-3 text-[13px] font-bold ${i % 3 === 0 ? 'bg-ink text-chalk' : i % 3 === 1 ? 'bg-chalk-2 text-ink' : 'bg-pitch text-chalk'}`}>
                  {s}
                </div>
              ))}
            </div>
          </article>
          <article className="flex flex-col rounded-[28px] bg-ink p-7 text-chalk">
            <div className="flex items-center gap-3">
              <span className="grid size-12 place-items-center rounded-2xl bg-flare text-white">
                <Clapperboard className="size-6" />
              </span>
              <h3 className="display display-normal text-[28px]">{L.create.videoTitle}</h3>
            </div>
            <p className="mt-3 text-[15.5px] leading-relaxed text-chalk/75">{L.create.videoBody}</p>
            <ol className="mt-6 space-y-2 text-[14px] font-semibold">
              {L.create.videoSteps.split('|').map((s, i) => (
                <li key={s} className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2">
                  <span className="grid size-6 place-items-center rounded-full bg-lime text-[12px] font-bold text-ink">{i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
          </article>
          <article className="rounded-[28px] bg-paper p-7 ring-1 ring-line">
            <span className="grid size-12 place-items-center rounded-2xl bg-pitch text-chalk">
              <Languages className="size-6" />
            </span>
            <h3 className="display display-normal mt-4 text-[26px] text-ink">{L.create.amharicTitle}</h3>
            <p lang="am" className="am mt-2 text-[20px] font-bold text-ink">ሸረሪቷ ኪራይ መሰብሰብ ጀምራለች።</p>
            <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">{L.create.amharicBody}</p>
          </article>
          <article className="rounded-[28px] bg-paper p-7 ring-1 ring-line">
            <span className="grid size-12 place-items-center rounded-2xl bg-sky text-white">
              <Mic2 className="size-6" />
            </span>
            <h3 className="display display-normal mt-4 text-[26px] text-ink">{L.create.voicesTitle}</h3>
            <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">{L.create.voicesBody}</p>
          </article>
          <article className="rounded-[28px] bg-paper p-7 ring-1 ring-line">
            <span className="grid size-12 place-items-center rounded-2xl bg-gold text-ink">
              <Shield className="size-6" />
            </span>
            <h3 className="display display-normal mt-4 text-[26px] text-ink">{L.create.safeTitle}</h3>
            <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">{L.create.safeBody}</p>
          </article>
        </div>
      </section>

      {/* Battles */}
      <section id="battles" className="scroll-mt-20 bg-pitch text-chalk">
        <div className="pitch-lines">
          <div className="mx-auto grid max-w-[1240px] items-center gap-12 px-5 py-20 sm:px-8 lg:grid-cols-2 lg:py-28">
            <div>
              <div className="eyebrow text-lime">{L.battles.eyebrow}</div>
              <h2 className="display mt-2 text-[44px] sm:text-[64px]">{L.battles.title}</h2>
              <p className="mt-4 max-w-lg text-[17px] leading-relaxed text-chalk/80">{L.battles.body}</p>
              <div className="mt-8 grid max-w-lg grid-cols-3 gap-3">
                {[
                  { icon: Trophy, label: L.battles.feature1 },
                  { icon: Swords, label: L.battles.feature2 },
                  { icon: Users, label: L.battles.feature3 },
                ].map(({ icon: I, label }) => (
                  <div key={label} className="rounded-2xl bg-white/10 p-4">
                    <I className="size-6 text-lime" />
                    <div className="mt-2 text-[13px] font-bold">{label}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-[28px] bg-paper p-5 text-ink shadow-[var(--shadow-pop)]">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-flare-50 px-2.5 py-0.5 text-[11px] font-bold text-[#b33a0d]">{L.battles.exampleBadge}</span>
                <span className="text-[12px] font-semibold text-ink-3">{L.battles.exampleEnds}</span>
              </div>
              <h3 className="mt-3 text-[20px] font-bold">{L.battles.exampleTitle}</h3>
              <div className="mt-4 space-y-3">
                {[
                  { who: 'Selam T.', line: L.battles.exampleLine1, pct: 54, c: '#6B3E26' },
                  { who: 'Yonas A.', line: L.battles.exampleLine2, pct: 38, c: '#F2B705' },
                  { who: 'Meron A.', line: L.battles.exampleLine3, pct: 8, c: '#0E5C3A' },
                ].map((e) => (
                  <div key={e.who} className="rounded-2xl bg-chalk p-3">
                    <div className="flex items-center justify-between text-[13px] font-bold">
                      <span>{e.who}</span>
                      <span className="tabular">{e.pct}%</span>
                    </div>
                    <div className="mt-1 text-[13px] text-ink-2">{e.line}</div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink/10">
                      <div className="h-full rounded-full" style={{ width: `${e.pct}%`, background: e.c }} />
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-ink-4">{L.battles.exampleNote}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Communities & creators */}
      <section className="mx-auto max-w-[1240px] px-5 py-20 sm:px-8 lg:py-28">
        <div className="grid gap-12 lg:grid-cols-2">
          <div>
            <div className="eyebrow text-pitch">{L.communities.eyebrow}</div>
            <h2 className="display mt-2 text-[40px] text-ink sm:text-[56px]">{L.communities.title}</h2>
            <p className="mt-4 max-w-lg text-[16px] leading-relaxed text-ink-2">{L.communities.body}</p>
            <div className="mt-8 flex flex-wrap gap-2.5">
              {[
                ['Horsemen Faithful', '#F2B705'],
                ['Bunna Brotherhood', '#6B3E26'],
                ['Gooners Addis', '#EF0107'],
                ['Addis Kop', '#C8102E'],
                ['Red Devils Ethiopia', '#DA291C'],
                ['Diaspora Derby Club', '#0E5C3A'],
                ['Tana Waves', '#0E7CC1'],
              ].map(([n, c]) => (
                <span key={n} className="inline-flex items-center gap-2 rounded-full bg-paper py-1.5 pl-1.5 pr-4 text-[14px] font-semibold text-ink ring-1 ring-line">
                  <span className="size-6 rounded-full" style={{ background: c }} />
                  {n}
                </span>
              ))}
            </div>
          </div>
          <div>
            <div className="eyebrow text-pitch">{L.communities.creatorsEyebrow}</div>
            <h2 className="display mt-2 text-[40px] text-ink sm:text-[56px]">{L.communities.creatorsTitle}</h2>
            <div className="mt-8 overflow-hidden rounded-[24px] bg-paper ring-1 ring-line">
              {[
                ['1', L.communities.row1, '+300'],
                ['2', L.communities.row2, '+180'],
                ['3', L.communities.row3, '+50'],
                ['4', L.communities.row4, '+10'],
              ].map(([r, label, p]) => (
                <div key={r} className="flex items-center gap-4 border-b border-line px-5 py-4 last:border-0">
                  <span className="display w-6 text-[24px] text-ink-4">{r}</span>
                  <span className="flex-1 text-[14.5px] font-semibold text-ink">{label}</span>
                  <span className="rounded-full bg-lime-50 px-2.5 py-1 text-[12px] font-bold text-[#4a6100] ring-1 ring-lime/60">{L.communities.pts(p!)}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[12px] text-ink-4">{L.communities.note}</p>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="scroll-mt-20 border-y border-line bg-chalk-2/60">
        <div className="mx-auto max-w-[1240px] px-5 py-20 sm:px-8 lg:py-28">
          <div className="text-center">
            <div className="eyebrow text-pitch">{L.pricing.eyebrow}</div>
            <h2 className="display mt-2 text-[44px] text-ink sm:text-[60px]">{L.pricing.title}</h2>
            <p className="mx-auto mt-3 max-w-xl text-[16px] text-ink-2">{L.pricing.body}</p>
          </div>
          <div className="mt-12 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {DEFAULT_PLANS.map((p) => {
              const featured = p.code === 'creator';
              const tr = (t.billing.plan as Record<string, { tagline: string; highlights: string } | undefined>)[p.code];
              const name = p.code === 'free' ? t.billing.free : p.name;
              return (
                <div key={p.code} className={`relative flex flex-col rounded-[24px] p-6 ${featured ? 'bg-ink text-chalk shadow-[var(--shadow-pop)]' : 'bg-paper text-ink ring-1 ring-line'}`}>
                  {featured && <span className="absolute -top-3 left-6 rounded-full bg-lime px-3 py-1 text-[11px] font-bold text-ink">{L.pricing.popular}</span>}
                  <h3 className="display display-normal text-[26px]">{name}</h3>
                  <p className={`text-[13.5px] ${featured ? 'text-chalk/70' : 'text-ink-3'}`}>{tr?.tagline ?? p.tagline}</p>
                  <div className="mt-5">
                    <span className="display text-[44px]">{p.priceEtbCents === 0 ? t.billing.free : (p.priceEtbCents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}</span>
                    {p.priceEtbCents > 0 && <span className={`ml-1 text-[14px] font-semibold ${featured ? 'text-chalk/70' : 'text-ink-3'}`}>{L.pricing.perMonth}</span>}
                    {p.priceUsdCents > 0 && <div className={`text-[12.5px] ${featured ? 'text-chalk/60' : 'text-ink-4'}`}>{L.pricing.orUsd(money(p.priceUsdCents, 'USD', locale))}</div>}
                  </div>
                  <ul className="mt-6 flex-1 space-y-2.5 text-[14px]">
                    {(tr ? tr.highlights.split('|') : p.highlights).map((h) => (
                      <li key={h} className="flex gap-2">
                        <Check className={`mt-0.5 size-4 shrink-0 ${featured ? 'text-lime' : 'text-pitch'}`} strokeWidth={3} />
                        {h}
                      </li>
                    ))}
                  </ul>
                  <ButtonLink href="/signup" variant={featured ? 'accent' : 'secondary'} className="mt-6 w-full">
                    {p.priceEtbCents === 0 ? L.nav.startFree : t.billing.get(name)}
                  </ButtonLink>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-[880px] scroll-mt-20 px-5 py-20 sm:px-8 lg:py-28">
        <h2 className="display text-center text-[44px] text-ink sm:text-[56px]">{L.faq.title}</h2>
        <div className="mt-10 divide-y divide-line rounded-[24px] bg-paper ring-1 ring-line">
          {FAQ.map((n) => (
            <details key={n} className="group px-6 py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16px] font-bold text-ink">
                {L.faq[`q${n}`]}
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-chalk text-ink transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{L.faq[`a${n}`]}</p>
            </details>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="px-5 pb-20 sm:px-8">
        <div className="relative mx-auto max-w-[1240px] overflow-hidden rounded-[36px] bg-ink px-6 py-16 text-center text-chalk sm:px-12">
          <div className="pitch-lines absolute inset-0 opacity-50" aria-hidden />
          <div className="relative">
            <Sparkles className="mx-auto size-8 text-lime" />
            <h2 className="display mx-auto mt-4 max-w-3xl text-[44px] sm:text-[72px]">{L.cta.title}</h2>
            <ButtonLink href={TRY} variant="accent" size="lg" className="mt-8" iconRight={<ArrowRight className="size-5" />}>
              {L.cta.button}
            </ButtonLink>
          </div>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-6 px-5 py-10 sm:px-8 md:flex-row md:items-start md:justify-between">
          <div className="max-w-md">
            <Logo />
            <p className="mt-3 text-[12.5px] leading-relaxed text-ink-3">{t.common.disclaimer}</p>
          </div>
          <nav className="grid grid-cols-2 gap-x-10 gap-y-2 text-[14px] font-semibold text-ink-2" aria-label={L.footer.label}>
            <Link href="/signup" className="hover:text-ink">{L.footer.signUp}</Link>
            <Link href="/login" className="hover:text-ink">{L.footer.signIn}</Link>
            <a href="#pricing" className="hover:text-ink">{L.footer.pricing}</a>
            <a href="#faq" className="hover:text-ink">{L.footer.faq}</a>
            <Link href="/community-rules" className="hover:text-ink">{L.footer.rules}</Link>
            <Link href="/privacy" className="hover:text-ink">{L.footer.privacy}</Link>
            <Link href="/terms" className="hover:text-ink">{L.footer.terms}</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
