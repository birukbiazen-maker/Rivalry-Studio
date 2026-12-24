import type { INestApplication } from '@nestjs/common';
import { DEFAULT_MEME_SPEC } from '@sceneai/shared';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { previewLines } from '../src/modules/community/post-preview';
import { Mailer } from '../src/modules/mail/mailer';
import { MediaService } from '../src/modules/media/media.service';
import { agent, bootApp, clubId, fan, PASSWORD, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;
beforeAll(async () => {
  ({ app, prisma } = await bootApp());
});
afterAll(() => shutdown(app));

type Fan = Awaited<ReturnType<typeof fan>>;
/** A post with a picture of one colour, as a meme or as a video's poster. */
async function post(f: Fan, over: { kind?: 'MEME' | 'VIDEO'; body?: string; title?: string; language?: 'en' | 'am' } = {}) {
  const put = (kind: 'IMAGE' | 'VIDEO', body: Buffer, mime: string) => app.get(MediaService).put({ ownerId: f.id, kind, source: 'GENERATED', body, mime, width: 720, height: 1280 });
  const picture = over.kind ? await put('IMAGE', await sharp({ create: { width: 720, height: 1280, channels: 3, background: '#E6007E' } }).png().toBuffer(), 'image/png') : null;
  const output = over.kind === 'VIDEO' ? await put('VIDEO', Buffer.from('mp4'), 'video/mp4') : picture;
  const project = over.kind
    ? await prisma.contentProject.create({
        data: { ownerId: f.id, kind: over.kind, title: over.title ?? 'The derby, explained', status: over.kind === 'VIDEO' ? 'RENDERED' : 'READY', memeSpec: over.kind === 'MEME' ? (DEFAULT_MEME_SPEC as object) : undefined, thumbnailAssetId: picture!.id, outputAssetId: output!.id, clubId: await clubId(prisma, 'arsenal'), rivalClubId: await clubId(prisma, 'chelsea') },
      })
    : null;
  return (await f.a.post('/api/posts', { body: over.body ?? 'Third in August. Champions of August.', projectId: project?.id ?? null, communityId: null, fixtureId: null, language: over.language ?? 'en' }).expect(201)).body as { id: string; project: { clubId: string; rivalClubId: string } | null };
}
const outside = () => agent(app); // an app fetching the link: no session
const picture = async (id: string) => {
  const r = await outside().get(`/api/posts/${id}/preview.jpg`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
  return { status: r.status, headers: r.headers, body: r.body as Buffer };
};
const pixel = async (jpeg: Buffer, x: number, y: number) => [...(await sharp(jpeg).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];

describe('link previews', () => {
  it('describes a shared meme to other apps, with its whole picture in the middle', async () => {
    const f = await fan(app, prisma);
    const p = await post(f, { kind: 'MEME', body: `Third in August.\n\n${'Champions of August. '.repeat(20)}` });
    const meta = (await outside().get(`/api/posts/${p.id}/preview`).expect(200)).body;
    expect(meta).toMatchObject({ title: 'The derby, explained', language: 'en', width: 1200, height: 630, indexable: true });
    expect(meta.description.length).toBeLessThanOrEqual(200);
    expect(meta.description).toMatch(/^Third in August\. Champions.*…$/);
    expect(meta.image).toMatch(new RegExp(`^/api/posts/${p.id}/preview\\.jpg\\?v=`));
    expect(p.project).toMatchObject({ clubId: await clubId(prisma, 'arsenal'), rivalClubId: await clubId(prisma, 'chelsea') });
    const { status, headers, body } = await picture(p.id);
    expect([status, headers['content-type'], headers['cache-control']]).toEqual([200, 'image/jpeg', 'public, max-age=300']);
    expect(await sharp(body).metadata()).toMatchObject({ format: 'jpeg', width: 1200, height: 630 });
    expect(body.length).toBeLessThan(300_000); // WhatsApp ignores big ones
    const [r, g, b] = await pixel(body, 600, 60);
    expect([r! > 215, g! < 30, Math.abs(b! - 0x7e) < 20]).toEqual([true, true, true]);
  });

  it('puts a play button on a video, and the words on a card when there is no picture', async () => {
    const f = await fan(app, prisma);
    const video = (await picture((await post(f, { kind: 'VIDEO' })).id)).body;
    const lime = await pixel(video, 552, 480); // the button's disc, left of its triangle
    expect([Math.abs(lime[0]! - 0xc6), Math.abs(lime[1]! - 0xf4), Math.abs(lime[2]! - 0x32)].every((d) => d < 24)).toBe(true);
    const words = await post(f, { body: 'ጎረቤቶቻችን ዛሬ በጣም ዝም ብለዋል 🤫', language: 'am' });
    const meta = (await outside().get(`/api/posts/${words.id}/preview`)).body;
    expect(meta.title).toContain('በSceneAi ላይ');
    const card = (await picture(words.id)).body;
    const white = (await sharp(card).extract({ left: 300, top: 200, width: 700, height: 240 }).greyscale().raw().toBuffer()).filter((v) => v > 200).length;
    expect(white).toBeGreaterThan(3000); // letters were drawn
    expect(previewLines('a 🤫 b', 30, 6)).toEqual(['a b']);
    expect(previewLines('one two three four five six', 9, 2)[0]).toBe('one two');
    expect(previewLines('one two three four five six', 9, 2)[1]).toMatch(/…$/);
  });

  it('shows nothing once a post is removed, hidden or its author suspended, even if it was drawn before', async () => {
    const [f, g, h] = [await fan(app, prisma), await fan(app, prisma), await fan(app, prisma)];
    const [removed, hidden, suspended] = [await post(f, { kind: 'MEME' }), await post(g, { kind: 'MEME' }), await post(h, { kind: 'MEME' })];
    for (const p of [removed, hidden, suspended]) expect((await picture(p.id)).status).toBe(200);
    await f.a.delete(`/api/posts/${removed.id}`).expect(200);
    await prisma.post.update({ where: { id: hidden.id }, data: { status: 'HIDDEN' } });
    await prisma.user.update({ where: { id: h.id }, data: { suspendedAt: new Date() } });
    for (const p of [removed, hidden, suspended]) {
      expect((await picture(p.id)).status).toBe(404);
      await outside().get(`/api/posts/${p.id}/preview`).expect(404);
      await outside().post(`/api/posts/${p.id}/share`).expect(404); // and its shares aren't counted
    }
    // Deleting only the creation leaves the post's words, not its picture.
    const kept = await post(await fan(app, prisma), { kind: 'MEME' });
    await prisma.contentProject.update({ where: { id: (await prisma.post.findUniqueOrThrow({ where: { id: kept.id } })).projectId! }, data: { deletedAt: new Date() } });
    const [r, g2] = await pixel((await picture(kept.id)).body, 600, 60);
    expect(r! > 200 && g2! < 40).toBe(false);
  });

  it('keeps a followers-only author’s posts out of search engines', async () => {
    const f = await fan(app, prisma);
    const p = await post(f);
    await f.a.patch('/api/me/preferences', { profileVisibility: 'followers' }).expect(200);
    expect((await outside().get(`/api/posts/${p.id}/preview`)).body.indexable).toBe(false);
  });
});

it('carries where a new fan was heading in the confirmation link, and never another site', async () => {
  const sent: string[] = [];
  const spy = vi.spyOn(app.get(Mailer), 'send').mockImplementation(async (m) => void sent.push(JSON.stringify(m)));
  const join = async (next?: string) => {
    const n = Math.random().toString(36).slice(2, 10);
    await outside().post('/api/auth/register', { email: `next-${n}@example.test`, username: `next_${n}`, displayName: 'Next', password: PASSWORD, acceptTerms: true, next }).expect(202);
    return { mail: sent.at(-1)!, email: `next-${n}@example.test` };
  };
  const { mail, email } = await join('/studio/video/new?reply=abc123');
  expect(mail).toContain(`&next=${encodeURIComponent('/studio/video/new?reply=abc123')}`);
  expect((await join('//evil.com')).mail).not.toMatch(/next=|evil/);
  expect((await join()).mail).not.toContain('next=');
  await outside().post('/api/auth/verify-email/request', { email, next: '/studio?reply=abc123' }).expect(200);
  expect(sent.at(-1)).toContain(`&next=${encodeURIComponent('/studio?reply=abc123')}`);
  spy.mockRestore();
});
