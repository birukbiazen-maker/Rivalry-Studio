'use client';

import { type CommunityDto, slugify } from '@rivalry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CommunityCard } from '@/components/community-card';
import { CrowdArt } from '@/components/illustrations';
import { Button } from '@/components/ui/button';
import { Field, Input, Segmented, Select, Textarea } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Skeleton } from '@/components/ui/primitives';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api, ApiError } from '@/lib/api';
import { useClubs, useMe } from '@/lib/hooks';
import { useFormat, useT } from '@/i18n/provider';
import { clubName } from '@/i18n/data';

function CreateCommunity({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const clubs = useClubs();
  const me = useMe();
  const toast = useToast();
  const t = useT();
  const fmt = useFormat();
  const router = useRouter();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [clubId, setClubId] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [slugError, setSlugError] = useState<string | undefined>();
  useEffect(() => {
    if (!slugTouched) setSlug(slugify(name).slice(0, 40));
  }, [name, slugTouched]);
  useEffect(() => {
    if (open && me.data?.favoriteClub) setClubId(me.data.favoriteClub.id);
  }, [open, me.data]);
  const m = useMutation({
    mutationFn: () => api<CommunityDto>('/communities', { method: 'POST', body: { name, slug, description, clubId: clubId || null, visibility } }),
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: ['communities'] });
      onOpenChange(false);
      toast({ tone: 'success', title: t.communities.live(c.name), description: t.communities.builderBadge });
      router.push(`/c/${c.slug}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'slug_taken') setSlugError(e.message);
      else toast({ tone: 'error', title: t.communities.notCreated, description: errorMessage(e) });
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t.communities.startTitle}
      description={t.communities.startBody}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t.common.cancel}
          </Button>
          <Button variant="accent" loading={m.isPending} disabled={name.trim().length < 3 || slug.length < 3} onClick={() => m.mutate()}>
            {t.communities.create}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-4">
        <Field label={t.communities.name} htmlFor="cm-name">
          <Input id="cm-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={t.communities.namePlaceholder} />
        </Field>
        <Field label={t.communities.address} htmlFor="cm-slug" hint={`rivalry.app/c/${slug || '…'}`} error={slugError}>
          <Input id="cm-slug" value={slug} maxLength={40} onChange={(e) => { setSlugTouched(true); setSlugError(undefined); setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '')); }} />
        </Field>
        <Field label={t.communities.description} htmlFor="cm-desc">
          <Textarea id="cm-desc" rows={3} className="min-h-0" value={description} maxLength={400} onChange={(e) => setDescription(e.target.value)} placeholder={t.communities.descriptionPlaceholder} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.communities.club} htmlFor="cm-club" optional>
            <Select id="cm-club" value={clubId} onChange={(e) => setClubId(e.target.value)}>
              <option value="">{t.communities.allClubs}</option>
              {clubs.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {clubName(c, c.name, fmt.locale)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.communities.visibility} htmlFor="cm-vis">
            <Select id="cm-vis" value={visibility} onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}>
              <option value="public">{t.communities.public}</option>
              <option value="private">{t.communities.private}</option>
            </Select>
          </Field>
        </div>
      </div>
    </Dialog>
  );
}

export default function Communities() {
  const t = useT();
  const me = useMe();
  const [filter, setFilter] = useState<'all' | 'mine' | 'club'>('all');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const params = new URLSearchParams();
  if (filter === 'mine') params.set('mine', 'true');
  if (filter === 'club' && me.data?.favoriteClub) params.set('clubId', me.data.favoriteClub.id);
  if (q.trim().length >= 2) params.set('q', q.trim());
  const list = useQuery({ queryKey: ['communities', filter, q.trim()], queryFn: () => api<CommunityDto[]>(`/communities?${params.toString()}`) });
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow text-pitch">{t.communities.eyebrow}</div>
          <h1 className="display mt-1 text-[44px] text-ink sm:text-[52px]">{t.communities.title}</h1>
        </div>
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
          {t.communities.startTitle}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-4" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.communities.search} aria-label={t.communities.search} className="h-11 w-full rounded-full bg-paper pl-10 pr-4 text-[14px] ring-1 ring-line-2 focus:outline-none focus:ring-2 focus:ring-ink" />
        </div>
        <Segmented
          ariaLabel={t.communities.filter}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: t.communities.all },
            { value: 'mine', label: t.communities.joined },
            { value: 'club', label: me.data?.favoriteClub ? `${me.data.favoriteClub.shortName}` : t.communities.myClub },
          ]}
        />
      </div>
      {list.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-52 rounded-[var(--radius-card)]" />
          ))}
        </div>
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !list.data?.length ? (
        <EmptyState art={<CrowdArt />} title={filter === 'mine' ? t.communities.noneJoined : t.communities.noneFound} body={filter === 'mine' ? t.communities.noneJoinedBody : t.communities.noneFoundBody} action={<Button onClick={() => (filter === 'mine' ? setFilter('all') : setCreating(true))}>{filter === 'mine' ? t.communities.browse : t.communities.startTitle}</Button>} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.data.map((c) => (
            <CommunityCard key={c.id} c={c} />
          ))}
        </div>
      )}
      <CreateCommunity open={creating} onOpenChange={setCreating} />
    </div>
  );
}
