/**
 * Where to go after signing in, up or finishing onboarding: a path inside this app, or
 * null. Anything a browser could read as another site is refused ("//evil.com",
 * "/\evil.com", "/..//evil.com"), so the value is safe in a redirect and in our emails.
 */
export function safeNextPath(next: unknown): string | null {
  if (typeof next !== 'string' || next.length > 300) return null;
  if (!/^\/[\w\-./~%?=&+,:@]*$/.test(next) || next.includes('//') || next.includes('..')) return null;
  return next;
}
