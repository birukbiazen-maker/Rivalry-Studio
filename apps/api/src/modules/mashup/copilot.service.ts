import { Inject, Injectable } from '@nestjs/common';
import {
  allReadyMade,
  type AskCopilotInput,
  clipsTotalMs,
  COPILOT_ACTIONS,
  type CopilotAction,
  type CopilotNote,
  type CopilotOrder,
  editMashup,
  editsOf,
  type MashupChoices,
  mashupCaptionSize,
  mashupChoicesSchema,
  type MashupDto,
  MIN_CLIPS,
  orderOf,
  type PlanInput,
  type PlannedClip,
  planMashup,
  timelineClipSchema,
  understand,
  VIDEO_LANGUAGES,
  type VideoLanguage,
  type VideoSettings,
  videoSettingsSchema,
  voicedIn,
} from '@sceneai/shared';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { conflict } from '../../common/errors';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { type GenerationJob, Prisma } from '../../generated/prisma/client';
import { type ProviderInfo, TEXT_PROVIDER, type TextProvider, type Usage } from '../ai/types';
import { CreditsService } from '../billing/credits.service';
import { PlansService } from '../billing/plans.service';
import { CancelledError } from '../jobs/cancelled';
import { JobsService } from '../jobs/jobs.service';
import { ModerationService } from '../moderation/moderation.service';
import { writeOrder } from './copilot-writer';
import { choicesOf, MashupsService } from './mashups.service';
import { type WrittenPlan, writePlan } from './plan-writer';
import { clipOf, languageAsked, momentOf } from './rows';

/** Buttons that need no words of their own: done on the spot, by the rules. */
const DIRECT: readonly CopilotAction[] = ['replace', 'react', 'shorten'];
/** How much of a conversation is kept, and how much of it an AI hears again. */
const KEPT_MESSAGES = 60;
const HEARD_MESSAGES = 8;

type Settings = Pick<VideoSettings, 'musicTrack' | 'captionsEnabled' | 'aspectRatio' | 'captionSize' | 'captionFont' | 'voiceEnabled' | 'voiceId' | 'rivalVoiceId'>;
/** A mashup as it was before an answer changed it: its clips, and those choices and settings that were changed. */
const beforeSchema = z.object({
  clips: z.array(timelineClipSchema),
  choices: z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
  settings: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  logline: z.string().nullable(),
  language: z.enum(VIDEO_LANGUAGES).optional(),
});
const json = (value: unknown) => value as Prisma.InputJsonValue;

interface Locked {
  settings: unknown;
  mashup: unknown;
  timelineVersion: number;
  logline: string | null;
  language: VideoLanguage;
}

/**
 * The copilot of a mashup: what its creator asks for, in words or with a button, becomes
 * changes to the real timeline and direction (`editMashup`), and an honest account of them.
 * With an AI text service the words are read (and new ones written) by it, in the worker;
 * without one the rules answer at once.
 */
@Injectable()
export class CopilotService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mashups: MashupsService,
    private readonly plans: PlansService,
    private readonly credits: CreditsService,
    private readonly jobs: JobsService,
    private readonly moderation: ModerationService,
    @Inject(TEXT_PROVIDER) private readonly text: TextProvider,
  ) {}

  async ask(userId: string, id: string, input: AskCopilotInput, requestKey: string): Promise<MashupDto> {
    await this.mashups.owned(userId, id);
    // The same request, sent again by a shaky connection: done once, also when both arrive at the same moment.
    if (!(await this.prisma.copilotMessage.count({ where: { projectId: id, requestKey } })))
      await this.take(userId, id, input, requestKey).catch(async (err) => {
        if (!(await this.prisma.copilotMessage.count({ where: { projectId: id, requestKey } }))) throw err;
      });
    return this.mashups.dto(userId, id);
  }

  private async take(userId: string, id: string, input: AskCopilotInput, requestKey: string) {
    const p = await this.mashups.owned(userId, id);
    await this.mashups.assertNotPlanning(id);
    const clips = await this.prisma.contentScene.findMany({ where: { projectId: id, sourceId: { not: null } }, orderBy: { order: 'asc' }, select: { id: true, caption: true, narration: true } });
    const language = input.language ?? null;
    // A language can be chosen before there is anything to cut.
    if (!language || clips.length) await this.mashups.assertMoments(id, clips.length > 0);
    if (input.text) await this.moderation.assertAllowed(input.text, { surface: 'generation_input' });
    const at = clips.findIndex((c) => c.id === input.clipId);
    const selected = at < 0 ? null : clips[at]!.id;
    const message = { projectId: id, fromCreator: true, text: input.text ?? null, action: input.action ?? null, clip: input.action && !language && selected ? at + 1 : null, notes: json(language ? [{ what: 'language', key: language }] : []), requestKey };
    // The app's own words it says in every language itself; only somebody's own take a writer.
    const direct = language ? allReadyMade(clips.map((c) => ({ caption: c.caption ?? '', say: c.narration ?? '' }))) : !!input.action && DIRECT.includes(input.action);

    if (!this.text.info.isDevelopment && !direct) {
      const cost = await this.plans.cost('mashup_edit');
      const job = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM content_projects WHERE id = ${id} FOR UPDATE`;
        await this.assertIdle(tx, id);
        const m = await tx.copilotMessage.create({ data: message });
        const j = await tx.generationJob.create({ data: { userId, projectId: id, type: 'MASHUP_EDIT', status: 'QUEUED', idempotencyKey: `copilot:${m.id}`, input: { messageId: m.id, clipId: selected }, creditsCharged: cost, stage: 'queued', message: 'Reading what you asked for…' } });
        await this.credits.charge(userId, cost, `gen:${j.id}`, 'Mashup copilot', { type: 'generation', id: j.id }, tx);
        return j;
      });
      return this.jobs.enqueueMedia(job.id);
    }

    const order = input.action ? orderOf(input.action, selected, choicesOf(p), language) : understand(input.text!, { clips, selected });
    // Another cut costs the same here as with the button on the direction page.
    const cost = order?.plan || (order && !order.undo && !language && !clips.length) ? await this.plans.cost('mashup_plan') : 0;
    await this.answer(userId, id, {
      order,
      text: null,
      onlyLanguage: !!language,
      asked: async (tx) => {
        const m = await tx.copilotMessage.create({ data: message });
        return async (changed) => {
          if (changed) await this.credits.charge(userId, cost, `copilot:${m.id}`, 'Mashup plan', { type: 'project', id }, tx);
        };
      },
    });
  }

  /** Takes the last answer back, as long as nothing else has changed since. */
  async undo(userId: string, id: string, messageId: string): Promise<MashupDto> {
    await this.mashups.owned(userId, id);
    await this.mashups.assertNotPlanning(id);
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lock(tx, id);
      if (!(await this.takeBack(tx, id, p, messageId))) throw conflict('The timeline has changed since then, so this can’t be taken back any more.', 'cant_undo');
      await this.say(tx, id, { text: null, notes: [{ what: 'undone' }], timelineVersion: p.timelineVersion + 1 });
    });
    return this.mashups.dto(userId, id);
  }

  /** MASHUP_EDIT, in the worker: an AI reads the request, and the rules do when it can't. */
  async work(job: GenerationJob, stage: (progress: number, message: string) => Promise<void>, stillWanted: () => Promise<void>): Promise<{ info: ProviderInfo | null; usage: Usage; changed: boolean }> {
    const { messageId, clipId } = job.input as { messageId: string; clipId: string | null };
    const id = job.projectId!;
    const m = await this.prisma.copilotMessage.findUnique({ where: { id: messageId } });
    if (!m) throw new CancelledError('the conversation is gone');
    const action = COPILOT_ACTIONS.find((a) => a === m.action) ?? null;
    const language = languageAsked(m);
    const usage: Usage = { inputTokens: 0, outputTokens: 0, costMicrosUsd: 0 };
    // Answered already, by a worker that stopped before it could say so: never done twice.
    const answered = await this.prisma.copilotMessage.findFirst({ where: { projectId: id, fromCreator: false, seq: { gt: m.seq } } });
    if (answered) return { info: answered.text === null ? null : this.text.info, usage, changed: answered.before !== null };
    const [p, scenes, given, limits, before] = await Promise.all([
      this.prisma.contentProject.findUniqueOrThrow({ where: { id } }),
      this.prisma.contentScene.findMany({ where: { projectId: id, sourceId: { not: null } }, orderBy: { order: 'asc' } }),
      this.mashups.planInput(id, randomInt(1_000_000_000)),
      this.plans.limits(job.userId),
      this.prisma.copilotMessage.findMany({ where: { projectId: id, seq: { lt: m.seq } }, orderBy: { seq: 'desc' }, take: HEARD_MESSAGES }),
    ]);
    const choices = choicesOf(p);
    const clips = scenes.map(clipOf);
    await stage(20, 'Working out what to change…');
    const written =
      given && action !== 'restory'
        ? await writeOrder(
            this.text,
            this.moderation,
            {
              input: given.input,
              titles: given.titles,
              clips,
              choices,
              settings: videoSettingsSchema.parse(p.settings),
              text: m.text,
              action,
              selected: clipId,
              before: before.reverse().map((b) => ({ from: b.fromCreator ? ('creator' as const) : ('copilot' as const), text: b.text ?? [b.action, languageAsked(b)].filter(Boolean).join(': '), done: b.notes as unknown as CopilotNote[] })),
              maxSeconds: limits.maxVideoSeconds,
              language,
            },
            usage,
          )
        : null;
    await stillWanted();
    const byRules = () => (action ? orderOf(action, clipId, choices, language) : understand(m.text ?? '', { clips, selected: clipId }));
    await stage(60, 'Editing the timeline…');
    let made = null as WrittenPlan | null;
    const changed = await this.answer(job.userId, id, {
      order: written?.order ?? byRules(),
      text: written?.reply ?? null,
      onlyLanguage: !!language,
      write: async (input, titles) => {
        made = await writePlan(this.text, this.moderation, input, titles, m.text);
        for (const k of ['inputTokens', 'outputTokens', 'costMicrosUsd'] as const) usage[k] += made.usage[k];
        await stillWanted();
        return made;
      },
      // A writer that was told what the creator wants has done all of it; the app's own plan hasn't.
      after: () => (made?.info ? [] : (byRules()?.edits ?? [])),
    });
    return { info: written?.info ?? made?.info ?? null, usage, changed };
  }

  /* ------------------------------------------------------------ doing it */

  private async assertIdle(tx: Tx, projectId: string) {
    const busy = await tx.generationJob.count({ where: { projectId, type: { in: ['MASHUP_PLAN', 'MASHUP_EDIT'] }, status: { in: ['QUEUED', 'RUNNING', 'CANCEL_REQUESTED'] } } });
    if (busy) throw conflict('The clips are being put together. Give it a few seconds.', 'mashup_planning');
  }

  private async lock(tx: Tx, id: string): Promise<Locked> {
    const [row] = await tx.$queryRaw<Locked[]>`SELECT settings, mashup, "timelineVersion", logline, language::text AS language FROM content_projects WHERE id = ${id} FOR UPDATE`;
    return row!;
  }

  /** An answer in the conversation. What came long before it is let go. */
  private async say(tx: Tx, projectId: string, data: { text: string | null; notes: CopilotNote[]; timelineVersion: number; before?: Prisma.InputJsonValue }) {
    await tx.copilotMessage.create({ data: { projectId, fromCreator: false, text: data.text, notes: json(data.notes), timelineVersion: data.timelineVersion, before: data.before } });
    const [old] = await tx.copilotMessage.findMany({ where: { projectId }, orderBy: { seq: 'desc' }, skip: KEPT_MESSAGES, take: 1, select: { seq: true } });
    if (old) await tx.copilotMessage.deleteMany({ where: { projectId, seq: { lte: old.seq } } });
  }

  private forget(tx: Tx, projectId: string) {
    return tx.copilotMessage.updateMany({ where: { projectId, before: { not: Prisma.DbNull } }, data: { before: Prisma.DbNull } });
  }

  /** Puts everything back to before the last answer that changed something; false when that isn't possible any more. */
  private async takeBack(tx: Tx, projectId: string, p: Locked, messageId?: string): Promise<boolean> {
    const last = await tx.copilotMessage.findFirst({ where: { projectId, fromCreator: false, before: { not: Prisma.DbNull } }, orderBy: { seq: 'desc' } });
    const before = beforeSchema.safeParse(last?.before);
    if (!last || !before.success || (messageId && last.id !== messageId) || last.timelineVersion !== p.timelineVersion) return false;
    const sources = await tx.videoSource.findMany({ where: { projectId, status: 'READY' }, select: { id: true, moments: { select: { id: true } } } });
    const here = new Set(sources.map((s) => s.id));
    const moments = new Set(sources.flatMap((s) => s.moments.map((m) => m.id)));
    const clips = before.data.clips.filter((c) => here.has(c.sourceId)).map((c) => ({ ...c, momentId: c.momentId && moments.has(c.momentId) ? c.momentId : null }));
    await this.mashups.replaceTimeline(tx, projectId, clips, {
      mashup: json(mashupChoicesSchema.parse({ ...choicesOf(p), ...before.data.choices })),
      settings: json(videoSettingsSchema.parse({ ...videoSettingsSchema.parse(p.settings), ...before.data.settings })),
      logline: before.data.logline,
      ...(before.data.language ? { language: before.data.language } : {}),
    });
    await this.forget(tx, projectId);
    return true;
  }

  /**
   * Carries an order out and answers. `write`: makes a whole new cut (the app's own planner
   * unless given), `after`: what is still to be done to that cut. `asked` runs inside the
   * same transaction, before anything else, and is told whether something changed.
   */
  private async answer(
    userId: string,
    projectId: string,
    a: {
      order: CopilotOrder | null;
      text: string | null;
      write?: (input: PlanInput, titles: Map<string, string>) => Promise<WrittenPlan>;
      after?: () => CopilotOrder['edits'];
      asked?: (tx: Tx) => Promise<(changed: boolean) => Promise<void>>;
      /** Asked with the button: where there is no timeline yet, none is made for it. */
      onlyLanguage?: boolean;
    },
  ): Promise<boolean> {
    const { order } = a;
    const limits = await this.plans.limits(userId);
    const seed = randomInt(1_000_000_000);
    const notes: CopilotNote[] = [];
    const wanted: CopilotOrder['choices'] = { ...order?.choices };
    if (wanted.targetSec && wanted.targetSec > limits.maxVideoSeconds) {
      wanted.targetSec = limits.maxVideoSeconds;
      notes.push({ what: 'plan_limit', n: limits.maxVideoSeconds });
    }

    // A new cut is made before the timeline is locked: an AI may take a minute over it.
    let made: { clips: PlannedClip[]; storyline: string | null } | null = null;
    const anew = !!order && !order.undo && (order.plan || (!a.onlyLanguage && !(await this.prisma.contentScene.count({ where: { projectId, sourceId: { not: null } } }))));
    if (anew) {
      const given = await this.mashups.planInput(projectId, seed, wanted, order.language);
      made = given && (a.write ? await a.write(given.input, given.titles) : { clips: planMashup(given.input), storyline: null });
      if (!made || made.clips.length < MIN_CLIPS) {
        made = null;
        notes.push({ what: 'no_moments' });
      }
    }
    const failed = anew && !made;

    return this.prisma.$transaction(
      async (tx) => {
        const p = await this.lock(tx, projectId);
        // A plan or another request may have come in between; the job of this one is its own.
        if (a.asked) await this.assertIdle(tx, projectId);
        const settle = await a.asked?.(tx);
        const done = async (changed: boolean, message: Parameters<CopilotService['say']>[2]) => {
          await this.say(tx, projectId, message);
          await settle?.(changed);
          return changed;
        };
        const version = p.timelineVersion;
        if (!order || failed) return done(false, { text: a.text, notes: order ? notes : [{ what: 'not_understood' }], timelineVersion: version });
        if (order.undo) {
          const back = await this.takeBack(tx, projectId, p);
          return done(back, { text: a.text, notes: [{ what: back ? 'undone' : 'cant_undo' }], timelineVersion: back ? version + 1 : version });
        }

        const [rows, sources] = await Promise.all([
          tx.contentScene.findMany({ where: { projectId, sourceId: { not: null } }, orderBy: { order: 'asc' } }),
          tx.videoSource.findMany({ where: { projectId, status: 'READY', durationMs: { not: null } }, orderBy: { order: 'asc' }, include: { moments: { orderBy: { startMs: 'asc' } } } }),
        ]);
        const clips = rows.map(clipOf);
        const old = choicesOf(p);
        const settings = videoSettingsSchema.parse(p.settings);
        const now = { ...old, ...wanted };
        const language = order.language ?? p.language;
        const base = made ? made.clips.map(({ reason: _, ...c }, i) => ({ ...c, id: `new${i}` })) : clips;
        const said = made ? now : old;
        const r = editMashup(
          {
            clips: base,
            moments: sources.flatMap((s) => s.moments.map(momentOf)),
            sources: sources.map((s) => ({ id: s.id, type: s.type.toLowerCase() as 'upload', role: s.role as PlanInput['sources'][number]['role'], durationMs: s.durationMs! })),
            mode: now.mode,
            comedy: said.comedy,
            voices: said.voices,
            style: said.style,
            // What is there is in the old language until an edit changes it; a new cut was made in the new one.
            language: made ? language : p.language,
            seed,
            maxMs: limits.maxVideoSeconds * 1000,
          },
          made ? (a.after?.() ?? order.edits) : editsOf({ ...order, choices: wanted }),
        );
        const choices: MashupChoices = { ...now, comedy: r.comedy, voices: r.voices, style: r.style };

        if (made) {
          notes.push({ what: 'planned', n: r.clips.length });
          if (order.language) notes.push({ what: 'language', key: language });
          if (wanted.format) notes.push({ what: 'format', key: wanted.format });
          else if (wanted.mode) notes.push({ what: 'mode', key: wanted.mode });
          if (wanted.comedy) notes.push({ what: 'comedy', n: wanted.comedy });
          if (wanted.voices) notes.push({ what: 'voices', key: wanted.voices });
          if (wanted.style) notes.push({ what: 'style', key: wanted.style });
          if (wanted.targetSec) notes.push(...lengthNote(r.clips, wanted.targetSec));
        }
        const next: Partial<Settings> = {};
        const { musicTrack, captionsEnabled, aspectRatio } = order.settings;
        if (musicTrack !== undefined) {
          if (musicTrack !== settings.musicTrack) next.musicTrack = musicTrack;
          notes.push({ what: 'music', key: musicTrack });
        }
        if (captionsEnabled !== undefined) {
          if (captionsEnabled !== settings.captionsEnabled) next.captionsEnabled = captionsEnabled;
          notes.push({ what: 'captions', key: captionsEnabled ? 'on' : 'off' });
        }
        if (aspectRatio !== undefined) {
          if (aspectRatio !== settings.aspectRatio) next.aspectRatio = aspectRatio;
          notes.push({ what: 'shape', key: aspectRatio });
        }
        if (language !== p.language) Object.assign(next, changedOnly(settings, voicedIn(settings, language)));
        // A size nobody touched goes with the shape and the language.
        const size = mashupCaptionSize(next.aspectRatio ?? settings.aspectRatio, language);
        if (settings.captionSize === mashupCaptionSize(settings.aspectRatio, p.language) && size !== settings.captionSize) next.captionSize = size;
        if (choices.voices !== 'none' && !settings.voiceEnabled) next.voiceEnabled = true;
        notes.push(...r.notes.filter((n) => n.what !== 'plan_limit' || !notes.some((x) => x.what === n.what)), ...order.notes);
        if (order.render) notes.push({ what: 'ready' });

        const recut = !!made || r.changed;
        const changed = (Object.keys(choices) as (keyof MashupChoices)[]).filter((k) => choices[k] !== old[k]);
        const redirected = Object.keys(next).length > 0 || changed.length > 0 || language !== p.language;
        if (!recut && !redirected) return done(false, { text: a.text, notes, timelineVersion: version });

        const extra = {
          mashup: json(choices),
          ...(Object.keys(next).length ? { settings: json({ ...settings, ...next }) } : {}),
          // The joke in one sentence is in the old language: better none.
          ...(made ? { logline: made.storyline } : language !== p.language ? { logline: null } : {}),
          ...(language !== p.language ? { language } : {}),
        };
        await this.forget(tx, projectId);
        if (recut) await this.mashups.replaceTimeline(tx, projectId, r.clips, extra);
        else await tx.contentProject.update({ where: { id: projectId }, data: extra });
        const before = {
          clips,
          choices: Object.fromEntries(changed.map((k) => [k, old[k]])),
          settings: Object.fromEntries((Object.keys(next) as (keyof Settings)[]).map((k) => [k, settings[k]])),
          logline: p.logline,
          ...(language !== p.language ? { language: p.language } : {}),
        };
        return done(true, { text: a.text, notes, timelineVersion: recut ? version + 1 : version, before: json(before) });
      },
      { timeout: 20_000 },
    );
  }
}

/** Of new settings, those that are different. */
const changedOnly = <T extends object>(old: T, next: Partial<T>) => Object.fromEntries((Object.keys(next) as (keyof T)[]).filter((k) => next[k] !== old[k]).map((k) => [k, next[k]])) as Partial<T>;

/** How long a new cut really is, against what was asked for. */
function lengthNote(clips: Parameters<typeof clipsTotalMs>[0], targetSec: number): CopilotNote[] {
  const sec = Math.round(clipsTotalMs(clips) / 1000);
  return sec < targetSec - 2 ? [{ what: 'not_enough', n: sec }] : [{ what: 'length', n: sec }];
}
