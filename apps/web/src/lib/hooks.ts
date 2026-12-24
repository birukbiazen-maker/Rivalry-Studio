'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ClubDto, MeDto } from '@sceneai/shared';
import { api, ApiError } from './api';

export function useMe(opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => api<MeDto>('/me'),
    enabled: opts.enabled ?? true,
    retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 2,
    staleTime: 15_000,
  });
}

/** The answer that says nobody is signed in here. */
export const isSignedOut = (error: unknown) => error instanceof ApiError && error.status === 401;

/** The signed-in fan, if there is one: a guest making a first video without an account is not. */
export const fanOf = (me: MeDto | undefined) => (me && !me.guest ? me : undefined);

export function useClubs() {
  return useQuery({ queryKey: ['clubs'], queryFn: () => api<ClubDto[]>('/football/clubs'), staleTime: 3600_000 });
}

export function useRefreshMe() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['me'] });
}
