'use client';

import { ASPECT_RATIO_KEYS, type AspectRatio, type MashupDto } from '@sceneai/shared';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Scissors, Shuffle, UploadCloud } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ChoiceCard, Field, Input, Segmented } from '@/components/ui/form';
import { Card } from '@/components/ui/primitives';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useFormat, useT } from '@/i18n/provider';

const HOW = [
  { key: 'videos', icon: UploadCloud },
  { key: 'direction', icon: Shuffle },
  { key: 'edit', icon: Scissors },
] as const;
const FRAME: Record<AspectRatio, string> = { '9:16': 'h-9 w-5', '1:1': 'size-7', '16:9': 'h-5 w-9' };

/** Starts a mashup: its name, its shape and the language of its captions. Everything can be changed later but the language. */
export default function NewMashupPage() {
  const t = useT().mashup;
  const fmt = useFormat();
  const router = useRouter();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [language, setLanguage] = useState<'en' | 'am'>(fmt.locale);
  const start = useMutation({
    mutationFn: () => api<MashupDto>('/mashups', { method: 'POST', body: { ...(title.trim() ? { title: title.trim() } : {}), aspectRatio, language } }),
    onSuccess: (m) => router.push(`/studio/mashup/${m.id}?step=videos`),
    onError: (e) => toast({ tone: 'error', title: t.notStarted, description: errorMessage(e) }),
  });
  return (
    <div className="mx-auto max-w-3xl">
      <div className="eyebrow text-pitch">{t.eyebrow}</div>
      <h1 className="display mt-1 text-[44px] text-ink sm:text-[60px]">{t.newTitle}</h1>
      <p className="mt-2 max-w-2xl text-[15px] text-ink-3">{t.newIntro}</p>
      <ol className="mt-6 grid gap-3 sm:grid-cols-3">
        {HOW.map(({ key, icon: Icon }, i) => (
          <li key={key} className="rounded-2xl bg-paper p-4 ring-1 ring-line">
            <Icon className="size-5 text-pitch" aria-hidden />
            <h2 className="mt-2 text-[14.5px] font-bold text-ink">
              {i + 1}. {t.how[key].title}
            </h2>
            <p className="mt-0.5 text-[13px] text-ink-3">{t.how[key].body}</p>
          </li>
        ))}
      </ol>
      <Card className="mt-6 p-5 sm:p-7">
        <form
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            start.mutate();
          }}
        >
          <Field label={t.nameLabel} htmlFor="mashup-name">
            <Input id="mashup-name" value={title} maxLength={80} placeholder={t.namePlaceholder} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <div>
            <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.shapeLabel}</div>
            <div className="grid gap-3 sm:grid-cols-3">
              {ASPECT_RATIO_KEYS.map((a) => (
                <ChoiceCard
                  key={a}
                  selected={aspectRatio === a}
                  onClick={() => setAspectRatio(a)}
                  icon={
                    <span className="grid size-10 place-items-center">
                      <span className={`${FRAME[a]} rounded-[5px] border-2 border-ink`} />
                    </span>
                  }
                  title={`${t.shapes[a].label} ${a}`}
                  description={t.shapes[a].body}
                />
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.captionsIn}</div>
            <Segmented
              ariaLabel={t.captionsIn}
              value={language}
              options={[
                { value: 'en', label: 'English' },
                { value: 'am', label: 'አማርኛ' },
              ]}
              onChange={setLanguage}
            />
          </div>
          <Button type="submit" variant="accent" size="lg" className="w-full" loading={start.isPending} icon={<ArrowRight className="size-5" />}>
            {t.start}
          </Button>
        </form>
      </Card>
    </div>
  );
}
