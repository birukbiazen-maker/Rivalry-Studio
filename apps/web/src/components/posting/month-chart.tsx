'use client';

import type { MonthDto } from '@sceneai/shared';
import { useState } from 'react';
import { Segmented } from '@/components/ui/form';
import { cn } from '@/lib/cn';
import { useFormat, useT } from '@/i18n/provider';
import { count } from '@/i18n/format';

const MEASURES = ['videos', 'videoMs', 'renderMs', 'credits', 'exports'] as const;
type Measure = (typeof MEASURES)[number];
const isTime = (m: Measure) => m === 'videoMs' || m === 'renderMs';
/** The next round number up, so that the axis ends on something one can read. */
function niceTop(max: number, time: boolean) {
  const steps = time ? [10, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200, 14_400, 36_000].map((s) => s * 1000) : [1, 10, 100, 1000, 10_000].flatMap((n) => [4, 6, 8, 10, 20, 30].map((x) => x * n));
  return steps.find((s) => s >= max) ?? Math.ceil(max / steps.at(-1)!) * steps.at(-1)!;
}

/** Six months, one measure at a time: columns with their value on hover and focus, and the same numbers as a table. */
export function MonthChart({ months }: { months: MonthDto[] }) {
  const d = useT().dashboard;
  const fmt = useFormat();
  const [measure, setMeasure] = useState<Measure>('videos');
  const [at, setAt] = useState<number | null>(null);
  const say = (m: Measure, v: number) => (isTime(m) ? d.time(v) : count(v));
  // The middle of the month, so that no time zone moves it into another one.
  const name = (month: string) => fmt.monthYear(`${month}-15T12:00:00Z`);
  const top = niceTop(Math.max(...months.map((m) => m[measure])), isTime(measure));
  const shown = at === null ? null : months[at]!;
  return (
    <div className="space-y-4">
      <Segmented size="sm" ariaLabel={d.measure} value={measure} onChange={setMeasure} className="max-w-full flex-wrap rounded-[22px]" options={MEASURES.map((m) => ({ value: m, label: d.measures[m] }))} />
      <div className="grid grid-cols-[auto_1fr] gap-x-3">
        <div className="flex h-44 flex-col justify-between text-right text-[11.5px] text-ink-3 tabular" aria-hidden>
          {[top, top / 2, 0].map((v) => (
            <span key={v} className="-my-2 whitespace-nowrap leading-4">
              {say(measure, v)}
            </span>
          ))}
        </div>
        <div className="relative h-44">
          {[0, 50, 100].map((y) => (
            <div key={y} className="absolute inset-x-0 border-t border-line" style={{ top: `${y}%` }} aria-hidden />
          ))}
          <ul className="relative flex h-full" aria-label={`${d.byMonth}: ${d.measures[measure]}`}>
            {months.map((m, i) => (
              <li key={m.month} className="relative flex-1">
                <button
                  type="button"
                  className="flex h-full w-full items-end justify-center rounded-lg"
                  aria-label={`${name(m.month)}: ${say(measure, m[measure])}`}
                  onPointerEnter={() => setAt(i)}
                  onPointerLeave={() => setAt(null)}
                  onFocus={() => setAt(i)}
                  onBlur={() => setAt(null)}
                >
                  <span className={cn('w-6 max-w-[70%] rounded-t-[4px]', at === i ? 'bg-pitch' : 'bg-[#178a56]')} style={{ height: m[measure] ? `max(2px, ${(m[measure] / top) * 100}%)` : 0 }} aria-hidden />
                </button>
                {shown && at === i && (
                  <div className={cn('pointer-events-none absolute bottom-full z-10 mb-2 whitespace-nowrap rounded-xl bg-ink px-3 py-2 text-chalk shadow-[var(--shadow-pop)]', i === 0 ? 'left-0' : i === months.length - 1 ? 'right-0' : 'left-1/2 -translate-x-1/2')} role="presentation">
                    <div className="text-[14px] font-bold">{say(measure, shown[measure])}</div>
                    <div className="text-[12px] text-chalk/80">{name(shown.month)}</div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
        <div />
        <div className="mt-2 flex text-center text-[11.5px] text-ink-3" aria-hidden>
          {months.map((m) => (
            <span key={m.month} className="flex-1">
              {name(m.month)}
            </span>
          ))}
        </div>
      </div>
      <details className="text-[13.5px]">
        <summary className="cursor-pointer font-semibold text-ink-2">{d.asTable}</summary>
        <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={d.byMonth}>
          <table className="w-full min-w-[520px] text-left tabular">
            <thead>
              <tr className="border-b border-line text-[12.5px] text-ink-3">
                <th className="py-2 pr-3 font-semibold">{d.month}</th>
                {MEASURES.map((m) => (
                  <th key={m} className="py-2 pr-3 font-semibold">
                    {d.measures[m]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.month} className="border-b border-line last:border-0">
                  <th scope="row" className="py-2 pr-3 font-semibold text-ink">
                    {name(m.month)}
                  </th>
                  {MEASURES.map((x) => (
                    <td key={x} className="py-2 pr-3 text-ink-2">
                      {say(x, m[x])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
