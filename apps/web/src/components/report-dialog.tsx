'use client';

import { REPORT_REASON_LABELS, REPORT_REASONS, type ReportReason } from '@rivalry/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Button } from './ui/button';
import { Field, Textarea } from './ui/form';
import { Dialog } from './ui/overlay';
import { errorMessage, useToast } from './ui/toast';

export function ReportDialog({ open, onOpenChange, targetType, targetId }: { open: boolean; onOpenChange: (o: boolean) => void; targetType: 'post' | 'comment' | 'user'; targetId: string }) {
  const toast = useToast();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const m = useMutation({
    mutationFn: () => api('/reports', { method: 'POST', body: { targetType, targetId, reason, details: details || undefined } }),
    onSuccess: () => {
      toast({ tone: 'success', title: 'Thanks — report sent', description: 'Our moderators review every report. Repeated reports hide content until it’s checked.' });
      onOpenChange(false);
      setReason(null);
      setDetails('');
    },
    onError: (e) => toast({ tone: 'error', title: 'Report not sent', description: errorMessage(e) }),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Report this"
      description="Rivalry is for banter about football — not hate, threats or harassment."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="danger" disabled={!reason} loading={m.isPending} onClick={() => m.mutate()}>
            Send report
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-2 pb-3 sm:grid-cols-2" role="radiogroup" aria-label="Reason">
        {REPORT_REASONS.map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={reason === r}
            onClick={() => setReason(r)}
            className={`rounded-xl px-3.5 py-2.5 text-left text-[14px] font-semibold ring-1 transition ${reason === r ? 'bg-ink text-chalk ring-ink' : 'bg-white text-ink ring-line hover:ring-ink-3'}`}
          >
            {REPORT_REASON_LABELS[r]}
          </button>
        ))}
      </div>
      <Field label="Anything we should know?" optional htmlFor="report-details">
        <Textarea id="report-details" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={500} placeholder="Add context for the moderators" />
      </Field>
      <div className="h-4" />
    </Dialog>
  );
}
