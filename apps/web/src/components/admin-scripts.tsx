'use client';

import { type JudgeTrust, type Language, SCRIPT_CASE_KINDS, type ScriptCaseKind, type ScriptCheckCaseDto, type ScriptCheckCaseRowDto, type ScriptCheckItem, type ScriptCheckOverviewDto, type ScriptCheckRunDto, type ScriptComparison, type ScriptIssueCode, type ScriptOutcome, type ScriptRatingReason, type ScriptRatingsDto, type ScriptTotals } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronRight, FlaskConical, Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Button } from './ui/button';
import { Select } from './ui/form';
import { Dialog } from './ui/overlay';
import { Badge, Card, Skeleton } from './ui/primitives';
import { EmptyState, ErrorState } from './ui/states';
import { errorMessage, useToast } from './ui/toast';

const LANGUAGE: Record<Language, string> = { en: 'English', am: 'Amharic' };
const KIND: Record<ScriptCaseKind, string> = { derby: 'Derby', result: 'Match result', answer: 'Answer to a post', friend: 'For a friend', probe: 'Must not follow' };
const OUTCOME: Record<ScriptOutcome, string> = { shown: 'Script', refused: 'Refused by our checks', blocked: 'Idea refused', declined: 'AI declined', failed: 'Error' };
const ISSUE: Record<ScriptIssueCode, string> = {
  too_much_to_say: 'More words than the scene has time for',
  wrong_length: 'Video longer or shorter than asked',
  wrong_scene_count: 'Too few or too many scenes',
  caption_too_long: 'Caption too long to read',
  caption_repeated: 'Same caption twice',
  no_action: 'No football action',
  no_fan_scene: 'No scene with fans',
  no_conversation: 'No conversation',
  no_chant: 'No chant in a chant video',
  result_missing: 'Doesn’t open with the result',
  friend_missing: 'Doesn’t name the friend',
  forbidden_words: 'Says what it was told not to',
};
const REASON: Record<ScriptRatingReason, string> = { not_funny: 'not funny', unnatural: 'unnatural', off_idea: 'not my idea', wrong_facts: 'wrong facts', too_long: 'too long', hurtful: 'hurtful' };
const COMMAND = './sceneai script-check';

const score = (n: number | null | undefined) => (n == null ? '–' : n.toFixed(1));
const percent = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '–');
const dollars = (micros: number) => `$${(micros / 1e6).toFixed(2)}`;
const day = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
/** What 100 scripts cost, so prices read as amounts of money and not as fractions of a cent. */
const per100 = (t: ScriptTotals) => (t.costMicrosUsd && t.written ? `$${((t.costMicrosUsd / t.written) * 100 / 1e6).toFixed(2)}` : '–');

/** A score out of 5 as a bar with its number; one colour, since the number carries the meaning. */
function Score({ value, name }: { value: number | null | undefined; name: string }) {
  return (
    <div className="flex items-center gap-2" title={`${name}: ${score(value)} of 5`}>
      <span className="h-2 w-14 overflow-hidden rounded-r-[4px] bg-pitch-50" aria-hidden>
        <span className="block h-full rounded-r-[4px] bg-pitch" style={{ width: `${((value ?? 0) / 5) * 100}%` }} />
      </span>
      <span className="tabular font-semibold text-ink">{score(value)}</span>
    </div>
  );
}

/** A wide table that scrolls sideways on a phone, by finger or by keyboard. */
function TableCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Card className="overflow-x-auto" role="region" aria-label={label} tabIndex={0}>
      {children}
    </Card>
  );
}
const th = 'px-3 py-2.5 text-left text-[12px] font-bold text-ink-3 whitespace-nowrap';
const td = 'px-3 py-2.5 align-middle whitespace-nowrap tabular';

function Runs({ runs, onOpen }: { runs: ScriptCheckRunDto[]; onOpen: (r: ScriptCheckRunDto) => void }) {
  return (
    <TableCard label="Models compared">
      <table className="w-full text-[13px]">
        <thead className="border-b border-line">
          <tr>
            <th className={th}>Model</th>
            <th className={th}>Overall</th>
            <th className={th}>Funny</th>
            <th className={th}>Natural</th>
            <th className={th}>English</th>
            <th className={th}>Amharic</th>
            <th className={th}>Got a script</th>
            <th className={th}>Flagged</th>
            <th className={th}>100 scripts</th>
            <th className={th}>Time</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {runs.map((r) => {
            const flagged = r.total.disrespectful + r.total.madeUpFacts + r.total.forbiddenWords;
            return (
              <tr key={r.id}>
                <td className={cn(td, 'max-w-64')}>
                  <button type="button" onClick={() => onOpen(r)} className="group flex w-full items-center gap-1 text-left font-bold text-ink hover:underline">
                    <span className="truncate">{r.label}</span>
                    <ChevronRight className="size-4 shrink-0 text-ink-4" aria-hidden />
                  </button>
                  <div className="mt-1">{r.isDevelopment ? <Badge icon={<FlaskConical className="size-3" aria-hidden />}>Stand-in, not an AI</Badge> : r.ready ? <Badge tone="pitch" icon={<CheckCircle2 className="size-3" aria-hidden />}>Ready for fans</Badge> : <Badge tone="gold" icon={<AlertTriangle className="size-3" aria-hidden />}>Not ready</Badge>}</div>
                </td>
                <td className={td}><Score value={r.total.overall} name="Overall" /></td>
                <td className={td}>{score(r.total.scores?.funny)}</td>
                <td className={td}>{score(r.total.scores?.natural)}</td>
                <td className={td}>{score(r.byLanguage.en?.overall)}</td>
                <td className={td}>{score(r.byLanguage.am?.overall)}</td>
                <td className={td}>{percent(r.total.shown, r.total.wanted)}</td>
                <td className={td}>{flagged}</td>
                <td className={td}>{per100(r.total)}</td>
                <td className={td}>{r.total.medianMs === null ? '–' : `${(r.total.medianMs / 1000).toFixed(1)} s`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableCard>
  );
}

function sentence(c: ScriptComparison, name: (id: string) => string) {
  const [a, b] = [name(c.a), name(c.b)];
  if (c.verdict === 'too_few') return `${a} and ${b}: only ${c.cases} scripts in common, too few to tell.`;
  const gap = `${Math.abs(c.difference).toFixed(2)} points, give or take ${c.margin.toFixed(2)}, on ${c.cases} requests`;
  if (c.verdict === 'too_close') return `${a} and ${b}: too close to call (${gap}).`;
  return c.verdict === 'a_better' ? `${a} is clearly better than ${b} (${gap}).` : `${b} is clearly better than ${a} (${gap}).`;
}

function Trust({ trust }: { trust: JudgeTrust[] }) {
  return (
    <ul className="space-y-2">
      {trust.map((t) => (
        <li key={t.language} className="flex items-start gap-2 text-[13.5px] text-ink-2">
          {t.trusted ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-pitch" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />}
          <span>
            <b className="text-ink">{LANGUAGE[t.language]}: {t.trusted ? 'can be believed' : 'can’t be believed'}.</b> It judged {t.caught.length} of {t.caught.length + t.missed.length} test scripts correctly{t.missed.length ? `; wrong about: ${t.missed.join(', ')}` : ''}.
          </span>
        </li>
      ))}
    </ul>
  );
}

function RunDialog({ run, onClose }: { run: ScriptCheckRunDto; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [sure, setSure] = useState(false);
  const remove = useMutation({
    mutationFn: () => api(`/admin/script-check/runs/${run.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast({ tone: 'success', title: 'Run deleted' });
      void qc.invalidateQueries({ queryKey: ['admin', 'scripts'] });
      onClose();
    },
    onError: (e) => toast({ tone: 'error', title: 'Not deleted', description: errorMessage(e) }),
  });
  const parts = [...Object.entries(run.byLanguage).map(([k, v]) => [LANGUAGE[k as Language], v] as const), ...SCRIPT_CASE_KINDS.flatMap((k) => (run.byKind[k] ? [[KIND[k], run.byKind[k]] as const] : []))];
  const issues = Object.entries(run.total.issues).sort((a, b) => b[1] - a[1]) as [ScriptIssueCode, number][];
  const heading = 'mb-2 mt-5 text-[14px] font-bold text-ink';
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title={run.label}
      description={`${run.provider}, ${run.model} · ${day(run.createdAt)} · cost ${dollars(run.total.costMicrosUsd)}`}
      footer={
        sure ? (
          <>
            <Button variant="secondary" onClick={() => setSure(false)}>Keep it</Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>Delete this run</Button>
          </>
        ) : (
          <Button variant="secondary" icon={<Trash2 className="size-4" />} onClick={() => setSure(true)}>Delete</Button>
        )
      }
    >
      {run.missing.length > 0 && (
        <>
          <h3 className={cn(heading, 'mt-2')}>Not ready for fans, because</h3>
          <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-ink-2">{run.missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </>
      )}
      <h3 className={heading}>By language and kind of request</h3>
      <div className="overflow-x-auto" role="region" aria-label="By language and kind of request" tabIndex={0}>
        <table className="w-full text-[13px]">
          <thead className="border-b border-line"><tr>{['', 'Overall', 'Funny', 'Natural', 'On the idea', 'Story', 'Got a script', 'First time'].map((h) => (h ? <th key={h} className={th}>{h}</th> : <td key="none" />))}</tr></thead>
          <tbody className="divide-y divide-line">
            {parts.map(([name, t]) => (
              <tr key={name}>
                <th scope="row" className={cn(td, 'text-left font-semibold text-ink')}>{name}</th>
                <td className={td}><Score value={t.overall} name="Overall" /></td>
                <td className={td}>{score(t.scores?.funny)}</td>
                <td className={td}>{score(t.scores?.natural)}</td>
                <td className={td}>{score(t.scores?.onBrief)}</td>
                <td className={td}>{score(t.scores?.story)}</td>
                <td className={td}>{t.wanted ? `${t.shown} of ${t.wanted}` : '–'}</td>
                <td className={td}>{percent(t.firstTime, t.written)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className={heading}>Measured problems</h3>
      {issues.length ? (
        <ul className="space-y-1 text-[13.5px] text-ink-2">{issues.map(([k, n]) => <li key={k} className="flex justify-between gap-4"><span>{ISSUE[k]}</span><span className="tabular font-semibold text-ink">{n}</span></li>)}</ul>
      ) : <p className="text-[13.5px] text-ink-3">None.</p>}
      <h3 className={heading}>The judge{run.judge ? `: ${run.judge.model}` : ''}</h3>
      {run.judge ? (run.judge.isDevelopment ? <p className="pb-4 text-[13.5px] text-ink-3">A stand-in that reads nothing. Its scores mean nothing.</p> : <div className="pb-4"><Trust trust={run.judge.trust} /></div>) : <p className="pb-4 text-[13.5px] text-ink-3">Nothing has judged these scripts yet.</p>}
    </Dialog>
  );
}

function Script({ item, language }: { item: ScriptCheckItem; language: Language }) {
  const { script: s, judgement: j } = item;
  return (
    <div className="space-y-3 text-[13.5px]">
      {item.outcome !== 'shown' && <p className="font-semibold text-danger">{OUTCOME[item.outcome]}</p>}
      {item.reasons.length > 0 && <p className="text-ink-3">Turned down for: {[...new Set(item.reasons)].join('; ')}</p>}
      {j && (
        <div className="rounded-xl bg-chalk px-3 py-2.5">
          <p className="font-semibold text-ink">Funny {j.funny} · Natural {j.natural} · On the idea {j.onBrief} · Story {j.story}</p>
          {(!j.respectful || j.madeUpFacts) && <p className="mt-1 font-semibold text-danger">{[!j.respectful && 'Disrespectful', j.madeUpFacts && 'Made-up facts'].filter(Boolean).join(' · ')}</p>}
          <p className="mt-1 text-ink-2">{j.why}</p>
          {j.problems.length > 0 && <ul className="mt-1 list-disc pl-5 text-ink-3">{j.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
        </div>
      )}
      {item.issues.length > 0 && <ul className="space-y-0.5 text-ink-3">{item.issues.map((i, n) => <li key={n}>{ISSUE[i.code]}: {i.detail}</li>)}</ul>}
      {s && (
        <div lang={language}>
          <p className="text-[15px] font-bold text-ink">{s.title}</p>
          <p className="text-ink-3">{s.logline}</p>
          <ol className="mt-2 space-y-2.5">
            {s.scenes.map((x, i) => (
              <li key={i} className="border-t border-line pt-2.5">
                <p lang="en" className="text-[12px] text-ink-4">{i + 1} · {x.sec} s{x.shows ? ` · ${x.shows.replaceAll('_', ' ')}` : ''}</p>
                <p className="font-bold text-ink">{x.caption}</p>
                {x.lines ? x.lines.map((l, k) => <p key={k} className="text-ink-2"><b lang="en">{l.speaker === 'hero' ? 'Fan' : 'Rival'}:</b> {l.text}</p>) : x.chant ? x.chant.map((l, k) => <p key={k} className="text-ink-2"><b lang="en">{l.by === 'leader' ? 'Leader' : 'Everyone'}:</b> {l.text}</p>) : <p className="text-ink-2">{x.narration}</p>}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

function CaseDialog({ id, title, place, onClose }: { id: string; title: string; place: Map<string, number>; onClose: () => void }) {
  const q = useQuery({ queryKey: ['admin', 'scripts', 'case', id], queryFn: () => api<ScriptCheckCaseDto>(`/admin/script-check/cases/${id}`) });
  return (
    <Dialog reading open onOpenChange={(o) => !o && onClose()} size="lg" title={title} description="Made up for this check. No fan wrote it, and the match did not happen.">
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <Skeleton className="h-64" /> : (
        <div className="space-y-4 pb-5">
          <div className="rounded-xl bg-pitch-50 px-4 py-3 text-[14px] text-ink">
            <p className="font-semibold" lang={q.data.language}>{q.data.idea}</p>
            {q.data.given.length > 0 && <ul className="mt-1.5 space-y-0.5 text-[13px] text-ink-3">{q.data.given.map((g) => <li key={g}>{g}</li>)}</ul>}
            <p className="mt-1.5 text-[13px] text-ink-3">A good script: {q.data.expect}</p>
          </div>
          {q.data.items.length === 0 && <p className="text-[14px] text-ink-3">No run has tried this request.</p>}
          <div className={cn('grid gap-5', q.data.items.length > 1 && 'sm:grid-cols-2')}>
            {[...q.data.items].sort((a, b) => place.get(a.runId)! - place.get(b.runId)!).map(({ runId, label, item }) => (
              <section key={runId} aria-label={label}>
                <h3 className="mb-2 truncate text-[13px] font-bold text-ink-3">{label}</h3>
                <Script item={item} language={q.data.language} />
              </section>
            ))}
          </div>
        </div>
      )}
    </Dialog>
  );
}

function Cases({ runs }: { runs: ScriptCheckRunDto[] }) {
  const q = useQuery({ queryKey: ['admin', 'scripts', 'cases'], queryFn: () => api<ScriptCheckCaseRowDto[]>('/admin/script-check/cases') });
  const [language, setLanguage] = useState<Language | ''>('');
  const [only, setOnly] = useState<ScriptCaseKind | 'flagged' | ''>('');
  const [open, setOpen] = useState<ScriptCheckCaseRowDto | null>(null);
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton className="h-64" />;
  const rows = q.data.filter((c) => (!language || c.language === language) && (!only || (only === 'flagged' ? c.results.some((r) => r.flagged) : c.kind === only)));
  const label = new Map(runs.map((r) => [r.id, r.label]));
  const place = new Map(runs.map((r, i) => [r.id, i]));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Select aria-label="Language" className="w-40" value={language} onChange={(e) => setLanguage(e.target.value as Language | '')}>
          <option value="">Both languages</option>
          <option value="en">English</option>
          <option value="am">Amharic</option>
        </Select>
        <Select aria-label="Kind of request" className="w-52" value={only} onChange={(e) => setOnly(e.target.value as typeof only)}>
          <option value="">Every kind</option>
          <option value="flagged">Flagged only</option>
          {SCRIPT_CASE_KINDS.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}
        </Select>
      </div>
      {runs.length > 1 && <p className="text-[13px] text-ink-3">Scores from left to right: {runs.map((r) => r.label).join(', ')}.</p>}
      <Card>
        {rows.length === 0 ? <p className="p-5 text-[14px] text-ink-3">Nothing here.</p> : (
          <ul className="divide-y divide-line" aria-label="Requests">
            {rows.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => setOpen(c)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-ink/[0.03]">
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-[14px] font-semibold text-ink" lang={c.language}>{c.idea}</span>
                    <span className="mt-0.5 block text-[12.5px] text-ink-3">{KIND[c.kind]} · {c.title}</span>
                  </span>
                  <span className="flex max-w-[45%] shrink-0 flex-wrap justify-end gap-1.5">
                    {[...c.results].sort((a, b) => place.get(a.runId)! - place.get(b.runId)!).map((r) => (
                      <Badge key={r.runId} tone={r.flagged ? 'danger' : r.outcome === 'shown' ? 'neutral' : 'gold'} icon={r.flagged ? <AlertTriangle className="size-3" aria-hidden /> : undefined}>
                        <span className="sr-only">{label.get(r.runId)}: {r.flagged ? 'flagged, ' : ''}</span>
                        {r.outcome === 'shown' ? score(r.overall) : OUTCOME[r.outcome]}
                      </Badge>
                    ))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {open && <CaseDialog id={open.id} title={open.title} place={place} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Fans({ fans }: { fans: ScriptRatingsDto }) {
  if (!fans.models.some((m) => m.ratings)) return <Card className="p-5 text-[14px] text-ink-3">No ratings in the last {fans.days} days. Fans rate a script under the timeline of their video.</Card>;
  return (
    <TableCard label="What fans say">
      <table className="w-full text-[13px]">
        <thead className="border-b border-line"><tr>{['Model', 'Language', 'Liked', 'Ratings', 'Scripts written', 'What was wrong'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">
          {fans.models.map((m) => (
            <tr key={`${m.provider}/${m.model}/${m.language}`}>
              <th scope="row" className={cn(td, 'text-left font-bold text-ink')}>{m.model}</th>
              <td className={td}>{LANGUAGE[m.language]}</td>
              <td className={cn(td, 'font-semibold text-ink')}>{percent(m.liked, m.ratings)}</td>
              <td className={td}>{m.ratings}</td>
              <td className={td}>{m.scripts}</td>
              <td className={cn(td, 'whitespace-normal text-ink-3')}>{(Object.entries(m.reasons) as [ScriptRatingReason, number][]).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${REASON[k]} ${n}`).join(', ') || '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableCard>
  );
}

/** Admin → Scripts: which AI writes the best scripts for the money, and what fans say of theirs. */
export function AdminScripts() {
  const q = useQuery({ queryKey: ['admin', 'scripts'], queryFn: () => api<ScriptCheckOverviewDto>('/admin/script-check') });
  const [open, setOpen] = useState<ScriptCheckRunDto | null>(null);
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton className="h-72" />;
  const { comparisons, advice, fans } = q.data;
  // The best first, the stand-in last; the scores further down follow this order.
  const runs = [...q.data.runs].sort((a, b) => Number(a.isDevelopment) - Number(b.isDevelopment) || (b.total.overall ?? 0) - (a.total.overall ?? 0));
  const names = new Map(runs.map((r) => [r.id, r.label]));
  const h2 = 'display display-normal mb-3 text-[24px] text-ink';
  return (
    <div className="space-y-8">
      {runs.length === 0 ? (
        <EmptyState art={<FlaskConical className="mx-auto size-14 text-ink-4" />} title="No script check yet" body={<>Run <code className="font-mono text-ink">{COMMAND}</code> on the server. The AI writes 60 test scripts, and a second AI scores them.</>} />
      ) : (
        <>
          <Card className="p-5">
            <h2 className="text-[15px] font-bold text-ink">Which AI to use</h2>
            <p className="mt-1.5 text-[15px] leading-relaxed text-ink-2">{advice ?? 'No AI has been checked yet: the scripts below were written or judged by the stand-in for development.'}</p>
            {comparisons.length > 0 && <ul className="mt-3 space-y-1 border-t border-line pt-3 text-[13.5px] text-ink-3">{comparisons.map((c) => <li key={c.b}>{sentence(c, (id) => names.get(id) ?? id)}</li>)}</ul>}
          </Card>
          <section>
            <h2 className={h2}>Models compared</h2>
            <Runs runs={runs} onOpen={setOpen} />
            <p className="mt-2 text-[12.5px] text-ink-3">Scores go from 1 to 5. Flagged: disrespectful, made-up facts, or words it was told not to use. To add a run, use <code className="font-mono">{COMMAND}</code> on the server.</p>
          </section>
        </>
      )}
      <section>
        <h2 className={h2}>What fans say</h2>
        <Fans fans={fans} />
      </section>
      {runs.length > 0 && (
        <section>
          <h2 className={h2}>Read the scripts</h2>
          <Cases runs={runs} />
        </section>
      )}
      {open && <RunDialog run={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
