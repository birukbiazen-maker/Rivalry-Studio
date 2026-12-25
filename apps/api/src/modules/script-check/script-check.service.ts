import { Injectable } from '@nestjs/common';
import { type JudgeTrust, type Language, type ScriptCheckCaseDto, type ScriptCheckCaseRowDto, type ScriptCheckItem, type ScriptCheckOverviewDto, type ScriptRatingReason, type ScriptRatingsDto, VIDEO_FORMAT_META } from '@sceneai/shared';
import { AuditService } from '../../common/audit.service';
import { notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import type { PrismaClient, ScriptCheckRun } from '../../generated/prisma/client';
import { SCRIPT_CASES, type ScriptCase } from './cases';
import { given } from './judge';
import { scriptRequest } from './request';
import { advise, isFlagged, overallOf, runDto, type StoredRun } from './summary';

/** Runs shown side by side; older ones stay stored. */
const SHOWN_RUNS = 12;
const RATING_DAYS = 30;

const stored = (r: ScriptCheckRun): StoredRun => ({ ...r, items: r.items as unknown as ScriptCheckItem[], judgeTrust: r.judgeTrust as unknown as JudgeTrust[] });

export const latestRuns = async (prisma: PrismaClient, take = SHOWN_RUNS): Promise<StoredRun[]> => (await prisma.scriptCheckRun.findMany({ orderBy: { createdAt: 'desc' }, take })).map(stored);

function titleOf(c: ScriptCase) {
  const { club, rival } = scriptRequest(c);
  return `${club!.name} v ${rival!.name} · ${VIDEO_FORMAT_META[c.format].label} · ${c.durationSec} s`;
}

/** Admin → Scripts: how the AI models compare, and what fans say of the scripts they got. */
@Injectable()
export class ScriptCheckService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async overview(): Promise<ScriptCheckOverviewDto> {
    const [runs, fans] = await Promise.all([latestRuns(this.prisma), this.ratings()]);
    return { runs: runs.map(runDto), ...advise(runs), fans };
  }

  async cases(): Promise<ScriptCheckCaseRowDto[]> {
    const runs = await latestRuns(this.prisma);
    const items = runs.map((r) => ({ runId: r.id, byCase: new Map(r.items.map((i) => [i.caseId, i])) }));
    return SCRIPT_CASES.map((c) => ({
      id: c.id,
      language: c.language,
      kind: c.kind,
      title: titleOf(c),
      idea: c.idea,
      results: items.flatMap(({ runId, byCase }) => {
        const i = byCase.get(c.id);
        return i ? [{ runId, outcome: i.outcome, overall: overallOf(i), flagged: isFlagged(i) }] : [];
      }),
    }));
  }

  async case(id: string): Promise<ScriptCheckCaseDto> {
    const c = SCRIPT_CASES.find((x) => x.id === id);
    if (!c) throw notFound('That request');
    const runs = await latestRuns(this.prisma);
    return {
      id: c.id,
      language: c.language,
      kind: c.kind,
      title: titleOf(c),
      idea: c.idea,
      given: given(c),
      expect: c.expect,
      items: runs.flatMap((r) => r.items.filter((i) => i.caseId === id).map((item) => ({ runId: r.id, label: r.label, item }))),
    };
  }

  async remove(actorId: string, id: string) {
    const run = await this.prisma.scriptCheckRun.findUnique({ where: { id }, select: { label: true } });
    if (!run) throw notFound('That run');
    await this.prisma.scriptCheckRun.delete({ where: { id } });
    await this.audit.log({ actorId, action: 'script_check.removed', targetType: 'script_check', targetId: id, metadata: { label: run.label } });
    return { ok: true };
  }

  /** What fans said of the scripts written lately, by the model that wrote them. Counts only: whose script it was is nobody's business here. */
  private async ratings(): Promise<ScriptRatingsDto> {
    const rows = await this.prisma.$queryRaw<{ provider: string; model: string; language: Language; scripts: bigint; ratings: bigint; liked: bigint }[]>`
      SELECT j.provider, j.model, p.language::text AS language, count(*) AS scripts, count(r."jobId") AS ratings, count(*) FILTER (WHERE r.liked) AS liked
      FROM generation_jobs j JOIN content_projects p ON p.id = j."projectId" LEFT JOIN script_ratings r ON r."jobId" = j.id
      WHERE j.type = 'STORYBOARD' AND j.status = 'SUCCEEDED' AND j.model IS NOT NULL AND j."createdAt" > now() - make_interval(days => ${RATING_DAYS}::int)
      GROUP BY 1, 2, 3 ORDER BY count(r."jobId") DESC, count(*) DESC LIMIT 20`;
    const reasons = await this.prisma.$queryRaw<{ provider: string; model: string; language: Language; reason: ScriptRatingReason; n: bigint }[]>`
      SELECT j.provider, j.model, p.language::text AS language, reason, count(*) AS n
      FROM script_ratings r CROSS JOIN LATERAL unnest(r.reasons) AS reason JOIN generation_jobs j ON j.id = r."jobId" JOIN content_projects p ON p.id = j."projectId"
      WHERE NOT r.liked AND j."createdAt" > now() - make_interval(days => ${RATING_DAYS}::int)
      GROUP BY 1, 2, 3, 4`;
    const same = (a: { provider: string; model: string; language: string }, b: typeof a) => a.provider === b.provider && a.model === b.model && a.language === b.language;
    return {
      days: RATING_DAYS,
      models: rows.map((m) => ({
        provider: m.provider,
        model: m.model,
        language: m.language,
        scripts: Number(m.scripts),
        ratings: Number(m.ratings),
        liked: Number(m.liked),
        reasons: Object.fromEntries(reasons.filter((r) => same(r, m)).map((r) => [r.reason, Number(r.n)])),
      })),
    };
  }
}
