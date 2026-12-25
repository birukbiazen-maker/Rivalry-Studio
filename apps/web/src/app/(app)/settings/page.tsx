'use client';

import Link from 'next/link';
import { COUNTRIES, HUMOR_STYLE_META, HUMOR_STYLES, type HumorStyle, INTENSITY_META, type MeDto, type MediaRef } from '@sceneai/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, Download, LogOut, ShieldAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ClubCrest, ClubPicker } from '@/components/club';
import { Button } from '@/components/ui/button';
import { Field, Input, Segmented, Select, Switch, Textarea } from '@/components/ui/form';
import { EmailSettings } from '@/components/email-change';
import { FanCard } from '@/components/my-fan';
import { MyVoiceSettings, useMyVoice } from '@/components/my-voice';
import { PushSettings } from '@/components/push-settings';
import { ConfirmWithTelegram, TelegramProblemNote, TelegramSettings, useTelegramConfig, useTelegramReturn } from '@/components/telegram';
import { disablePush } from '@/lib/push';
import { ResendVerificationButton } from '@/components/verify-email';
import { Dialog } from '@/components/ui/overlay';
import { Avatar, Card, Skeleton } from '@/components/ui/primitives';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api, ApiError, download, upload } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useClubs, useMe } from '@/lib/hooks';
import { clubName } from '@/i18n/data';
import { useLocale, useT } from '@/i18n/provider';
import { useRegionName } from '@/i18n/regions';

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 grid gap-4 md:grid-cols-[240px_1fr]">
      <div>
        <h2 className="text-[17px] font-bold text-ink">{title}</h2>
        {description && <p className="mt-1 text-[13.5px] text-ink-3">{description}</p>}
      </div>
      <Card className="space-y-4 p-5">{children}</Card>
    </section>
  );
}

const NOTIF = ['replies', 'comments', 'reactions', 'follows', 'challenges', 'renders', 'matchReminders', 'predictions'] as const;

export default function SettingsPage() {
  const me = useMe();
  const clubs = useClubs();
  const voice = useMyVoice();
  const telegram = useTelegramConfig();
  const back = useTelegramReturn();
  const toast = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const t = useT();
  const { locale, setLocale } = useLocale();
  const regionName = useRegionName();
  const file = useRef<HTMLInputElement>(null);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [country, setCountry] = useState('ET');
  const [picking, setPicking] = useState<'club' | 'rivals' | null>(null);
  const [rivals, setRivals] = useState<string[]>([]);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [deleting, setDeleting] = useState(false);
  const [del, setDel] = useState({ password: '', confirm: '' });
  // A confirmation in Telegram counts for ten minutes.
  const [confirmExpired, setConfirmExpired] = useState(false);

  useEffect(() => {
    if (!me.data) return;
    setDisplayName(me.data.displayName);
    setBio(me.data.bio ?? '');
    setCountry(me.data.country ?? 'ET');
    setRivals(me.data.rivalClubs.map((r) => r.id));
  }, [me.data]);

  // Back from Telegram: the page was empty while it loaded, so go to the right part now.
  const loaded = !!me.data;
  useEffect(() => {
    if (!loaded || !(back.connected || back.confirmed || back.problem)) return;
    if (back.connected) toast({ tone: 'success', title: t.telegram.connected, description: t.telegram.connectedBody });
    if (back.confirmed === 'email') toast({ tone: 'success', title: t.telegram.confirmed });
    // The dialog says it itself: on a phone a notice would cover it.
    if (back.confirmed === 'delete') setDeleting(true);
    document.getElementById(back.section)?.scrollIntoView();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each return
  }, [loaded, back]);

  const onOk = (data: MeDto, title = t.settings.saved) => {
    qc.setQueryData(['me'], data);
    toast({ tone: 'success', title });
  };
  const onErr = (e: unknown) => toast({ tone: 'error', title: t.settings.notSaved, description: errorMessage(e) });
  const profile = useMutation({ mutationFn: (body: object) => api<MeDto>('/me/profile', { method: 'PATCH', body }), onSuccess: (d) => onOk(d), onError: onErr });
  const prefs = useMutation({ mutationFn: (body: object) => api<MeDto>('/me/preferences', { method: 'PATCH', body }), onSuccess: (d) => onOk(d), onError: onErr });
  const avatar = useMutation({
    mutationFn: async (f: File) => {
      const ref = await upload<MediaRef>('/media/upload?purpose=avatar', f);
      return api<MeDto>('/me/profile', { method: 'PATCH', body: { avatarAssetId: ref.id } });
    },
    onSuccess: (d) => onOk(d, t.settings.photoUpdated),
    onError: onErr,
  });
  const password = useMutation({
    mutationFn: () => api('/auth/password', { method: 'POST', body: { currentPassword: pw.current, newPassword: pw.next } }),
    onSuccess: () => {
      setPw({ current: '', next: '' });
      toast({ tone: 'success', title: t.settings.passwordChanged, description: t.settings.otherDevicesOut });
    },
    onError: onErr,
  });
  const passwordLink = useMutation({
    mutationFn: (email: string) => api('/auth/forgot', { method: 'POST', body: { email } }),
    onSuccess: (_, email) => toast({ tone: 'success', title: t.telegram.password.sent, description: t.telegram.password.sentBody(email) }),
    onError: onErr,
  });
  const logoutAll = useMutation({ mutationFn: () => api('/auth/logout-all', { method: 'POST' }), onSuccess: () => router.replace('/login'), onError: onErr });
  const logout = useMutation({
    mutationFn: async () => {
      // Stop pushes to this device for the account that is signing out.
      await disablePush().catch(() => undefined);
      return api('/auth/logout', { method: 'POST', noRefresh: true });
    },
    onSuccess: () => {
      qc.clear();
      router.replace('/');
    },
  });
  const remove = useMutation({
    mutationFn: () => api('/me', { method: 'DELETE', body: { confirm: del.confirm, ...(me.data?.hasPassword ? { password: del.password } : {}) } }),
    onSuccess: () => {
      qc.clear();
      router.replace('/');
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'confirm_with_telegram') setConfirmExpired(true);
      onErr(e);
    },
  });

  if (!me.data) return <Skeleton className="h-96 rounded-[28px]" />;
  const u = me.data;
  const notifications = u.notifications;
  const problemIn = (section: string) => (back.section === section ? back.problem : null);
  const mayDelete = u.hasPassword || (back.confirmed === 'delete' && !confirmExpired);
  const club = clubs.data?.find((c) => c.id === u.favoriteClub?.id);

  return (
    <div className="space-y-8">
      <div>
        <div className="eyebrow text-pitch">{t.settings.eyebrow}</div>
        <h1 className="display mt-1 text-[44px] text-ink">{t.settings.title}</h1>
      </div>

      <Section id="profile" title={t.settings.profile.title} description={t.settings.profile.description}>
        <div className="flex items-center gap-4">
          <Avatar src={u.avatarUrl} name={u.displayName} size={72} ring={u.favoriteClub?.primaryColor} />
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && avatar.mutate(e.target.files[0])} />
          <Button variant="secondary" size="sm" icon={<Camera className="size-4" />} loading={avatar.isPending} onClick={() => file.current?.click()}>
            {t.settings.changePhoto}
          </Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.settings.displayName} htmlFor="s-name">
            <Input id="s-name" value={displayName} maxLength={40} onChange={(e) => setDisplayName(e.target.value)} />
          </Field>
          <Field label={t.settings.country} htmlFor="s-country">
            <Select id="s-country" value={country} onChange={(e) => setCountry(e.target.value)}>
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {regionName(c.code, c.name)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t.settings.bio} htmlFor="s-bio" hint={`${bio.length}/240`}>
          <Textarea id="s-bio" rows={3} className="min-h-0" value={bio} maxLength={240} onChange={(e) => setBio(e.target.value)} />
        </Field>
        <div className="flex justify-end">
          <Button loading={profile.isPending} onClick={() => profile.mutate({ displayName, bio, country })}>
            {t.settings.saveProfile}
          </Button>
        </div>
      </Section>

      <Section id="football" title={t.settings.football.title} description={t.settings.football.description}>
        <div className="grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => setPicking('club')} className="flex items-center gap-3 rounded-2xl bg-white p-3 text-left ring-1 ring-line-2 hover:ring-ink">
            {club ? <ClubCrest club={club} size={40} /> : <span className="size-10 rounded-full bg-chalk-2" />}
            <span>
              <span className="block text-[11px] font-bold uppercase tracking-wider text-ink-4">{t.settings.yourClub}</span>
              <span className="block text-[15px] font-bold text-ink">{club ? clubName(club, club.name, locale) : t.settings.choose}</span>
            </span>
          </button>
          <button type="button" onClick={() => setPicking('rivals')} className="flex items-center gap-3 rounded-2xl bg-white p-3 text-left ring-1 ring-line-2 hover:ring-ink">
            <span className="flex -space-x-2">
              {u.rivalClubs.map((r) => (
                <ClubCrest key={r.id} club={r} size={34} />
              ))}
            </span>
            <span>
              <span className="block text-[11px] font-bold uppercase tracking-wider text-ink-4">{t.settings.rivals}</span>
              <span className="block text-[15px] font-bold text-ink">{u.rivalClubs.map((r) => r.shortName).join(', ') || t.settings.choose}</span>
            </span>
          </button>
        </div>
        <div>
          <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.settings.language}</div>
          <Segmented
            ariaLabel={t.settings.language}
            value={locale}
            onChange={(v) => {
              setLocale(v);
              router.refresh();
              prefs.mutate({ language: v });
            }}
            options={[
              { value: 'en', label: 'English' },
              { value: 'am', label: 'አማርኛ' },
            ]}
          />
          <p className="mt-2 text-[12.5px] text-ink-3">{t.settings.languageHint}</p>
        </div>
      </Section>

      <Section id="studio" title={t.settings.studio.title}>
        <div>
          <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.settings.favouriteStyles}</div>
          <div className="flex flex-wrap gap-1.5">
            {HUMOR_STYLES.map((h) => {
              const on = u.humorStyles.includes(h);
              return (
                <button
                  key={h}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    const next: HumorStyle[] = on ? u.humorStyles.filter((x) => x !== h) : [...u.humorStyles, h].slice(-3);
                    if (next.length) prefs.mutate({ humorStyles: next });
                  }}
                  className={cn('rounded-full px-3 py-1.5 text-[13px] font-semibold ring-1 transition', on ? 'bg-pitch text-chalk ring-pitch' : 'bg-white text-ink-2 ring-line hover:ring-ink-3')}
                >
                  {t.meta.humor[h].label}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.settings.defaultIntensity}</div>
          <Segmented ariaLabel={t.settings.intensity} value={u.defaultIntensity} onChange={(v) => prefs.mutate({ defaultIntensity: v })} options={([1, 2, 3] as const).map((i) => ({ value: i, label: t.meta.intensity[i].label }))} />
        </div>
      </Section>

      <Section id="notifications" title={t.settings.notifications.title} description={t.settings.notifications.description}>
        <div className="divide-y divide-line">
          {NOTIF.map((n) => (
            <Switch key={n} label={t.settings.notif[n].label} description={t.settings.notif[n].description} checked={notifications[n] !== false} onCheckedChange={(v) => prefs.mutate({ notifications: { [n]: v } })} />
          ))}
        </div>
        <PushSettings />
        <div className="mt-4 rounded-2xl bg-paper p-4 ring-1 ring-line">
          <Switch
            label={t.settings.emailMe}
            description={t.settings.emailMeBody}
            checked={notifications.email === true}
            disabled={!u.emailVerified}
            onCheckedChange={(v) => prefs.mutate({ notifications: { email: v } })}
          />
          <p className="mt-2 text-[13px] text-ink-3">
            {!u.email ? (
              t.telegram.email.addFirst
            ) : u.emailVerified ? (
              t.settings.emailsGoTo(u.email)
            ) : (
              <>
                {t.settings.confirmToTurnOn(u.email)} <ResendVerificationButton />
              </>
            )}
          </p>
        </div>
      </Section>

      {(u.telegram || telegram?.enabled) && (
        <Section id="telegram" title={t.telegram.settings.title} description={t.telegram.settings.description}>
          <TelegramProblemNote value={problemIn('telegram')} />
          <TelegramSettings me={u} config={telegram} />
        </Section>
      )}

      <Section id="privacy" title={t.settings.privacy.title}>
        <Switch label={t.settings.followersOnly} description={t.settings.followersOnlyBody} checked={u.profileVisibility === 'followers'} onCheckedChange={(v) => prefs.mutate({ profileVisibility: v ? 'followers' : 'public' })} />
        <Switch label={t.settings.showClub} checked={u.showClubOnProfile} onCheckedChange={(v) => prefs.mutate({ showClubOnProfile: v })} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="text-[13.5px] text-ink-3">{t.settings.exportBody}</p>
          <Button variant="secondary" size="sm" icon={<Download className="size-4" />} onClick={() => download('/me/export', 'sceneai-data-export.json').catch(onErr)}>
            {t.settings.exportData}
          </Button>
        </div>
        <p className="border-t border-line pt-4 text-[13px] text-ink-3">
          {t.settings.readThe}{' '}
          <Link href="/terms" className="font-semibold text-ink underline">{t.settings.terms}</Link>,{' '}
          <Link href="/privacy" className="font-semibold text-ink underline">{t.settings.privacyNotice}</Link> {t.settings.and}{' '}
          <Link href="/community-rules" className="font-semibold text-ink underline">{t.settings.rules}</Link>.
        </p>
      </Section>

      <Section id="my-fan" title={t.myFan.title} description={t.myFan.settingsDescription}>
        <FanCard me={u} />
      </Section>

      {/* A saved voice can always be deleted, even where saving new ones is switched off. */}
      {voice.data && (voice.data.available || voice.data.voice) && (
        <Section id="my-voice" title={t.myVoice.title} description={t.myVoice.description}>
          <MyVoiceSettings data={voice.data} />
        </Section>
      )}

      <Section id="email" title={t.settings.email.title} description={t.settings.email.description}>
        <TelegramProblemNote value={problemIn('email')} />
        <EmailSettings me={u} confirmed={back.confirmed === 'email'} />
      </Section>

      <Section id="security" title={t.settings.security.title}>
        {u.hasPassword ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.auth.currentPassword} htmlFor="pw-cur">
              <Input id="pw-cur" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw((p) => ({ ...p, current: e.target.value }))} />
            </Field>
            <Field label={t.auth.newPassword} htmlFor="pw-new" hint={t.settings.newPasswordHint}>
              <Input id="pw-new" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw((p) => ({ ...p, next: e.target.value }))} />
            </Field>
          </div>
        ) : (
          <p className="text-[14px] text-ink-2">{u.email ? t.telegram.password.offer : t.telegram.password.none}</p>
        )}
        <div className="flex flex-wrap justify-between gap-2">
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" icon={<LogOut className="size-4" />} loading={logout.isPending} onClick={() => logout.mutate()}>
              {t.settings.signOut}
            </Button>
            <Button variant="ghost" size="sm" loading={logoutAll.isPending} onClick={() => logoutAll.mutate()}>
              {t.settings.signOutEverywhere}
            </Button>
          </div>
          {u.hasPassword ? (
            <Button size="sm" disabled={!pw.current || pw.next.length < 10} loading={password.isPending} onClick={() => password.mutate()}>
              {t.settings.changePassword}
            </Button>
          ) : (
            u.email && (
              <Button size="sm" loading={passwordLink.isPending} onClick={() => passwordLink.mutate(u.email!)}>
                {t.telegram.password.send}
              </Button>
            )
          )}
        </div>
      </Section>

      <Section id="danger" title={t.settings.danger.title} description={t.settings.danger.description}>
        <TelegramProblemNote value={problemIn('danger')} />
        <p className="text-[14px] text-ink-2">{t.settings.deleteBody}</p>
        <div>
          <Button variant="danger" icon={<ShieldAlert className="size-4" />} onClick={() => setDeleting(true)}>
            {t.settings.deleteMine}
          </Button>
        </div>
      </Section>

      <Dialog open={picking !== null} onOpenChange={(o) => !o && setPicking(null)} title={picking === 'club' ? t.settings.pickClub : t.settings.pickRivals} size="lg" footer={picking === 'rivals' ? <Button disabled={!rivals.length} loading={prefs.isPending} onClick={() => prefs.mutateAsync({ rivalClubIds: rivals }).then(() => setPicking(null))}>{t.settings.saveRivals}</Button> : undefined}>
        <div className="pb-4">
          {clubs.data && picking === 'club' && (
            <ClubPicker
              clubs={clubs.data}
              selected={u.favoriteClub ? [u.favoriteClub.id] : []}
              exclude={u.rivalClubs.map((r) => r.id)}
              onToggle={(id) => prefs.mutateAsync({ favoriteClubId: id }).then(() => setPicking(null))}
            />
          )}
          {clubs.data && picking === 'rivals' && <ClubPicker clubs={clubs.data} selected={rivals} max={3} exclude={u.favoriteClub ? [u.favoriteClub.id] : []} onToggle={(id) => setRivals((r) => (r.includes(id) ? r.filter((x) => x !== id) : r.length >= 3 ? r : [...r, id]))} />}
        </div>
      </Dialog>

      <Dialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t.settings.deleteTitle}
        description={u.hasPassword ? t.settings.deleteDescription : mayDelete ? t.telegram.deleteType : t.telegram.deleteFirst}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(false)}>
              {t.common.cancel}
            </Button>
            {mayDelete ? (
              <Button variant="danger" disabled={del.confirm !== 'DELETE' || (u.hasPassword && !del.password)} loading={remove.isPending} onClick={() => remove.mutate()}>
                {t.settings.deleteForever}
              </Button>
            ) : (
              <ConfirmWithTelegram what="delete" />
            )}
          </>
        }
      >
        {mayDelete && (
          <div className="space-y-3 pb-4">
            {u.hasPassword && (
              <Field label={t.auth.password} htmlFor="d-pw">
                <Input id="d-pw" type="password" autoComplete="current-password" value={del.password} onChange={(e) => setDel((d) => ({ ...d, password: e.target.value }))} />
              </Field>
            )}
            <Field label={t.settings.typeDelete} htmlFor="d-confirm">
              <Input id="d-confirm" value={del.confirm} onChange={(e) => setDel((d) => ({ ...d, confirm: e.target.value }))} />
            </Field>
          </div>
        )}
      </Dialog>
    </div>
  );
}
