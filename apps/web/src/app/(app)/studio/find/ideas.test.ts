import { understandSearch, youtubeWords } from '@sceneai/shared';
import { describe, expect, it } from 'vitest';
import { find } from '@/i18n/messages/find';
import { IDEAS } from './ideas';

describe('ideas for a search', () => {
  it.each(IDEAS)('%s finds the same moments in both languages', (key) => {
    const [en, am] = find.ideas[key];
    const [a, b] = [understandSearch(en), understandSearch(am)];
    expect(a.categories.length || a.funny, en).toBeTruthy();
    expect({ categories: [...b.categories].sort(), funny: b.funny }, am).toEqual({ categories: [...a.categories].sort(), funny: a.funny });
    expect([...a.words, ...b.words]).toEqual([]);
  });

  it.each(IDEAS)('%s is asked of YouTube in English', (key) => {
    const words = youtubeWords(find.ideas[key][1]);
    expect(words).not.toMatch(/\p{Script=Ethiopic}/u);
    expect(words.split(' ').length).toBeGreaterThan(1);
  });

  it('a match is searched for by its two clubs', () => {
    const clubs = [{ name: 'Arsenal', ways: ['arsenal', 'አርሰናል'] }, { name: 'Chelsea', ways: ['chelsea', 'ቼልሲ'] }];
    expect(youtubeWords(find.match[1]('አርሰናል', 'ቼልሲ'), clubs)).toBe('Arsenal Chelsea football');
    expect(understandSearch(find.match[1]('አርሰናል', 'ቼልሲ'), clubs)).toMatchObject({ words: [], clubs: [{ name: 'Arsenal' }, { name: 'Chelsea' }] });
    expect(understandSearch(find.match[0]('Arsenal', 'Chelsea'), clubs)).toMatchObject({ words: [], clubs: [{ name: 'Arsenal' }, { name: 'Chelsea' }] });
  });
});
