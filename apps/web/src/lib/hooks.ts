'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { ClubDto, MeDto, SecondStepDto } from '@sceneai/shared';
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

export const SECOND_STEP = ['second-step'];
/** Only for someone on the team. */
export function useSecondStep(enabled = true) {
  return useQuery({ queryKey: SECOND_STEP, queryFn: () => api<SecondStepDto>('/auth/second-step'), enabled, staleTime: 60_000 });
}

/** Whether staff tools work in this browser: on the team, with a second step given lately (Admin asks for it). */
export function useStaffOpen(): boolean {
  const me = useMe();
  const onTeam = !!me.data && me.data.role !== 'USER';
  const step = useSecondStep(onTeam);
  return onTeam && !!step.data?.openUntil;
}

export function useClubs() {
  return useQuery({ queryKey: ['clubs'], queryFn: () => api<ClubDto[]>('/football/clubs'), staleTime: 3600_000 });
}

export function useRefreshMe() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['me'] });
}

/** What was typed, once the typing stops. */
export function useDebounced<T>(v: T, ms = 300) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}
