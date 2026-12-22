import { DEFAULT_PLANS, DISCLAIMER, formatMoney } from '@rivalry/shared';
import { ArrowRight, Check, Clapperboard, Languages, Mic2, Shield, Sparkles, Swords, Trophy, Users, Wand2 } from 'lucide-react';
import Link from 'next/link';
import { Logo, LogoMark } from '@/components/brand';
import { HeroDemo } from '@/components/landing/hero-demo';
import { ButtonLink } from '@/components/ui/button';

const TICKER = ['Derby day', 'ደርቢ', 'Banter', 'ቀልድ', 'Memes', 'Bragging rights', 'የጉራ መብት', 'Final whistle', 'Group chat ammo', 'ፈረሰኞቹ', 'Matchday'];

const FAQ = [
  { q: 'Is Rivalry free?', a: 'Yes. The Free plan includes daily AI text generations, monthly credits for images and short videos, and full access to battles and communities. Paid plans add more credits, longer videos and pro tools.' },
  { q: 'Does the AI really write in Amharic?', a: 'Yes — Rivalry writes Amharic comedy natively rather than translating English jokes, and every Amharic result is checked for proper Ethiopic script before you see it. Fonts, captions and line breaks are built for Ethiopic text.' },
  { q: 'Is this betting?', a: 'No. Battles and predictions are for points, badges and bragging rights only. There is no money staked, ever.' },
  { q: 'Can I use club logos or match footage?', a: 'No. Rivalry is an independent fan platform. We generate original crests, characters and illustrations, and we do not use broadcast footage or official logos.' },
  { q: 'How do you keep it friendly?', a: 'Banter about football is the whole point. Hate speech, threats, harassment and sharing private information are blocked automatically and reviewed by moderators. Repeatedly reported posts are hidden until checked.' },
  { q: 'How do I pay from Ethiopia?', a: 'Paid plans are priced in Birr for payment via Telebirr, CBE Birr and cards through Chapa once payments are enabled for your account region. International fans can pay in USD where card payments are supported.' },
];

export default function Landing() {
  return (
    <div className="grain overflow-x-clip">
      {/* Nav */}
      <header className="sticky top-0 z-40 border-b border-line/70 bg-chalk/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-4 px-5 py-3 sm:px-8">
          <Logo />
          <nav className="hidden items-center gap-7 text-[14px] font-semibold text-ink-2 md:flex" aria-label="Sections">
            <a href="#create" className="hover:text-ink">Create</a>
            <a href="#battles" className="hover:text-ink">Battles</a>
            <a href="#pricing" className="hover:text-ink">Pricing</a>
            <a href="#faq" className="hover:text-ink">FAQ</a>
          </nav>
          <div className="flex items-center gap-2">
            <ButtonLink href="/login" variant="ghost" size="sm" className="hidden sm:inline-flex">
              Sign in
            </ButtonLink>
            <ButtonLink href="/signup" variant="primary" size="sm">
              Start free
            </ButtonLink>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative">
        <div className="mx-auto grid max-w-[1240px] items-center gap-12 px-5 pb-16 pt-10 sm:px-8 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16 lg:pb-24 lg:pt-16">
          <div className="min-w-0 animate-rise">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-paper py-1 pl-1 pr-3 text-[12.5px] font-semibold text-ink-2 ring-1 ring-line">
              <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] font-bold text-lime">NEW</span>
              AI short videos in Amharic &amp; English
            </div>
            <h1 className="display text-[52px] text-ink sm:text-[76px] xl:text-[88px]">
              Your rivalry.
              <br />
              Your{' '}
              <span className="relative inline-block whitespace-nowrap">
                <span className="relative z-10">creativity.</span>
                <span className="absolute inset-x-[-6px] bottom-[6%] z-0 h-[32%] -skew-x-6 bg-lime" aria-hidden />
              </span>
              <br />
              <span className="text-pitch">Your entertainment.</span>
            </h1>
            <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-ink-2 sm:text-[19px]">
              Turn every match into memes, savage-but-friendly banter and short videos — written for your exact rivalry, in Amharic or English. Then take on rival fans in derby battles for bragging rights.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <ButtonLink href="/signup" variant="accent" size="lg" iconRight={<ArrowRight className="size-5" />}>
                Create your first meme
              </ButtonLink>
              <ButtonLink href="#create" variant="secondary" size="lg">
                See how it works
              </ButtonLink>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[13.5px] font-semibold text-ink-3">
              {['Free to start', 'Native Amharic comedy', 'No betting. Ever.'].map((t) => (
                <li key={t} className="flex items-center gap-1.5">
                  <Check className="size-4 text-pitch" strokeWidth={3} />
                  {t}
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
          <div className="flex w-max animate-[ticker_40s_linear_infinite] gap-8 whitespace-nowrap">
            {[...TICKER, ...TICKER, ...TICKER].map((t, i) => (
              <span key={i} className="display flex items-center gap-8 text-[28px] text-ink">
                {t}
                <LogoMark size={22} />
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Create */}
      <section id="create" className="mx-auto max-w-[1240px] scroll-mt-20 px-5 py-20 sm:px-8 lg:py-28">
        <div className="max-w-2xl">
          <div className="eyebrow text-pitch">Three ways to wind them up</div>
          <h2 className="display mt-2 text-[44px] text-ink sm:text-[64px]">Built for the group chat.</h2>
          <p className="mt-4 text-[17px] leading-relaxed text-ink-2">Pick your club and your rival, set the heat, and let Rivalry’s AI do the rest. You stay in control — edit every word, swap every scene.</p>
        </div>
        <div className="mt-12 grid gap-5 lg:grid-cols-3">
          <article className="flex flex-col rounded-[28px] bg-paper p-7 ring-1 ring-line lg:col-span-2">
            <div className="flex items-center gap-3">
              <span className="grid size-12 place-items-center rounded-2xl bg-lime text-ink">
                <Wand2 className="size-6" />
              </span>
              <h3 className="display display-normal text-[28px] text-ink">Rivalry Studio</h3>
            </div>
            <p className="mt-3 max-w-xl text-[15.5px] leading-relaxed text-ink-2">
              Memes, captions, rivalry jokes, club comparisons, matchday posters and social posts. Choose a style — funny, sarcastic, savage-but-friendly, dramatic, absurd, clever or meme-native — and get several takes to pick from.
            </p>
            <div className="mt-6 grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
              {['Funny', 'Sarcastic', 'Savage (friendly)', 'Dramatic', 'Absurd', 'Clever', 'Meme-style', 'Full derby'].map((s, i) => (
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
              <h3 className="display display-normal text-[28px]">Video Studio</h3>
            </div>
            <p className="mt-3 text-[15.5px] leading-relaxed text-chalk/75">From one sentence to a finished 15–60 second short: script, storyboard, original illustrations, voiceover, captions, music — rendered and ready to post.</p>
            <ol className="mt-6 space-y-2 text-[14px] font-semibold">
              {['Idea', 'Script & storyboard', 'Edit scenes', 'Voice & music', 'Render & share'].map((s, i) => (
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
            <h3 className="display display-normal mt-4 text-[26px] text-ink">Amharic-native</h3>
            <p lang="am" className="am mt-2 text-[20px] font-bold text-ink">ሸረሪቷ ኪራይ መሰብሰብ ጀምራለች።</p>
            <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">Written as Amharic comedy, not translated. Ethiopic-ready fonts, captions and line-breaking from meme to video.</p>
          </article>
          <article className="rounded-[28px] bg-paper p-7 ring-1 ring-line">
            <span className="grid size-12 place-items-center rounded-2xl bg-sky text-white">
              <Mic2 className="size-6" />
            </span>
            <h3 className="display display-normal mt-4 text-[26px] text-ink">Voices &amp; music</h3>
            <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">Commentator and storyteller voices in both languages, plus original music beds — terrace drums, matchday pulse, penalty tension.</p>
          </article>
          <article className="rounded-[28px] bg-paper p-7 ring-1 ring-line">
            <span className="grid size-12 place-items-center rounded-2xl bg-gold text-ink">
              <Shield className="size-6" />
            </span>
            <h3 className="display display-normal mt-4 text-[26px] text-ink">Heat, not hate</h3>
            <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">Facts come from match data with the source shown; jokes are labelled as fiction. Threats, slurs and personal attacks are blocked.</p>
          </article>
        </div>
      </section>

      {/* Battles */}
      <section id="battles" className="scroll-mt-20 bg-pitch text-chalk">
        <div className="pitch-lines">
          <div className="mx-auto grid max-w-[1240px] items-center gap-12 px-5 py-20 sm:px-8 lg:grid-cols-2 lg:py-28">
            <div>
              <div className="eyebrow text-lime">Derby battles</div>
              <h2 className="display mt-2 text-[44px] sm:text-[64px]">Settle it with the whole fanbase watching.</h2>
              <p className="mt-4 max-w-lg text-[17px] leading-relaxed text-chalk/80">Predict the score. Post the funniest meme. Drop the best pre-match banter. The community votes, the backend keeps it fair, and winners take points, badges and weekly glory.</p>
              <div className="mt-8 grid max-w-lg grid-cols-3 gap-3">
                {[
                  { icon: Trophy, t: 'Points & badges' },
                  { icon: Swords, t: 'One vote per fan' },
                  { icon: Users, t: 'Club leaderboards' },
                ].map(({ icon: I, t }) => (
                  <div key={t} className="rounded-2xl bg-white/10 p-4">
                    <I className="size-6 text-lime" />
                    <div className="mt-2 text-[13px] font-bold">{t}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-[28px] bg-paper p-5 text-ink shadow-[var(--shadow-pop)]">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-flare-50 px-2.5 py-0.5 text-[11px] font-bold text-[#b33a0d]">Voting live · example</span>
                <span className="text-[12px] font-semibold text-ink-3">Ends in 1d 4h</span>
              </div>
              <h3 className="mt-3 text-[20px] font-bold">Funniest Addis derby meme</h3>
              <div className="mt-4 space-y-3">
                {[
                  { who: 'Selam T.', line: '“Cold by the third round, like old buna”', pct: 54, c: '#6B3E26' },
                  { who: 'Yonas A.', line: '“The spider is now collecting rent”', pct: 38, c: '#F2B705' },
                  { who: 'Meron A.', line: '“Get in, there’s space!”', pct: 8, c: '#0E5C3A' },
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
              <p className="mt-3 text-[11px] text-ink-4">Illustrative example. Live vote counts are revealed when voting closes.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Communities & creators */}
      <section className="mx-auto max-w-[1240px] px-5 py-20 sm:px-8 lg:py-28">
        <div className="grid gap-12 lg:grid-cols-2">
          <div>
            <div className="eyebrow text-pitch">Communities</div>
            <h2 className="display mt-2 text-[40px] text-ink sm:text-[56px]">Your people. Your stand.</h2>
            <p className="mt-4 max-w-lg text-[16px] leading-relaxed text-ink-2">Join your club’s supporters’ community, start a diaspora watch-party crew, or run your own battles with the Community plan.</p>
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
            <div className="eyebrow text-pitch">Creators</div>
            <h2 className="display mt-2 text-[40px] text-ink sm:text-[56px]">Climb the weekly table.</h2>
            <div className="mt-8 overflow-hidden rounded-[24px] bg-paper ring-1 ring-line">
              {[
                ['1', 'Most-laughed meme of the week', '+300'],
                ['2', 'Battle runner-up', '+180'],
                ['3', 'Exact scoreline called', '+50'],
                ['4', 'Post published', '+10'],
              ].map(([r, t, p]) => (
                <div key={r} className="flex items-center gap-4 border-b border-line px-5 py-4 last:border-0">
                  <span className="display w-6 text-[24px] text-ink-4">{r}</span>
                  <span className="flex-1 text-[14.5px] font-semibold text-ink">{t}</span>
                  <span className="rounded-full bg-lime-50 px-2.5 py-1 text-[12px] font-bold text-[#4a6100] ring-1 ring-lime/60">{p} pts</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[12px] text-ink-4">How points are earned. Rankings reset weekly and monthly; all-time stays forever.</p>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="scroll-mt-20 border-y border-line bg-chalk-2/60">
        <div className="mx-auto max-w-[1240px] px-5 py-20 sm:px-8 lg:py-28">
          <div className="text-center">
            <div className="eyebrow text-pitch">Pricing</div>
            <h2 className="display mt-2 text-[44px] text-ink sm:text-[60px]">Start free. Level up when you’re ready.</h2>
            <p className="mx-auto mt-3 max-w-xl text-[16px] text-ink-2">Prices in Ethiopian Birr, with USD for international fans. Credits pay for images and video; text ideas come with a daily allowance.</p>
          </div>
          <div className="mt-12 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {DEFAULT_PLANS.map((p) => {
              const featured = p.code === 'creator';
              return (
                <div key={p.code} className={`relative flex flex-col rounded-[24px] p-6 ${featured ? 'bg-ink text-chalk shadow-[var(--shadow-pop)]' : 'bg-paper text-ink ring-1 ring-line'}`}>
                  {featured && <span className="absolute -top-3 left-6 rounded-full bg-lime px-3 py-1 text-[11px] font-bold text-ink">Most popular</span>}
                  <h3 className="display display-normal text-[26px]">{p.name}</h3>
                  <p className={`text-[13.5px] ${featured ? 'text-chalk/70' : 'text-ink-3'}`}>{p.tagline}</p>
                  <div className="mt-5">
                    <span className="display text-[44px]">{p.priceEtbCents === 0 ? 'Free' : formatMoney(p.priceEtbCents, 'ETB').replace(' ETB', '')}</span>
                    {p.priceEtbCents > 0 && <span className={`ml-1 text-[14px] font-semibold ${featured ? 'text-chalk/70' : 'text-ink-3'}`}>ETB / month</span>}
                    {p.priceUsdCents > 0 && <div className={`text-[12.5px] ${featured ? 'text-chalk/60' : 'text-ink-4'}`}>or {formatMoney(p.priceUsdCents, 'USD')} / month</div>}
                  </div>
                  <ul className="mt-6 flex-1 space-y-2.5 text-[14px]">
                    {p.highlights.map((h) => (
                      <li key={h} className="flex gap-2">
                        <Check className={`mt-0.5 size-4 shrink-0 ${featured ? 'text-lime' : 'text-pitch'}`} strokeWidth={3} />
                        {h}
                      </li>
                    ))}
                  </ul>
                  <ButtonLink href="/signup" variant={featured ? 'accent' : 'secondary'} className="mt-6 w-full">
                    {p.priceEtbCents === 0 ? 'Start free' : `Get ${p.name}`}
                  </ButtonLink>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-[880px] scroll-mt-20 px-5 py-20 sm:px-8 lg:py-28">
        <h2 className="display text-center text-[44px] text-ink sm:text-[56px]">Questions from the terraces</h2>
        <div className="mt-10 divide-y divide-line rounded-[24px] bg-paper ring-1 ring-line">
          {FAQ.map((f) => (
            <details key={f.q} className="group px-6 py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16px] font-bold text-ink">
                {f.q}
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-chalk text-ink transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{f.a}</p>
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
            <h2 className="display mx-auto mt-4 max-w-3xl text-[44px] sm:text-[72px]">The next match is your next meme.</h2>
            <ButtonLink href="/signup" variant="accent" size="lg" className="mt-8" iconRight={<ArrowRight className="size-5" />}>
              Join Rivalry free
            </ButtonLink>
          </div>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-6 px-5 py-10 sm:px-8 md:flex-row md:items-start md:justify-between">
          <div className="max-w-md">
            <Logo />
            <p className="mt-3 text-[12.5px] leading-relaxed text-ink-3">{DISCLAIMER}</p>
          </div>
          <nav className="grid grid-cols-2 gap-x-10 gap-y-2 text-[14px] font-semibold text-ink-2" aria-label="Footer">
            <Link href="/signup" className="hover:text-ink">Sign up</Link>
            <Link href="/login" className="hover:text-ink">Sign in</Link>
            <a href="#pricing" className="hover:text-ink">Pricing</a>
            <a href="#faq" className="hover:text-ink">FAQ</a>
            <Link href="/community-rules" className="hover:text-ink">Community rules</Link>
            <Link href="/privacy" className="hover:text-ink">Privacy</Link>
            <Link href="/terms" className="hover:text-ink">Terms</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
