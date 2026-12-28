'use client';

import type { MeDto } from '@sceneai/shared';
import { Bell, ChevronRight, Clapperboard, ChartColumn, Coins, Compass, FolderOpen, Goal, Home, ImagePlus, type LucideIcon, Menu as MenuIcon, Plus, Scissors, Settings, Shield, Sparkles, Swords, Target, Users, CreditCard, UserRoundPen } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { Logo, LogoMark } from '@/components/brand';
import { ClubCrest } from '@/components/club';
import { Dialog } from '@/components/ui/overlay';
import { Avatar } from '@/components/ui/primitives';
import { cn } from '@/lib/cn';
import { isSignedOut, useMe } from '@/lib/hooks';
import { GuestShell } from '@/components/guest';
import { VerifyEmailBanner } from '@/components/verify-email';
import { LanguageSwitch } from '@/components/language-switch';
import type { AppMessages } from '@/i18n/dict';
import { useLocale, useT } from '@/i18n/provider';
import { withNext } from '@/lib/next-path';

type NavKey = keyof AppMessages['nav'];
interface NavItem {
  href: string;
  label: NavKey;
  icon: LucideIcon;
  match?: (p: string) => boolean;
}

const PRIMARY: NavItem[] = [
  { href: '/home', label: 'home', icon: Home },
  { href: '/explore', label: 'explore', icon: Compass },
  { href: '/battles', label: 'battles', icon: Swords, match: (p) => p.startsWith('/battles') },
  { href: '/predictions', label: 'predictions', icon: Target, match: (p) => p.startsWith('/predictions') },
  { href: '/shootout', label: 'shootout', icon: Goal },
  { href: '/communities', label: 'communities', icon: Users, match: (p) => p.startsWith('/communities') || p.startsWith('/c/') },
];

const CREATE_OPTIONS = [
  { href: '/studio', title: 'createBanterTitle', body: 'createBanterBody', icon: Sparkles, tone: 'bg-lime text-ink' },
  { href: '/studio/meme', title: 'createMemeTitle', body: 'createMemeBody', icon: ImagePlus, tone: 'bg-flare text-white' },
  { href: '/studio/video/new', title: 'createVideoTitle', body: 'createVideoBody', icon: Clapperboard, tone: 'bg-pitch text-chalk' },
  { href: '/studio/mashup/new', title: 'createMashupTitle', body: 'createMashupBody', icon: Scissors, tone: 'bg-gold text-ink' },
  { href: '/shootout?new=1', title: 'createShootoutTitle', body: 'createShootoutBody', icon: Goal, tone: 'bg-lime text-ink' },
  { href: '/studio/fan', title: 'createFanTitle', body: 'createFanBody', icon: UserRoundPen, tone: 'bg-ink text-lime' },
] as const;

function active(pathname: string, item: NavItem) {
  return item.match ? item.match(pathname) : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function CreateSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t.shell.createTitle} description={t.shell.createDescription}>
      <div className="grid gap-2.5 pb-4">
        {CREATE_OPTIONS.map((o) => (
          <button
            key={o.href}
            type="button"
            onClick={() => {
              onOpenChange(false);
              router.push(o.href);
            }}
            className="flex items-center gap-4 rounded-2xl bg-chalk p-4 text-left ring-1 ring-line transition hover:ring-ink"
          >
            <span className={cn('grid size-12 shrink-0 place-items-center rounded-2xl', o.tone)}>
              <o.icon className="size-6" />
            </span>
            <span>
              <span className="block text-[16px] font-bold text-ink">{t.shell[o.title]}</span>
              <span className="block text-[13px] text-ink-3">{t.shell[o.body]}</span>
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

function SideLink({ item, pathname, badge }: { item: NavItem; pathname: string; badge?: number }) {
  const on = active(pathname, item);
  const t = useT();
  return (
    <Link
      href={item.href}
      aria-current={on ? 'page' : undefined}
      className={cn('group flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-[15px] font-semibold transition', on ? 'bg-ink text-chalk' : 'text-ink-2 hover:bg-ink/[0.05] hover:text-ink')}
    >
      <item.icon className={cn('size-5', on ? 'text-lime' : 'text-ink-3 group-hover:text-ink')} strokeWidth={on ? 2.4 : 2} />
      <span className="flex-1">{t.nav[item.label]}</span>
      {!!badge && <span className="min-w-5 rounded-full bg-flare px-1.5 text-center text-[11px] font-bold text-white">{badge > 99 ? '99+' : badge}</span>}
    </Link>
  );
}

function CreditPill({ me }: { me: MeDto }) {
  const t = useT();
  // Said exactly as shown ("3,060"): voice control finds a button by the words on it.
  const credits = me.credits.toLocaleString();
  return (
    <Link href="/billing" className="inline-flex items-center gap-1.5 rounded-full bg-paper py-1.5 pl-2 pr-3 text-[13px] font-bold text-ink ring-1 ring-line hover:ring-ink-3" aria-label={t.shell.creditsManage(credits)}>
      <Coins className="size-4 text-gold" />
      <span className="tabular">{credits}</span>
    </Link>
  );
}

function breadcrumbsFor(pathname: string, t: AppMessages): { label: string; href?: string }[] {
  const s = t.shell;
  if (pathname === '/studio/meme') return [{ label: s.studioCrumb, href: '/studio' }, { label: s.memeCrumb }];
  if (pathname === '/studio/fan') return [{ label: s.studioCrumb, href: '/studio' }, { label: s.fanCrumb }];
  if (pathname === '/studio/find') return [{ label: s.studioCrumb, href: '/studio' }, { label: s.findCrumb }];
  if (pathname.startsWith('/studio/mashup/')) return [{ label: t.nav.creations, href: '/creations' }, { label: s.mashupCrumb }];
  if (pathname.startsWith('/studio/video/')) return [{ label: t.nav.creations, href: '/creations' }, { label: s.videoCrumb }];
  if (pathname.startsWith('/battles/')) return [{ label: t.nav.battles, href: '/battles' }];
  if (pathname.startsWith('/predictions/')) return [{ label: t.nav.predictions, href: '/predictions' }];
  if (pathname.startsWith('/c/')) return [{ label: t.nav.communities, href: '/communities' }];
  return [];
}

function MobileMenuSheet({ open, onOpenChange, primary, secondary, pathname, unread }: { open: boolean; onOpenChange: (o: boolean) => void; primary: NavItem[]; secondary: NavItem[]; pathname: string; unread: number }) {
  const t = useT();
  const row = (i: NavItem) => {
    const on = active(pathname, i);
    const badge = i.href === '/notifications' ? unread : 0;
    return (
      <Link
        key={i.href}
        href={i.href}
        aria-current={on ? 'page' : undefined}
        onClick={() => onOpenChange(false)}
        className={cn('flex items-center gap-3 rounded-2xl px-3.5 py-3 text-[15px] font-semibold transition', on ? 'bg-ink text-chalk' : 'bg-chalk text-ink-2 hover:text-ink')}
      >
        <i.icon className={cn('size-5', on ? 'text-lime' : 'text-ink-3')} strokeWidth={on ? 2.4 : 2} />
        <span className="flex-1">{t.nav[i.label]}</span>
        {badge > 0 && <span className="min-w-5 rounded-full bg-flare px-1.5 text-center text-[11px] font-bold text-white">{badge > 99 ? '99+' : badge}</span>}
      </Link>
    );
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t.shell.moreMenu} description={t.shell.moreDescription}>
      <div className="space-y-4 pb-5">
        <nav className="grid grid-cols-1 gap-1.5 sm:grid-cols-2" aria-label={t.nav.main}>
          {primary.map(row)}
        </nav>
        <nav className="grid grid-cols-1 gap-1.5 border-t border-line pt-4 sm:grid-cols-2" aria-label={t.nav.account}>
          {secondary.map(row)}
        </nav>
      </div>
    </Dialog>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const me = useMe();
  const t = useT();
  const { locale, setLocale, chosen } = useLocale();
  const [createOpen, setCreateOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // Someone without an account may make one video. Remembered while the question is asked
  // again, so what they typed isn't thrown away with the page.
  const signedOut = isSignedOut(me.error);
  const [visitor, setVisitor] = useState(false);
  useEffect(() => {
    if (signedOut) setVisitor(true);
    else if (me.data) setVisitor(false);
  }, [signedOut, me.data]);
  const guest = !signedOut && !!me.data?.guest;
  const forGuests = pathname.startsWith('/studio/video/');
  const forVisitors = pathname === '/studio/video/new';

  // Until someone picks a language here, follow the language on their profile.
  useEffect(() => {
    const preferred = me.data?.guest ? undefined : me.data?.language;
    if (!chosen && (preferred === 'am' || preferred === 'en') && preferred !== locale) setLocale(preferred);
  }, [chosen, me.data, locale, setLocale]);

  useEffect(() => {
    if (signedOut) {
      if (!forVisitors) router.replace(withNext('/login', pathname + window.location.search));
    } else if (guest) {
      if (!forGuests && !me.isFetching) router.replace(withNext('/signup', pathname + window.location.search));
    } else if (me.data && !me.data.onboarded) router.replace(pathname === '/home' ? '/onboarding' : withNext('/onboarding', pathname + window.location.search));
  }, [signedOut, guest, forVisitors, forGuests, me.data, me.isFetching, pathname, router]);

  if (guest ? forGuests : forVisitors && (signedOut || (visitor && !me.data))) return <GuestShell>{children}</GuestShell>;

  if (!me.data || guest) {
    return (
      <div className="grid min-h-dvh place-items-center" aria-busy>
        {me.error && !signedOut ? (
          <div className="max-w-sm text-center">
            <LogoMark size={44} className="mx-auto mb-4" />
            <p className="font-semibold text-ink">{t.shell.cantReach}</p>
            <p className="mt-1 text-[14px] text-ink-3">{me.error.message}</p>
            <button className="mt-4 rounded-full bg-ink px-5 py-2.5 text-[14px] font-semibold text-chalk" onClick={() => me.refetch()}>
              {t.common.tryAgain}
            </button>
          </div>
        ) : (
          <LogoMark size={44} className="animate-pulse-soft" />
        )}
      </div>
    );
  }
  const user = me.data;
  const secondary: NavItem[] = [
    { href: `/u/${user.username}`, label: 'profile', icon: Users, match: (p) => p === `/u/${user.username}` },
    { href: '/creations', label: 'creations', icon: FolderOpen },
    { href: '/dashboard', label: 'dashboard', icon: ChartColumn },
    { href: '/notifications', label: 'notifications', icon: Bell },
    { href: '/billing', label: 'billing', icon: CreditCard },
    { href: '/settings', label: 'settings', icon: Settings },
    ...(user.role !== 'USER' ? [{ href: '/admin', label: 'admin' as const, icon: Shield }] : []),
  ];
  const mobileTabs: (NavItem | 'create')[] = [PRIMARY[0]!, PRIMARY[1]!, 'create', PRIMARY[2]!, { href: `/u/${user.username}`, label: 'profile', icon: Users, match: (p: string) => p.startsWith('/u/') || p === '/settings' || p === '/billing' || p === '/creations' || p === '/dashboard' }];
  const crumbs = breadcrumbsFor(pathname, t);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[264px_1fr]">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-chalk px-4 py-5 lg:flex">
        <Logo href="/home" className="px-2" />
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="mt-6 flex items-center justify-center gap-2 rounded-2xl bg-lime px-4 py-3.5 text-[15px] font-bold text-ink shadow-[0_1px_0_rgb(255_255_255/0.5)_inset,0_10px_24px_-12px_rgb(120_160_10/0.9)] transition hover:bg-lime-600 active:scale-[0.98]"
        >
          <Plus className="size-5" strokeWidth={2.75} /> {t.nav.create}
        </button>
        <nav className="mt-6 space-y-1" aria-label={t.nav.main}>
          {PRIMARY.map((i) => (
            <SideLink key={i.href} item={i} pathname={pathname} />
          ))}
        </nav>
        <div className="mt-6 border-t border-line pt-4">
          <nav className="space-y-1" aria-label={t.nav.account}>
            {secondary.map((i) => (
              <SideLink key={i.href} item={i} pathname={pathname} badge={i.href === '/notifications' ? user.unreadNotifications : undefined} />
            ))}
          </nav>
        </div>
        <Link href={`/u/${user.username}`} className="mt-auto flex items-center gap-3 rounded-2xl p-2.5 ring-1 ring-line transition hover:bg-paper">
          <Avatar src={user.avatarUrl} name={user.displayName} size={38} ring={user.favoriteClub?.primaryColor} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-bold text-ink">{user.displayName}</span>
            <span className="block truncate text-[12px] text-ink-3">
              Lv {user.level} · {user.plan.name}
            </span>
          </span>
          {user.favoriteClub && <ClubCrest club={user.favoriteClub} size={26} />}
        </Link>
      </aside>

      <div className="min-w-0">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-1.5 border-b border-line/80 bg-chalk/90 px-2.5 py-2.5 backdrop-blur-md sm:gap-3 sm:px-4 lg:hidden">
          <Logo href="/home" className="gap-1.5 sm:gap-2" />
          <div className="flex items-center gap-0.5 sm:gap-1.5">
            <LanguageSwitch signedIn />
            <CreditPill me={user} />
            <Link href="/notifications" className="relative grid size-9 place-items-center rounded-full text-ink-2 hover:bg-ink/5 sm:size-10" aria-label={user.unreadNotifications ? t.shell.notificationsUnread(user.unreadNotifications) : t.nav.notifications}>
              <Bell className="size-5" />
              {user.unreadNotifications > 0 && <span className="absolute right-1.5 top-1.5 size-2.5 rounded-full bg-flare ring-2 ring-chalk sm:right-2 sm:top-2" />}
            </Link>
            <button type="button" onClick={() => setMenuOpen(true)} className="grid size-9 place-items-center rounded-full text-ink-2 hover:bg-ink/5 sm:size-10" aria-label={t.shell.moreMenu}>
              <MenuIcon className="size-5" />
            </button>
          </div>
        </header>
        {/* Desktop utility bar */}
        <div className="sticky top-0 z-20 hidden items-center justify-between gap-3 bg-chalk/85 px-8 py-3 backdrop-blur-md lg:flex">
          <nav aria-label={t.shell.breadcrumb} className="min-w-0">
            {crumbs.length > 0 && (
              <ol className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-3">
                {crumbs.map((c, idx) => (
                  <li key={`${c.label}-${idx}`} className="flex items-center gap-1.5">
                    {idx > 0 && <ChevronRight className="size-3.5 text-ink-4" aria-hidden />}
                    {c.href ? (
                      <Link href={c.href} className="transition hover:text-ink hover:underline">
                        {c.label}
                      </Link>
                    ) : (
                      <span className="text-ink" aria-current="page">
                        {c.label}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </nav>
          <div className="flex items-center gap-3">
            <LanguageSwitch signedIn />
            <CreditPill me={user} />
            <Link href="/notifications" className="relative grid size-10 place-items-center rounded-full bg-paper text-ink-2 ring-1 ring-line hover:text-ink" aria-label={user.unreadNotifications ? t.shell.notificationsUnread(user.unreadNotifications) : t.nav.notifications}>
              <Bell className="size-[18px]" />
              {user.unreadNotifications > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-flare px-1 text-center text-[10px] font-bold leading-5 text-white">{user.unreadNotifications}</span>}
            </Link>
          </div>
        </div>

        <VerifyEmailBanner me={user} />
        <main className="mx-auto w-full max-w-[1180px] px-4 pb-32 pt-4 sm:px-6 lg:px-8 lg:pb-16 lg:pt-2">{children}</main>
        <footer className="mx-auto hidden max-w-[1180px] px-8 pb-10 text-[11.5px] leading-relaxed text-ink-4 lg:block">{t.common.disclaimer}</footer>
      </div>

      {/* Mobile bottom navigation */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 px-2 pt-2 backdrop-blur-md lg:hidden" aria-label={t.nav.main}>
        <ul className="grid grid-cols-5 items-end">
          {mobileTabs.map((tab) =>
            tab === 'create' ? (
              <li key="create" className="flex justify-center">
                <button type="button" onClick={() => setCreateOpen(true)} className="-mt-7 grid size-15 place-items-center rounded-full bg-lime text-ink shadow-[0_10px_24px_-8px_rgb(120_160_10/0.9),0_0_0_5px_#fffdf8] active:scale-95" aria-label={t.nav.create}>
                  <Plus className="size-7" strokeWidth={2.75} />
                </button>
              </li>
            ) : (
              <li key={tab.href}>
                <Link href={tab.href} aria-current={active(pathname, tab) ? 'page' : undefined} className={cn('flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10.5px] font-semibold', active(pathname, tab) ? 'text-ink' : 'text-ink-4')}>
                  <tab.icon className="size-6" strokeWidth={active(pathname, tab) ? 2.4 : 1.9} />
                  {t.nav[tab.label]}
                </Link>
              </li>
            ),
          )}
        </ul>
      </nav>
      <CreateSheet open={createOpen} onOpenChange={setCreateOpen} />
      <MobileMenuSheet open={menuOpen} onOpenChange={setMenuOpen} primary={PRIMARY} secondary={secondary} pathname={pathname} unread={user.unreadNotifications} />
    </div>
  );
}
