import type { TelegramConfigDto } from '@sceneai/shared';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';

/** Whether signing in with Telegram is set up, asked before the page is sent so its button doesn't pop in late. */
export async function telegramReady(): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/api/auth/telegram/config`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(2000) });
    return res.ok && ((await res.json()) as TelegramConfigDto).enabled;
  } catch {
    // The email form still works.
    return false;
  }
}
