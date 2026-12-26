import type { PostPreviewDto, VideoLanguage } from '@sceneai/shared';
import type { Metadata } from 'next';
import { PostView } from '@/components/post-view';
import { pick } from '@/i18n/core';
import { dict } from '@/i18n/dict';
import { requestLocale } from '@/i18n/server';
import { siteUrl } from '@/lib/site-url';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';

/** The post's preview; null when the post is gone or hidden, undefined when the API can't say. */
async function preview(id: string): Promise<PostPreviewDto | null | undefined> {
  if (!/^[a-z0-9]{8,40}$/i.test(id)) return null;
  try {
    const res = await fetch(`${API_URL}/api/posts/${id}/preview`, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    if (res.ok) return (await res.json()) as PostPreviewDto;
    return res.status === 404 ? null : undefined;
  } catch {
    return undefined;
  }
}

/** How link previews name a language: Open Graph wants a country with it. */
const OG_LOCALE: Record<VideoLanguage, string> = { en: 'en_US', am: 'am_ET', om: 'om_ET', ar: 'ar_EG', fr: 'fr_FR', es: 'es_ES' };

/** What Telegram, WhatsApp, Facebook and X show for a shared post, in the post's own language. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const p = await preview(id);
  if (p === undefined) return {};
  if (p === null) {
    const { locale } = await requestLocale();
    return { title: pick(dict, locale).postPage.unavailable, robots: { index: false } };
  }
  const images = [{ url: p.image, width: p.width, height: p.height, type: 'image/jpeg', alt: p.title }];
  return {
    metadataBase: await siteUrl(),
    title: p.title,
    description: p.description,
    alternates: { canonical: `/p/${id}` },
    openGraph: { type: 'article', siteName: 'SceneAi', url: `/p/${id}`, title: p.title, description: p.description, locale: OG_LOCALE[p.language], images },
    twitter: { card: 'summary_large_image', title: p.title, description: p.description, images },
    ...(p.indexable ? {} : { robots: { index: false } }),
  };
}

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  return <PostView id={(await params).id} />;
}
