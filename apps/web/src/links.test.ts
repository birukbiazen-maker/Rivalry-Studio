import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every link written in the code leads to a page that exists: a wrong one shows only when somebody clicks it. */
const SRC = __dirname;
const files = (readdirSync(SRC, { recursive: true }) as string[]).map((f) => f.split(path.sep).join('/'));

/** `app/(app)/studio/mashup/[id]/page.tsx` as `/studio/mashup/*`. */
const pages = files
  .filter((f) => /^app\/.*(?:^|\/)?(?:page\.tsx|route\.tsx?)$/.test(f))
  .map((f) => '/' + f.split('/').slice(1, -1).filter((part) => !/^\(.*\)$/.test(part)).map((part) => (part.startsWith('[') ? '*' : part)).join('/'));
const exists = (link: string[]) => pages.some((p) => {
  const page = p.split('/').filter(Boolean);
  return page.length === link.length && page.every((part, i) => part === '*' || link[i] === '*' || part === link[i]);
});

/** `/studio/mashup/${id}?step=videos` as [studio, mashup, *]; null for what isn't one of this app's pages. */
function parts(raw: string): string[] | null {
  // What is inserted can hold anything, a question mark too, so it goes first.
  let link = raw;
  for (let before = ''; before !== link; ) [before, link] = [link, link.replace(/\$\{[^{}]*\}/g, '*')];
  link = link.split(/[?#]/)[0]!;
  if (!link.startsWith('/') || link.startsWith('//') || /^\/(?:api|fonts)\//.test(link) || link.includes('$')) return null;
  return link.split('/').filter(Boolean).map((part) => (part.includes('*') ? '*' : part));
}

const LINK = /(?:href(?:=|: ?)\{?|router\.(?:push|replace)\(|redirect\()(?:'([^'\n]+)'|"([^"\n]+)"|`([^`\n]+)`)/g;
const links = files
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
  .flatMap((f) => [...readFileSync(path.join(SRC, f), 'utf8').matchAll(LINK)].map((m) => ({ from: f, link: m[1] ?? m[2] ?? m[3]! })))
  .flatMap((l) => {
    const to = parts(l.link);
    return to ? [{ ...l, to }] : [];
  });

describe('links', () => {
  it('finds the pages and the links', () => {
    expect(pages).toContain('/studio/mashup/new');
    expect(pages).toContain('/studio/mashup/*');
    expect(links.length).toBeGreaterThan(80);
  });

  it('all lead to a page', () => {
    expect(links.filter((l) => !exists(l.to)).map((l) => `${l.link} in ${l.from}`)).toEqual([]);
  });
});
