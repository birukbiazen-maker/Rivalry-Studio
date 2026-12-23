import { expect, it } from 'vitest';
import { registerSchema, safeNextPath } from './index';

it('returns people only to paths inside the app', () => {
  for (const ok of ['/home', '/studio/video/new?reply=cmxxlpkfy005io17diizr5qml', '/studio?type=banter&reply=abc', '/u/selam_bunna', '/explore?q=a+b,c:d%20%E1%8A%A0'])
    expect(safeNextPath(ok)).toBe(ok);
  for (const bad of ['//evil.com', '/\\evil.com', '/\\/evil.com', 'https://evil.com', 'javascript:alert(1)', '/..//evil.com', '/a//evil.com', '/ evil', '/:\\evil.com', '/a\nb', '/<b>', 'home', '', null, undefined, 7, `/${'a'.repeat(300)}`])
    expect(safeNextPath(bad), String(bad)).toBeNull();
});

it('keeps a safe destination with a sign-up and quietly drops an unsafe one', () => {
  const base = { email: 'a@example.test', username: 'abebe_k', displayName: 'Abebe', password: 'Derby-day-2026', acceptTerms: true as const };
  expect(registerSchema.parse({ ...base, next: '/studio?reply=abc' }).next).toBe('/studio?reply=abc');
  expect(registerSchema.parse({ ...base, next: 'https://evil.com' }).next).toBeUndefined();
  expect(registerSchema.parse(base).next).toBeUndefined();
});
