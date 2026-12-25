import type { MemeSpec, PostRefDto } from '@sceneai/shared';
import type { PrismaService } from '../../common/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import type { MediaService } from '../media/media.service';
import { userSummary, userSummaryInclude } from '../users/user.mapper';

/** Posts anyone may see. */
export const VISIBLE_POST = { deletedAt: null, status: 'PUBLISHED', author: { deletedAt: null, suspendedAt: null } } satisfies Prisma.PostWhereInput;

/** What a post shows of the one it answers. */
export const postRefSelect = {
  id: true,
  body: true,
  status: true,
  deletedAt: true,
  authorId: true,
  author: { include: userSummaryInclude },
  project: { select: { title: true, kind: true, deletedAt: true } },
} satisfies Prisma.PostSelect;
type PostRefRow = Prisma.PostGetPayload<{ select: typeof postRefSelect }>;

/** The post as others refer to it, or null when it can't be seen any more. */
export async function postRef(p: PostRefRow | null, media: MediaService): Promise<PostRefDto | null> {
  if (!p || p.deletedAt || p.status !== 'PUBLISHED' || p.author.deletedAt || p.author.suspendedAt) return null;
  const project = p.project && !p.project.deletedAt ? p.project : null;
  return { id: p.id, title: (project?.title ?? p.body.replace(/\s+/g, ' ').trim()).slice(0, 80), kind: project?.kind ?? 'TEXT', author: await userSummary(p.author, media) };
}

/** The post a new creation answers: one that can be seen and is someone else's; null otherwise (it may have been removed meanwhile). */
export async function answerable(prisma: PrismaService, postId: string | null | undefined, userId: string): Promise<string | null> {
  if (!postId) return null;
  return (await prisma.post.findFirst({ where: { id: postId, ...VISIBLE_POST, authorId: { not: userId } }, select: { id: true } }))?.id ?? null;
}

/** What a script needs to know of the post it answers. */
export interface AnsweredPost {
  title: string;
  /** What it says out loud, or shows as text; shortened. */
  words: string;
}

const MAX_WORDS = 700;

/**
 * The published words of the post being answered, for the script writer. A video's are those of the
 * render that was posted, not of edits its maker has made since, which nobody else has seen.
 */
export async function answeredPost(prisma: PrismaService, postId: string | null | undefined): Promise<AnsweredPost | null> {
  if (!postId) return null;
  const p = await prisma.post.findFirst({ where: { id: postId, ...VISIBLE_POST }, select: { body: true, project: { select: { id: true, title: true, kind: true, body: true, memeSpec: true, outputAssetId: true, deletedAt: true } } } });
  if (!p) return null;
  const project = p.project && !p.project.deletedAt ? p.project : null;
  const words: string[] = [];
  if (project?.kind === 'VIDEO' && project.outputAssetId) {
    const render = await prisma.renderJob.findFirst({ where: { projectId: project.id, status: 'SUCCEEDED', outputAssetId: project.outputAssetId }, orderBy: { createdAt: 'desc' }, select: { snapshot: true } });
    const scenes = (render?.snapshot as { scenes?: { order: number; narration: string | null }[] } | null)?.scenes ?? [];
    words.push(...[...scenes].sort((a, b) => a.order - b.order).map((s) => s.narration ?? ''));
  } else if (project?.memeSpec) {
    const meme = project.memeSpec as unknown as MemeSpec;
    words.push(meme.topText, meme.bottomText);
  } else if (project?.kind === 'TEXT') words.push(project.body ?? '');
  words.push(p.body);
  const plain = (s: string) => s.replace(/"{2,}/g, '"').replace(/\s+/g, ' ').trim();
  const said = [...new Set(words.map(plain).filter(Boolean))].join(' / ');
  return { title: plain(project?.title ?? '').slice(0, 80), words: said.length > MAX_WORDS ? `${said.slice(0, MAX_WORDS).trimEnd()}…` : said };
}
