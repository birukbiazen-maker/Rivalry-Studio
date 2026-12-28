import { describe, expect, it } from 'vitest';
import { chaptersOf, type ClubNames, knownClubs, pickChapters, scoreMoment, type SearchableMoment, searchYoutubeSchema, understandSearch, youtubeSearchUrl, youtubeWords } from './discovery';

const club = (name: string, nameAm: string, nickname: string | null = null, nicknameAm: string | null = null): ClubNames => ({ name, nameAm, nickname, nicknameAm });
const CLUBS = knownClubs([
  club('Arsenal', 'አርሰናል', 'The Gunners', 'መድፈኞቹ'),
  club('Chelsea', 'ቼልሲ', 'The Blues', 'ሰማያዊዎቹ'),
  club('Manchester United', 'ማንቸስተር ዩናይትድ', 'Red Devils', 'ቀያይ ሰይጣኖቹ'),
  club('Manchester City', 'ማንቸስተር ሲቲ', 'The Citizens', 'ሲቲዝኖቹ'),
  club('Tottenham Hotspur', 'ቶተንሃም ሆትስፐር', 'Spurs', 'ስፐርስ'),
  club('Saint George', 'ቅዱስ ጊዮርጊስ', 'The Horsemen', 'ፈረሰኞቹ'),
  club('Ethiopian Coffee', 'ኢትዮጵያ ቡና', 'Bunna', 'ቡናማዎቹ'),
  club('Ethiopian Electric Power', 'ኢትዮ ኤሌክትሪክ'),
]);
const read = (text: string) => {
  const u = understandSearch(text, CLUBS);
  return { ...u, clubs: u.clubs.map((c) => c.name) };
};

describe('what a search asks for', () => {
  it('teams, by any of their names, in both languages', () => {
    for (const text of ['Arsenal', 'the gunners', 'Gunners fail', 'አርሰናል', 'የአርሰናል ስህተት', 'መድፈኞቹ']) expect(read(text).clubs, text).toEqual(['Arsenal']);
    expect(read('Arsenal vs Chelsea').clubs).toEqual(['Arsenal', 'Chelsea']);
    expect(read('አርሰናል ከ ቼልሲ').clubs).toEqual(['Arsenal', 'Chelsea']);
    for (const text of ['man utd'.replace('utd', 'united'), 'Manchester United', 'ማን ዩናይትድ']) expect(read(text).clubs, text).toEqual(['Manchester United']);
    expect(read('Tottenham').clubs).toEqual(['Tottenham Hotspur']);
  });

  it('but not a colour, a saint or half a word', () => {
    for (const text of ['blues music', 'a saint', 'arsenals', 'chelseafan', 'Manchester', 'Ethiopian football']) expect(read(text).clubs, text).toEqual([]);
  });

  it('events, actions and feelings', () => {
    expect(read('missed penalty').categories.sort()).toEqual(['miss', 'penalty']);
    expect(read('goalkeeper mistake').categories.sort()).toEqual(['mistake', 'save']);
    expect(read('own goals').categories).toEqual(['mistake']);
    expect(read('open goal miss').categories).toEqual(['miss']);
    expect(read('coach reaction').categories).toEqual(['coach_reaction']);
    expect(read('reactions').categories).toEqual(['player_reaction', 'coach_reaction', 'fan_reaction']);
    expect(read('fans crying')).toMatchObject({ categories: ['fan_reaction'], emotions: ['despair'], words: [] });
    expect(read('አስቂኝ የዳኛ ቅጽበቶች')).toMatchObject({ categories: ['referee'], funny: true, words: [] });
    expect(read('ግብ ጠባቂ').categories).toEqual(['save']);
    expect(read('የተሳቱ ፍጹም ቅጣት ምቶች').categories.sort()).toEqual(['miss', 'penalty']);
  });

  it('and what is left is a name', () => {
    expect(read('Saka nutmeg against Chelsea')).toMatchObject({ clubs: ['Chelsea'], categories: ['skill'] });
    expect(read('Saka nutmeg').words).toEqual(['saka']);
    expect(read('ሳላዲን ሰይድ ጎል').words).toHaveLength(2);
    expect(read('').words).toEqual([]);
  });
});

describe('the creator’s own moments', () => {
  const moment = (over: Partial<SearchableMoment> = {}): SearchableMoment => ({ category: 'other', emotion: 'unknown', comedy: 50, text: '', ...over });
  const score = (q: string, m: SearchableMoment) => scoreMoment(understandSearch(q, CLUBS), m);

  it('are found by what they show, what is said of them and what their video is called', () => {
    const miss = moment({ category: 'miss', comedy: 80, text: 'He skies it from two yards. Sunday league final' });
    expect(score('miss', miss)).toBeGreaterThan(80);
    expect(score('sunday league', miss)).toBeGreaterThan(80);
    expect(score('goalkeeper mistake', miss)).toBeNull();
    // Nobody labelled it, but its words say so.
    expect(score('penalty', moment({ text: 'the penalty hits the bar' }))).toBeGreaterThan(50);
    expect(score('penalty', moment({ text: 'the penalty hits the bar' }))!).toBeLessThan(score('penalty', moment({ category: 'penalty' }))!);
  });

  it('answer in either language, whichever they were written in', () => {
    const m = moment({ category: 'save', text: 'የአርሰናል በረኛ ኳሷን ለቀቃት' });
    expect(score('Arsenal goalkeeper', m)).toBeGreaterThan(80);
    expect(score('አርሰናል', moment({ text: 'Arsenal at home' }))).toBeGreaterThan(80);
    // Letters that sound alike.
    expect(score('ሀይለ', moment({ text: 'ኃይለ መታ' }))).toBeGreaterThan(80);
  });

  it('half an answer is still one, less is not', () => {
    const m = moment({ category: 'penalty', text: 'Chelsea' });
    expect(score('Arsenal penalty', m)).not.toBeNull();
    expect(score('Arsenal penalty', m)!).toBeLessThan(score('Chelsea penalty', m)!);
    expect(score('Arsenal penalty Saka', m)).toBeNull();
  });

  it('with nothing asked, or something funny: the funniest first', () => {
    const [dull, funny] = [moment({ comedy: 10 }), moment({ comedy: 90 })];
    for (const q of ['', 'funny', 'funny moments', 'አስቂኝ']) expect(score(q, funny)!, q).toBeGreaterThan(score(q, dull)!);
  });
});

describe('what YouTube is asked', () => {
  it('as typed, and about football', () => {
    expect(youtubeWords('Saka nutmeg')).toBe('Saka nutmeg football');
    expect(youtubeWords('  goalkeeper   mistakes ')).toBe('goalkeeper mistakes');
    expect(youtubeWords('Arsenal vs Chelsea funny football moments', CLUBS)).toBe('Arsenal vs Chelsea funny football moments');
  });

  it('Amharic in the words most videos are titled with; a name that isn’t known stays', () => {
    expect(youtubeWords('የአርሰናል በረኛ ስህተት', CLUBS)).toBe('Arsenal goalkeeper mistake');
    expect(youtubeWords('የተሳተ ፍጹም ቅጣት ምት')).toBe('miss penalty');
    expect(youtubeWords('አርሰናል ከ ቼልሲ', CLUBS)).toBe('Arsenal Chelsea football');
    expect(youtubeWords('ሳላዲን ጎል')).toBe('ሳላዲን goal football');
    expect(youtubeWords('የዓለም ዋንጫ አስቂኝ ቅጽበቶች')).toBe('World Cup funny');
  });

  it('and the same search on its own page', () => {
    expect(youtubeSearchUrl('a & b #1')).toBe('https://www.youtube.com/results?search_query=a%20%26%20b%20%231');
  });

  it('a search says something, and nothing it isn’t asked for', () => {
    expect(searchYoutubeSchema.parse({ q: ' miss ' })).toEqual({ q: 'miss', length: 'any', reusable: false });
    expect(searchYoutubeSchema.parse({ q: 'miss', reusable: true, length: 'short' })).toMatchObject({ reusable: true, length: 'short' });
    for (const bad of [{ q: ' ' }, { q: 'x'.repeat(121) }, { q: 'miss', length: 'huge' }, { q: 'miss', key: 'x' }]) expect(searchYoutubeSchema.safeParse(bad).success).toBe(false);
  });
});

describe('the moments a description lists', () => {
  it('reads times before and after the words, with hours, dashes and brackets', () => {
    expect(chaptersOf('Best of the week!\n0:00 Intro\n0:42 - Goalkeeper lets it through\n(1:15) Fans can’t believe it\n1:02:03 – “Own goal” of the year\nSubscribe https://x.test', null)).toEqual([
      { atMs: 0, label: 'Intro' },
      { atMs: 42_000, label: 'Goalkeeper lets it through' },
      { atMs: 75_000, label: 'Fans can’t believe it' },
      { atMs: 3_723_000, label: '“Own goal” of the year' },
    ]);
    expect(chaptersOf('Penalty miss - 0:12\nCoach reacts: 0:40', 60_000)).toEqual([{ atMs: 12_000, label: 'Penalty miss' }, { atMs: 40_000, label: 'Coach reacts' }]);
    expect(chaptersOf('0:05 - 0:10 The slip\n0:20 – 0:30 የበረኛ ስህተት', 60_000).map((c) => c.label)).toEqual(['The slip', 'የበረኛ ስህተት']);
  });

  it('and nothing else: kick-off times, scores, times past the end, links', () => {
    expect(chaptersOf('Kick-off 20:45\nFull time 22:30', 600_000)).toEqual([]);
    expect(chaptersOf('0:30 One only', 600_000)).toEqual([]);
    expect(chaptersOf('3:00 later\n1:00 earlier', 600_000)).toEqual([]);
    expect(chaptersOf('0:10 https://a.test\n0:20 www.b.test', 600_000)).toEqual([]);
    expect(chaptersOf('', null)).toEqual([]);
    const started = Date.now();
    chaptersOf(`${'- '.repeat(3000)}\n`.repeat(20), null);
    chaptersOf(`${'a '.repeat(149)}\n`.repeat(40), null);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('what was asked for comes before other moments, and never an intro', () => {
    const list = chaptersOf('0:00 Intro\n0:10 A goal\n0:20 Penalty miss\n0:30 Red card\n0:40 Coach goes mad\n0:50 Own goal\n1:00 Thanks for watching', 90_000);
    expect(pickChapters(list, understandSearch('penalty miss'), 2).map((c) => c.label)).toEqual(['A goal', 'Penalty miss']);
    expect(pickChapters(list, understandSearch('የአሰልጣኝ ምላሽ'), 1).map((c) => c.label)).toEqual(['Coach goes mad']);
    expect(pickChapters(list, understandSearch('')).map((c) => c.label)).not.toContain('Intro');
    expect(pickChapters(chaptersOf('0:00 Intro\n0:10 Outro', null), understandSearch('goal'))).toEqual([]);
  });
});
