'use client';

import { type MemeSpec, renderMemeSvg } from '@sceneai/shared';
import { useMemo } from 'react';
import { cn } from '@/lib/cn';

/** Renders a meme spec with the same compositor the server uses for export. */
export function MemePreview({ spec, backgroundHref, className, label }: { spec: MemeSpec; backgroundHref?: string | null; className?: string; label?: string }) {
  const svg = useMemo(() => renderMemeSvg(spec, { backgroundHref }).replace(/width="\d+" height="\d+"/, 'width="100%" height="100%"'), [spec, backgroundHref]);
  return <div role="img" aria-label={label ?? `${spec.topText} / ${spec.bottomText}`} className={cn('overflow-hidden', className)} dangerouslySetInnerHTML={{ __html: svg }} />;
}
