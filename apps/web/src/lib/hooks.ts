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

export function useClubs() {
  return useQuery({ queryKey: ['clubs'], queryFn: () => api<ClubDto[]>('/football/clubs'), staleTime: 3600_000 });
}

export function useRefreshMe() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['me'] });
}
