'use client';

import { type ProjectScriptDto, type RateScriptInput, SCRIPT_RATING_REASONS, type VideoProjectDto } from '@sceneai/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useT } from '@/i18n/provider';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Card } from './ui/primitives';
import { errorMessage, useToast } from './ui/toast';

/**
 * What the fan thinks of the script the AI wrote. Every tap is saved at once; the same tap
 * again takes it back. Admin → Scripts counts the answers by the AI that wrote them.
 */
export function ScriptRating({ projectId, script }: { projectId: string; script: ProjectScriptDto }) {
  const t = useT().scriptRating;
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['video', projectId];
  const show = (rating: RateScriptInput | null) =>
    // A rewrite may have come in meanwhile: this answer is about the script it was given for.
    qc.setQueryData<VideoProjectDto>(key, (p) => (p?.script?.jobId === script.jobId ? { ...p, script: { ...p.script, rating } } : p));
  const save = useMutation({
    // One after another, so the last tap is the one that stays.
    scope: { id: `script-rating-${script.jobId}` },
    mutationFn: (rating: RateScriptInput | null) => {
      const url = `/video/projects/${projectId}/scripts/${script.jobId}/rating`;
      return rating ? api<ProjectScriptDto>(url, { method: 'PUT', body: rating }) : api<ProjectScriptDto>(url, { method: 'DELETE' });
    },
    onMutate: (rating) => show(rating),
    onError: (e) => {
      toast({ tone: 'error', title: errorMessage(e) });
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const rating = script.rating;
  const say = (liked: boolean) => save.mutate(rating?.liked === liked ? null : { liked, reasons: [] });
  const toggle = (r: RateScriptInput['reasons'][number]) => {
    const now = rating?.reasons ?? [];
    save.mutate({ liked: false, reasons: now.includes(r) ? now.filter((x) => x !== r) : [...now, r] });
  };
  const pill = 'inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-bold ring-1 transition';

  return (
    <Card className="p-4" role="region" aria-label={t.title}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <h2 className="min-w-40 flex-1 text-[14px] font-bold text-ink">{t.title}</h2>
        <div className="flex gap-2">
          {([[true, t.good, ThumbsUp], [false, t.bad, ThumbsDown]] as const).map(([liked, label, Icon]) => (
            <button key={label} type="button" aria-pressed={rating?.liked === liked} onClick={() => say(liked)} className={cn(pill, rating?.liked === liked ? 'bg-ink text-chalk ring-ink' : 'bg-paper text-ink-2 ring-line-2 hover:ring-ink-3')}>
              <Icon className="size-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </div>
      {rating && !rating.liked && (
        <fieldset className="mt-3 border-t border-line pt-3">
          <legend className="float-left mb-2 w-full text-[13px] text-ink-3">{t.whatWrong}</legend>
          <div className="clear-both flex flex-wrap gap-2">
            {SCRIPT_RATING_REASONS.map((r) => {
              const on = rating.reasons.includes(r);
              return (
                <button key={r} type="button" aria-pressed={on} onClick={() => toggle(r)} className={cn(pill, on ? 'bg-lime/40 text-ink ring-lime-600' : 'bg-paper text-ink-2 ring-line-2 hover:ring-ink-3')}>
                  {on && <Check className="size-3.5" aria-hidden />}
                  {t.reasons[r]}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
      <p className="mt-2.5 text-[12.5px] text-ink-3" aria-live="polite">
        {rating ? t.thanks : t.counted}
      </p>
    </Card>
  );
}
