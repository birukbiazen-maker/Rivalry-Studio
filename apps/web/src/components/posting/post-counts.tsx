'use client';

import type { ExportDto } from '@sceneai/shared';
import { useFormat, useT } from '@/i18n/provider';
import { count } from '@/i18n/format';

/** YouTube's own numbers for one post, as they are, and when they were read. */
export function PostCounts({ counts }: { counts: ExportDto['counts'] }) {
  const p = useT().posting;
  const fmt = useFormat();
  if (!counts) return null;
  return (
    <span className="text-[13px] text-ink-3">
      <strong className="text-ink">{p.views(count(counts.views))}</strong>
      {counts.likes !== null && ` · ${p.likes(count(counts.likes))}`}
      {counts.comments !== null && ` · ${p.comments(count(counts.comments))}`}
      {` · ${fmt.timeAgo(counts.at)}`}
    </span>
  );
}
