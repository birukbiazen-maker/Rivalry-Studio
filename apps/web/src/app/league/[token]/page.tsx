import type { FanInvitePreviewDto } from '@sceneai/shared';
import type { Metadata } from 'next';
import { LeagueInvite } from '@/components/league-invite';
import { pick } from '@/i18n/core';
import { dict } from '@/i18n/dict';
import { requestLocale } from '@/i18n/server';
import { siteUrl } from '@/lib/site-url';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';

/** What the link shows in other apps; null when the invitation isn't open or the API can't say. */
async function preview(token: string): Promise<FanInvitePreviewDto | null> {
  if (!/^[\w-]{24}$/.test(token)) return null;
  try {
    const res = await fetch(`${API_URL}/api/prediction-invites/${token}/preview`, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    return res.ok ? ((await res.json()) as FanInvitePreviewDto) : null;
  } catch {
    return null;
  }
}

/** An invitation is for friends, never for search engines. */
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const p = await preview(token);
  if (!p) {
    const { locale } = await requestLocale();
    return { title: pick(dict, locale).predictions.title, robots: { index: false } };
  }
  const images = [{ url: p.image, width: p.width, height: p.height, type: 'image/jpeg', alt: p.title }];
  return {
    metadataBase: await siteUrl(),
    title: p.title,
    description: p.description,
    openGraph: { type: 'website', siteName: 'SceneAi', url: `/league/${token}`, title: p.title, description: p.description, locale: p.language === 'am' ? 'am_ET' : 'en_US', images },
    twitter: { card: 'summary_large_image', title: p.title, description: p.description, images },
    robots: { index: false },
  };
}

export default async function LeagueInvitePage({ params }: { params: Promise<{ token: string }> }) {
  return <LeagueInvite token={(await params).token} />;
}
