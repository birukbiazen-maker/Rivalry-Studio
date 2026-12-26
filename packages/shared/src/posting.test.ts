import { describe, expect, it } from 'vitest';
import { languageProblem, VIDEO_LANGUAGES } from './languages';
import { MASHUP_MODES } from './mashup';
import { FORMAT_KEYS } from './mashup-formats';
import { scoresIn } from './match';
import { creditText, fitProblems, hashtagsOf, MAX_HASHTAGS, MAX_HEADLINE, MAX_POST_TITLE, modeOf, PLATFORM_RULES, PLATFORMS, postLink, postTexts, savePostSchema, writePost } from './posting';
import { coverSvg } from './posting-cover';
import { POST_WORDS } from './posting-words';

const facts = { joke: null, storyline: null, title: null, clubs: [], seed: 0 };

describe('the words a video is posted with', () => {
  it('are written in the video’s language, fit every platform and claim no score', () => {
    for (const language of VIDEO_LANGUAGES)
      for (const joke of [null, ...MASHUP_MODES, ...FORMAT_KEYS])
        for (let seed = 0; seed < 8; seed++) {
          const pack = writePost({ ...facts, language, joke, seed });
          expect(pack.titles).toHaveLength(3);
          expect(pack.titles).toContain(pack.title);
          expect(pack.hashtags.length).toBeGreaterThan(2);
          const words = [...pack.titles, pack.description, ...pack.headlines].join('\n');
          expect(languageProblem(words, language), words).toBeNull();
          expect(scoresIn(words)).toEqual([]);
          for (const h of pack.headlines) expect(h.length).toBeLessThanOrEqual(MAX_HEADLINE);
          for (const p of PLATFORMS) {
            const { title, text } = postTexts(pack, p);
            expect(title?.length ?? 0).toBeLessThanOrEqual(MAX_POST_TITLE);
            expect(text.length).toBeLessThanOrEqual(PLATFORM_RULES[p].text);
          }
        }
  });

  it('say the same number of things in every language, each title short enough', () => {
    const shape = (w: (typeof POST_WORDS)['en']) => [w.any.length, w.lines.length, w.asks.length, w.tags.length, ...Object.values(w.titles).map((t) => t.length), ...Object.values(w.headlines).map((t) => t.length)];
    for (const l of VIDEO_LANGUAGES) {
      expect(shape(POST_WORDS[l]), l).toEqual(shape(POST_WORDS.en));
      for (const t of [...POST_WORDS[l].any, ...Object.values(POST_WORDS[l].titles).flat()]) expect(t.length, t).toBeLessThanOrEqual(60);
      expect(hashtagsOf(POST_WORDS[l].tags)).toEqual(POST_WORDS[l].tags);
    }
  });

  it('start from the joke and the title of the video itself, and are others for another seed', () => {
    const f = { ...facts, language: 'en' as const, joke: 'fails' as const, storyline: 'Two keepers, one idea', title: 'Hands of butter', clubs: ['Saint George SC'] };
    const pack = writePost(f);
    expect(pack.title).toBe('Two keepers, one idea');
    expect(pack.titles).toContain('Hands of butter');
    expect(pack.hashtags[0]).toBe('SaintGeorgeSC');
    expect(new Set(Array.from({ length: 6 }, (_, seed) => writePost({ ...f, seed }).title)).size).toBeGreaterThan(2);
  });

  it('know which direction a format tells its joke in', () => {
    expect(modeOf(null)).toBe('opposite');
    expect(modeOf('chaotic')).toBe('chaotic');
    for (const k of FORMAT_KEYS) expect(MASHUP_MODES).toContain(modeOf(k));
  });

  it('become a title with a description, or one caption', () => {
    const pack = { title: 'Again?!', description: 'He did it again.', hashtags: ['football', 'እግርኳስ'] };
    expect(postTexts(pack, 'youtube')).toEqual({ title: 'Again?!', text: 'He did it again.\n\n#football #እግርኳስ' });
    expect(postTexts(pack, 'tiktok')).toEqual({ title: null, text: 'Again?!\n\nHe did it again.\n\n#football #እግርኳስ' });
    expect(postTexts(pack, 'youtube', 'With clips from: A').text).toBe('He did it again.\n\nWith clips from: A\n\n#football #እግርኳስ');
    expect(postTexts({ ...pack, description: '', hashtags: [] }, 'instagram').text).toBe('Again?!');
  });

  it('take hashtags the way people type them', () => {
    expect(hashtagsOf(['#Derby Day', 'derbyday', '#', '2026', 'እግር ኳስ', 'كرة_القدم', 'a', 'x!y'])).toEqual(['DerbyDay', 'እግርኳስ', 'كرة_القدم', 'xy']);
    expect(hashtagsOf(['aa', 'bb', 'cc', 'dd', 'ee', 'ff'])).toHaveLength(MAX_HASHTAGS);
    expect(savePostSchema.parse({ title: ' <b>Hi</b> ', description: '', hashtags: ['#one'] })).toEqual({ title: 'bHi/b', description: '', hashtags: ['one'] });
    expect(savePostSchema.safeParse({ title: '  ', description: '', hashtags: [] }).success).toBe(false);
    expect(savePostSchema.safeParse({ title: 'x'.repeat(101), description: '', hashtags: [] }).success).toBe(false);
  });
});

describe('platforms', () => {
  const s = (width: number, height: number, sec: number) => ({ width, height, durationMs: sec * 1000 });
  it('say what keeps a video from filling their screen', () => {
    for (const p of PLATFORMS) {
      expect(fitProblems(s(720, 1280, 15), p)).toEqual([]);
      expect(fitProblems(s(720, 720, 15), p)).toEqual(['bars']);
      expect(fitProblems(s(720, 1280, 200), p)).toEqual(['too_long']);
    }
    expect(fitProblems(s(1280, 720, 15), 'youtube')).toEqual(['not_a_short']);
    expect(fitProblems(s(1280, 720, 15), 'tiktok')).toEqual(['bars']);
  });

  it('are recognised by the link of a post, which is kept without its trackers', () => {
    expect(postLink('https://youtube.com/shorts/dQw4w9WgXcQ?si=abc')).toEqual({ platform: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', youtubeId: 'dQw4w9WgXcQ' });
    expect(postLink('www.tiktok.com/@some.fan/video/7300000000000000000?is_from_webapp=1')).toEqual({ platform: 'tiktok', url: 'https://www.tiktok.com/@some.fan/video/7300000000000000000', youtubeId: null });
    expect(postLink('https://vm.tiktok.com/ZMabc123/')?.url).toBe('https://vm.tiktok.com/ZMabc123');
    expect(postLink('https://www.instagram.com/some.fan/reel/C1abcDEF_-g/?igsh=xyz')).toEqual({ platform: 'instagram', url: 'https://www.instagram.com/reel/C1abcDEF_-g/', youtubeId: null });
    for (const no of ['https://www.tiktok.com/@some.fan', 'https://instagram.com/some.fan', 'https://evil.example/tiktok.com/@a/video/7300000000000000000', 'javascript:alert(1)', 'https://tiktok.com.evil.example/t/ZMabc123', '', 'hello'])
      expect(postLink(no), no).toBeNull();
  });
});

describe('a thumbnail', () => {
  const sizes = [[1080, 1920], [1920, 1080], [1080, 1080]] as const;
  const linesOf = (svg: string) => [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*font-size="([\d.]+)"[^>]*>([^<]*)<\/text>/g)].map((m) => ({ y: Number(m[2]), size: Number(m[3]), text: m[4]! }));
  it('keeps every word of its headline inside the picture, big, in at most three lines', () => {
    for (const [w, h] of sizes)
      for (const look of ['shout', 'label'] as const)
        for (const place of ['top', 'bottom'] as const)
          for (const headline of [...VIDEO_LANGUAGES.flatMap((l) => Object.values(POST_WORDS[l].headlines).flat()), 'Expectation versus reality, once again!!', 'W'.repeat(MAX_HEADLINE)]) {
            const lines = linesOf(coverSvg({ w, h, headline, look, place }));
            expect(lines.length).toBeGreaterThan(0);
            expect(lines.length).toBeLessThanOrEqual(3);
            expect(lines.map((l) => l.text).join('').replace(/\s/g, '').toLowerCase()).toBe(headline.replace(/\s/g, '').toLowerCase());
            for (const l of lines) {
              expect(l.y - l.size).toBeGreaterThan(0);
              expect(l.y).toBeLessThan(h * 0.96);
            }
            if (headline.length < 24) expect(lines[0]!.size / Math.min(w, h)).toBeGreaterThan(0.08);
          }
  });
  it('is the picture alone without a headline, and never carries markup', () => {
    expect(coverSvg({ w: 100, h: 100, headline: '  ', look: 'shout', place: 'top' })).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"></svg>');
    expect(coverSvg({ w: 1080, h: 1080, headline: 'A & <b>', look: 'label', place: 'top' })).toContain('A &amp; &lt;B&gt;');
  });
});

describe('naming the videos others let us reuse', () => {
  const video = (n: number, title = 'Village cup final') => ({ title, channel: `Channel ${n}`, youtubeId: `abcdefghi${n % 10}0` });
  it('says whose they are, where, and that they were changed, in the video’s language', () => {
    expect(creditText('en', [])).toBeNull();
    expect(creditText('en', [video(1, 'A <b>final</b>')])).toBe('With clips from these videos (Creative Commons BY, edited):\n“A bfinal/b”, Channel 1: https://youtu.be/abcdefghi10');
    for (const l of VIDEO_LANGUAGES) expect(creditText(l, [video(1)])).toMatch(/Creative Commons BY.+\n.*Channel 1: https:\/\/youtu\.be\/abcdefghi10$/);
  });
  it('and fits in a caption with everything else', () => {
    const credit = creditText('en', Array.from({ length: 12 }, (_, i) => video(i, 'x'.repeat(100))))!;
    expect(credit).not.toContain('xxx');
    expect(credit).toContain('Channel 11');
    const full = { title: 't'.repeat(MAX_POST_TITLE), description: 'd'.repeat(1000), hashtags: Array.from({ length: MAX_HASHTAGS }, () => 'h'.repeat(30)) };
    expect(postTexts(full, 'tiktok', credit).text.length).toBeLessThanOrEqual(PLATFORM_RULES.tiktok.text);
  });
});
