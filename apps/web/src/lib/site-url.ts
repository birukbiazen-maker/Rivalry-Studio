import { headers } from 'next/headers';

/** This site's public address: APP_URL, or the one the request came to. */
export async function siteUrl(): Promise<URL> {
  if (process.env.APP_URL) return new URL(process.env.APP_URL);
  const h = await headers();
  return new URL(`${h.get('x-forwarded-proto') ?? 'http'}://${h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000'}`);
}
