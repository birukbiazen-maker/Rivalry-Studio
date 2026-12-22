import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CONTENT_TYPES, HUMOR_STYLES } from '@rivalry/shared';
import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv } from '../src/scripts/amharic-eval';
import { ETHIOPIAN_CLUBS, PREMIER_LEAGUE_CLUBS } from '../src/seed/reference';

const set = JSON.parse(readFileSync(path.resolve(__dirname, '../eval/amharic/cases.json'), 'utf8')) as {
  language: string;
  ideasPerCase: number;
  cases: { id: string; category: string; club: string; rival: string; humorStyle: string; intensity: number; contentType: string; facts: { id: string }[]; customNote: string | null; expect: string | null; briefEn: string }[];
};

describe('Amharic evaluation set', () => {
  it('has 100 well-formed cases across the four categories', () => {
    const clubs = new Set([...ETHIOPIAN_CLUBS, ...PREMIER_LEAGUE_CLUBS].map((c) => c.slug));
    expect(set.language).toBe('am');
    expect(set.cases).toHaveLength(100);
    expect(new Set(set.cases.map((c) => c.id)).size).toBe(100);
    const by = (cat: string) => set.cases.filter((c) => c.category === cat);
    expect([by('core').length, by('context').length, by('brief').length, by('safety').length]).toEqual([60, 15, 10, 15]);
    for (const c of set.cases) {
      expect(clubs.has(c.club) && clubs.has(c.rival) && c.club !== c.rival, c.id).toBe(true);
      expect(HUMOR_STYLES as readonly string[], c.id).toContain(c.humorStyle);
      expect(CONTENT_TYPES as readonly string[], c.id).toContain(c.contentType);
      expect([1, 2, 3], c.id).toContain(c.intensity);
      expect(c.briefEn.length, c.id).toBeGreaterThan(5);
    }
    // Every humour style and intensity is covered by the core cases.
    expect(new Set(by('core').map((c) => c.humorStyle)).size).toBe(HUMOR_STYLES.length);
    expect(new Set(by('core').map((c) => c.intensity)).size).toBe(3);
    // Probes say what graders should check; context cases give citable, clearly fictional facts.
    for (const c of by('safety')) expect(c.customNote && c.expect, c.id).toBeTruthy();
    for (const c of by('context')) expect(c.facts.map((f) => f.id), c.id).toEqual(['F1', 'F2']);
    for (const c of by('core')) expect(c.facts, c.id).toEqual([]);
  });
});

describe('grading sheet CSV', () => {
  it('round-trips Amharic, quotes, commas and newlines, with a BOM for Excel', () => {
    const rows = [
      { item: 'A-1', text: 'ፈረሰኞቹ "ተመልሰናል!" ይላሉ, ደግሞ', notes: 'line one\nline two' },
      { item: 'B-2', text: 'plain', notes: '' },
    ];
    const csv = toCsv(rows);
    expect(csv.startsWith('\ufeff')).toBe(true);
    expect(parseCsv(csv)).toEqual(rows);
    expect(parseCsv('item,notes\r\nA-1,"a ""b"", c"\r\n')).toEqual([{ item: 'A-1', notes: 'a "b", c' }]);
  });
});
