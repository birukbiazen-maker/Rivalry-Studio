'use client';

import { ASPECT_RATIO_KEYS, type AspectRatio, type MashupDto, type VideoLanguage } from '@sceneai/shared';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Scissors, Search, Shuffle, UploadCloud } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ChoiceCard, Field, Input, Select } from '@/components/ui/form';
import { Card } from '@/components/ui/primitives';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useFormat, useT } from '@/i18n/provider';
import { LanguageOptions } from '../[id]/language';

const HOW = [
  { key: 'videos', icon: UploadCloud },
  { key: 'direction', icon: Shuffle },
  { key: 'edit', icon: Scissors },
] as const;
const FRAME: Record<AspectRatio, string> = { '9:16': 'h-9 w-5', '1:1': 'size-7', '16:9': 'h-5 w-9' };

/** Starts a mashup: its name, its shape and its language. Everything can be changed later. */
export default function NewMashupPage() {
  const t = useT().mashup;
  const fmt = useFormat();
  const router = useRouter();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [language, setLanguage] = useState<VideoLanguage>(fmt.locale);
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
      <p className="mt-4 text-[14px]">
        <Link href="/studio/find" className="inline-flex items-center gap-1.5 font-semibold text-ink underline underline-offset-2">
          <Search className="size-4" aria-hidden /> {t.findFirst}
        </Link>
      </p>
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
          <Field label={t.language} htmlFor="mashup-language" hint={t.languageNew}>
            <Select id="mashup-language" value={language} onChange={(e) => setLanguage(e.target.value as VideoLanguage)}>
              <LanguageOptions />
            </Select>
          </Field>
          <Button type="submit" variant="accent" size="lg" className="w-full" loading={start.isPending} icon={<ArrowRight className="size-5" />}>
            {t.start}
          </Button>
        </form>
      </Card>
    </div>
  );
}
