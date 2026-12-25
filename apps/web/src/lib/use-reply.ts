'use client';

import type { MeDto, PostDto, PostRefDto } from '@sceneai/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

/** Where "Make your own reply" goes: a video answers a video, anything else gets the Studio's ideas. */
export const replyPath = (post: Pick<PostDto, 'id' | 'project'>) => (post.project?.kind === 'VIDEO' ? `/studio/video/new?reply=${post.id}` : `/studio?reply=${post.id}`);

/**
 * The post being answered (`?reply=<post>`), and which side the fan takes: their own club's
 * if it is one of the two, else the side the post was making fun of.
 */
export function useReply(id: string | null, me: MeDto | null | undefined) {
  const post = useQuery({ queryKey: ['post', id], queryFn: () => api<PostDto>(`/posts/${id}`), enabled: !!id, retry: false }).data;
  if (!post || me === undefined) return null; // null: a visitor, who takes the side made fun of
  const theirs = post.project?.clubId ?? post.author.favoriteClub?.id ?? null;
  const target = post.project?.rivalClubId ?? null;
  const mine = me?.favoriteClub?.id ?? null;
  const side = mine && (mine === theirs || mine === target) ? mine : (target ?? mine);
  const against = side === theirs ? (target ?? me?.rivalClubs[0]?.id ?? null) : theirs;
  const title = (post.project?.title ?? post.body.replace(/\s+/g, ' ').trim()).slice(0, 80);
  const ref: PostRefDto = { id: post.id, title, kind: post.project?.kind ?? 'TEXT', author: post.author };
  // Their own post gives them its rivalry, but nobody answers themselves.
  return { post: ref, answers: post.isMine ? null : ref, title, clubId: side, rivalClubId: against };
}
