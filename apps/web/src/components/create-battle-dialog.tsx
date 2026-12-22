'use client';

import { CHALLENGE_TYPES, type ChallengeDto, type ChallengeType, type FixturesResponse } from '@rivalry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useClubs } from '@/lib/hooks';
import { Button } from './ui/button';
import { Field, Input, Select, Textarea } from './ui/form';
import { Dialog } from './ui/overlay';
import { errorMessage, useToast } from './ui/toast';
import { useFormat, useT } from '@/i18n/provider';
import { clubName, fixtureSides } from '@/i18n/data';

const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function CreateBattleDialog({ open, onOpenChange, communityId }: { open: boolean; onOpenChange: (o: boolean) => void; communityId?: string }) {
  const toast = useToast();
  const t = useT();
  const fmt = useFormat();
  const router = useRouter();
  const qc = useQueryClient();
  const clubs = useClubs();
  const now = new Date();
  const [type, setType] = useState<ChallengeType>('funniest_meme');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [rules, setRules] = useState<string>(t.createBattle.defaultRules);
  const [home, setHome] = useState('');
  const [away, setAway] = useState('');
  const [fixtureId, setFixtureId] = useState('');
  const [opens, setOpens] = useState(local(now));
  const [closes, setCloses] = useState(local(new Date(now.getTime() + 2 * 86400000)));
  const [voting, setVoting] = useState(local(new Date(now.getTime() + 4 * 86400000)));
  const [prize, setPrize] = useState(200);
  const fixtures = useQuery({ queryKey: ['fixtures', 'battle-create'], queryFn: () => api<FixturesResponse>('/football/fixtures?window=upcoming&limit=20'), enabled: open && type === 'score_prediction' });
  const prediction = type === 'score_prediction';
  const m = useMutation({
    mutationFn: () =>
      api<ChallengeDto>('/challenges', {
        method: 'POST',
        body: {
          title,
          description,
          rules,
          type,
          fixtureId: prediction ? fixtureId || null : null,
          communityId: communityId ?? null,
          homeClubId: home || null,
          awayClubId: away || null,
          opensAt: new Date(opens).toISOString(),
          submissionClosesAt: new Date(prediction && fixtureId ? fixtures.data!.fixtures.find((f) => f.id === fixtureId)!.kickoffAt : closes).toISOString(),
          votingClosesAt: prediction ? null : new Date(voting).toISOString(),
          prizePoints: prediction ? 0 : prize,
        },
      }),
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: ['challenges'] });
      onOpenChange(false);
      toast({ tone: 'success', title: t.createBattle.created });
      router.push(`/battles/${c.slug}`);
    },
    onError: (e) => toast({ tone: 'error', title: t.createBattle.notCreated, description: errorMessage(e) }),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={t.createBattle.title}
      description={t.createBattle.description}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t.common.cancel}
          </Button>
          <Button variant="accent" loading={m.isPending} disabled={title.trim().length < 4 || (prediction && !fixtureId)} onClick={() => m.mutate()}>
            {t.createBattle.create}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 pb-4 sm:grid-cols-2">
        <Field label={t.createBattle.type} htmlFor="b-type">
          <Select id="b-type" value={type} onChange={(e) => setType(e.target.value as ChallengeType)}>
            {CHALLENGE_TYPES.map((ct) => (
              <option key={ct} value={ct}>
                {t.meta.challengeType[ct]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t.createBattle.titleField} htmlFor="b-title">
          <Input id="b-title" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder={t.createBattle.titlePlaceholder} />
        </Field>
        <div className="sm:col-span-2">
          <Field label={t.createBattle.descriptionField} htmlFor="b-desc">
            <Textarea id="b-desc" rows={2} className="min-h-0" value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label={t.createBattle.rules} htmlFor="b-rules">
            <Textarea id="b-rules" rows={2} className="min-h-0" value={rules} maxLength={2000} onChange={(e) => setRules(e.target.value)} />
          </Field>
        </div>
        {prediction ? (
          <div className="sm:col-span-2">
            <Field label={t.createBattle.match} htmlFor="b-fx" hint={t.createBattle.matchHint}>
              <Select id="b-fx" value={fixtureId} onChange={(e) => setFixtureId(e.target.value)}>
                <option value="">{t.createBattle.chooseMatch}</option>
                {fixtures.data?.fixtures.map((f) => (
                  <option key={f.id} value={f.id}>
                    {(({ home, away }) => `${home} v ${away}`)(fixtureSides(f, fmt.locale))} — {fmt.dateTime(f.kickoffAt)}
                    {f.source.isSample ? ` (${t.common.sampleData})` : ''}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : (
          <>
            <Field label={t.createBattle.homeSide} htmlFor="b-home" optional>
              <Select id="b-home" value={home} onChange={(e) => setHome(e.target.value)}>
                <option value="">—</option>
                {clubs.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {clubName(c, c.name, fmt.locale)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t.createBattle.awaySide} htmlFor="b-away" optional>
              <Select id="b-away" value={away} onChange={(e) => setAway(e.target.value)}>
                <option value="">—</option>
                {clubs.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {clubName(c, c.name, fmt.locale)}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        )}
        <Field label={t.createBattle.opens} htmlFor="b-opens">
          <Input id="b-opens" type="datetime-local" value={opens} onChange={(e) => setOpens(e.target.value)} />
        </Field>
        {!prediction && (
          <>
            <Field label={t.createBattle.entriesClose} htmlFor="b-closes">
              <Input id="b-closes" type="datetime-local" value={closes} onChange={(e) => setCloses(e.target.value)} />
            </Field>
            <Field label={t.createBattle.votingCloses} htmlFor="b-voting">
              <Input id="b-voting" type="datetime-local" value={voting} onChange={(e) => setVoting(e.target.value)} />
            </Field>
            <Field label={t.createBattle.prize} htmlFor="b-prize" hint={t.createBattle.prizeHint}>
              <Input id="b-prize" type="number" min={0} max={5000} value={prize} onChange={(e) => setPrize(Number(e.target.value))} />
            </Field>
          </>
        )}
      </div>
    </Dialog>
  );
}
