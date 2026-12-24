'use client';

import { REPORT_REASONS, type ReportReason } from '@sceneai/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Button } from './ui/button';
import { Field, Textarea } from './ui/form';
import { Dialog } from './ui/overlay';
import { errorMessage, useToast } from './ui/toast';
import { useT } from '@/i18n/provider';

export function ReportDialog({ open, onOpenChange, targetType, targetId }: { open: boolean; onOpenChange: (o: boolean) => void; targetType: 'post' | 'comment' | 'user'; targetId: string }) {
  const toast = useToast();
  const t = useT();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const m = useMutation({
    mutationFn: () => api('/reports', { method: 'POST', body: { targetType, targetId, reason, details: details || undefined } }),
    onSuccess: () => {
      toast({ tone: 'success', title: t.report.sent, description: t.report.sentBody });
      onOpenChange(false);
      setReason(null);
      setDetails('');
    },
    onError: (e) => toast({ tone: 'error', title: t.report.notSent, description: errorMessage(e) }),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t.report.title}
      description={t.report.description}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t.common.cancel}
          </Button>
          <Button variant="danger" disabled={!reason} loading={m.isPending} onClick={() => m.mutate()}>
            {t.report.send}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-2 pb-3 sm:grid-cols-2" role="radiogroup" aria-label={t.report.reason}>
        {REPORT_REASONS.map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={reason === r}
            onClick={() => setReason(r)}
            className={`rounded-xl px-3.5 py-2.5 text-left text-[14px] font-semibold ring-1 transition ${reason === r ? 'bg-ink text-chalk ring-ink' : 'bg-white text-ink ring-line hover:ring-ink-3'}`}
          >
            {t.meta.reportReason[r]}
          </button>
        ))}
      </div>
      <Field label={t.report.details} optional htmlFor="report-details">
        <Textarea id="report-details" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={500} placeholder={t.report.detailsPlaceholder} />
      </Field>
      <div className="h-4" />
    </Dialog>
  );
}
