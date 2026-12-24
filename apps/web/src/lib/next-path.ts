import { safeNextPath } from '@sceneai/shared';

/** `path` with where to go afterwards, when that is a safe path inside the app. */
export function withNext(path: string, next: string | null | undefined): string {
  const safe = safeNextPath(next);
  return safe ? `${path}?next=${encodeURIComponent(safe)}` : path;
}

/** Whether someone is on their way back to a video of their own (made before signing up). */
export const ownVideo = (next: string | null | undefined) => /^\/studio\/video\/(?!new\b)/.test(safeNextPath(next) ?? '');
