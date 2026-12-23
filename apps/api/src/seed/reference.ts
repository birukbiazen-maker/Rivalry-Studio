import { CREDIT_ACTIONS, DEFAULT_CREDIT_COSTS, DEFAULT_CREDIT_PACKS, DEFAULT_PLANS } from '@sceneai/shared';
import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { BADGES } from '../modules/gamification/gamification.service';

/**
 * Reference data required in every environment. Idempotent upserts.
 *
 * Club metadata (names, colours, cities, grounds) is public identifying
 * information used for nominative reference only; crests are generated
 * artwork, never official logos. Provider IDs should be re-verified against
 * your football-data contract before launch.
 */

type ClubSeed = {
  slug: string;
  name: string;
  nameAm: string;
  shortName: string;
  nickname?: string;
  nicknameAm?: string;
  city: string;
  primary: string;
  secondary: string;
  pattern: 'split' | 'stripes' | 'chevron' | 'hoop' | 'sash';
  stadium?: string;
  founded?: number;
  ext?: Record<string, number>;
};

export const LEAGUES = [
  { slug: 'ethiopian-premier-league', name: 'Ethiopian Premier League', nameAm: 'የኢትዮጵያ ፕሪሚየር ሊግ', country: 'ET', season: '2026', sortOrder: 0, externalIds: { 'api-football': 363 } },
  { slug: 'premier-league', name: 'Premier League', nameAm: 'ፕሪሚየር ሊግ', country: 'GB', season: '2026', sortOrder: 1, externalIds: { 'api-football': 39, 'football-data': 'PL' } },
];

export const ETHIOPIAN_CLUBS: ClubSeed[] = [
  { slug: 'saint-george', name: 'Saint George', nameAm: 'ቅዱስ ጊዮርጊስ', shortName: 'SGE', nickname: 'The Horsemen', nicknameAm: 'ፈረሰኞቹ', city: 'Addis Ababa', primary: '#F2B705', secondary: '#B3121B', pattern: 'split', stadium: 'Addis Ababa Stadium', founded: 1935 },
  { slug: 'ethiopian-coffee', name: 'Ethiopian Coffee', nameAm: 'ኢትዮጵያ ቡና', shortName: 'BUN', nickname: 'Bunna', nicknameAm: 'ቡናማዎቹ', city: 'Addis Ababa', primary: '#6B3E26', secondary: '#F2C14E', pattern: 'hoop', stadium: 'Addis Ababa Stadium', founded: 1976 },
  { slug: 'fasil-kenema', name: 'Fasil Kenema', nameAm: 'ፋሲል ከነማ', shortName: 'FAS', nickname: 'The Emperors', nicknameAm: 'አፄዎቹ', city: 'Gondar', primary: '#1F4E9B', secondary: '#F5D300', pattern: 'chevron', stadium: 'Fasiledes Stadium' },
  { slug: 'mekelle-70-enderta', name: 'Mekelle 70 Enderta', nameAm: 'መቐለ 70 እንደርታ', shortName: 'MEK', city: 'Mekelle', primary: '#B5121B', secondary: '#F6F3EC', pattern: 'sash', stadium: 'Tigray Stadium' },
  { slug: 'bahir-dar-kenema', name: 'Bahir Dar Kenema', nameAm: 'ባሕር ዳር ከነማ', shortName: 'BDK', nickname: 'Tana Waves', nicknameAm: 'የጣና ሞገዶቹ', city: 'Bahir Dar', primary: '#0E7CC1', secondary: '#F6F3EC', pattern: 'stripes', stadium: 'Bahir Dar Stadium' },
  { slug: 'hawassa-city', name: 'Hawassa City', nameAm: 'ሀዋሳ ከተማ', shortName: 'HAW', nickname: 'The Lakesiders', nicknameAm: 'ሀይቆቹ', city: 'Hawassa', primary: '#00843D', secondary: '#F6F3EC', pattern: 'split', stadium: 'Hawassa International Stadium' },
  { slug: 'adama-city', name: 'Adama City', nameAm: 'አዳማ ከተማ', shortName: 'ADA', city: 'Adama', primary: '#E35205', secondary: '#F6F3EC', pattern: 'hoop', stadium: 'Adama Stadium' },
  { slug: 'dire-dawa-city', name: 'Dire Dawa City', nameAm: 'ድሬዳዋ ከተማ', shortName: 'DRD', city: 'Dire Dawa', primary: '#FFD100', secondary: '#003DA5', pattern: 'chevron', stadium: 'Dire Dawa Stadium' },
  { slug: 'sidama-coffee', name: 'Sidama Coffee', nameAm: 'ሲዳማ ቡና', shortName: 'SID', city: 'Hawassa', primary: '#7B1E1E', secondary: '#F2C14E', pattern: 'stripes', stadium: 'Hawassa International Stadium' },
  { slug: 'wolaitta-dicha', name: 'Wolaitta Dicha', nameAm: 'ወላይታ ድቻ', shortName: 'WDC', city: 'Wolaita Sodo', primary: '#E4002B', secondary: '#FFD100', pattern: 'sash', stadium: 'Wolaita Sodo Stadium' },
  { slug: 'ethiopian-electric-power', name: 'Ethiopian Electric Power', nameAm: 'ኢትዮ ኤሌክትሪክ', shortName: 'EEP', city: 'Addis Ababa', primary: '#FF6A13', secondary: '#1C1C1C', pattern: 'split', stadium: 'Addis Ababa Stadium' },
  { slug: 'hadiya-hossana', name: 'Hadiya Hossana', nameAm: 'ሀዲያ ሆሳዕና', shortName: 'HAD', city: 'Hossana', primary: '#00A3E0', secondary: '#F6F3EC', pattern: 'hoop', stadium: 'Abiy Hersamo Stadium' },
];

export const PREMIER_LEAGUE_CLUBS: ClubSeed[] = [
  { slug: 'arsenal', name: 'Arsenal', nameAm: 'አርሰናል', shortName: 'ARS', nickname: 'The Gunners', nicknameAm: 'መድፈኞቹ', city: 'London', primary: '#EF0107', secondary: '#F6F3EC', pattern: 'split', stadium: 'Emirates Stadium', founded: 1886, ext: { 'api-football': 42, 'football-data': 57 } },
  { slug: 'chelsea', name: 'Chelsea', nameAm: 'ቼልሲ', shortName: 'CHE', nickname: 'The Blues', nicknameAm: 'ሰማያዊዎቹ', city: 'London', primary: '#034694', secondary: '#F6F3EC', pattern: 'hoop', stadium: 'Stamford Bridge', founded: 1905, ext: { 'api-football': 49, 'football-data': 61 } },
  { slug: 'liverpool', name: 'Liverpool', nameAm: 'ሊቨርፑል', shortName: 'LIV', nickname: 'The Reds', nicknameAm: 'ቀዮቹ', city: 'Liverpool', primary: '#C8102E', secondary: '#00B2A9', pattern: 'chevron', stadium: 'Anfield', founded: 1892, ext: { 'api-football': 40, 'football-data': 64 } },
  { slug: 'manchester-united', name: 'Manchester United', nameAm: 'ማንቸስተር ዩናይትድ', shortName: 'MUN', nickname: 'Red Devils', nicknameAm: 'ቀያይ ሰይጣኖቹ', city: 'Manchester', primary: '#DA291C', secondary: '#FBE122', pattern: 'sash', stadium: 'Old Trafford', founded: 1878, ext: { 'api-football': 33, 'football-data': 66 } },
  { slug: 'manchester-city', name: 'Manchester City', nameAm: 'ማንቸስተር ሲቲ', shortName: 'MCI', nickname: 'The Citizens', nicknameAm: 'ሲቲዝኖቹ', city: 'Manchester', primary: '#6CABDD', secondary: '#1C2C5B', pattern: 'split', stadium: 'Etihad Stadium', founded: 1880, ext: { 'api-football': 50, 'football-data': 65 } },
  { slug: 'tottenham-hotspur', name: 'Tottenham Hotspur', nameAm: 'ቶተንሃም ሆትስፐር', shortName: 'TOT', nickname: 'Spurs', nicknameAm: 'ስፐርስ', city: 'London', primary: '#132257', secondary: '#F6F3EC', pattern: 'stripes', stadium: 'Tottenham Hotspur Stadium', founded: 1882, ext: { 'api-football': 47, 'football-data': 73 } },
  { slug: 'newcastle-united', name: 'Newcastle United', nameAm: 'ኒውካስል ዩናይትድ', shortName: 'NEW', nickname: 'The Magpies', nicknameAm: 'ማግፓዮቹ', city: 'Newcastle', primary: '#241F20', secondary: '#F6F3EC', pattern: 'stripes', stadium: "St James' Park", founded: 1892, ext: { 'api-football': 34, 'football-data': 67 } },
  { slug: 'aston-villa', name: 'Aston Villa', nameAm: 'አስቶን ቪላ', shortName: 'AVL', nickname: 'The Villans', city: 'Birmingham', primary: '#670E36', secondary: '#95BFE5', pattern: 'split', stadium: 'Villa Park', founded: 1874, ext: { 'api-football': 66, 'football-data': 58 } },
  { slug: 'everton', name: 'Everton', nameAm: 'ኤቨርተን', shortName: 'EVE', nickname: 'The Toffees', city: 'Liverpool', primary: '#003399', secondary: '#F6F3EC', pattern: 'hoop', stadium: 'Hill Dickinson Stadium', founded: 1878, ext: { 'api-football': 45, 'football-data': 62 } },
  { slug: 'west-ham-united', name: 'West Ham United', nameAm: 'ዌስትሃም ዩናይትድ', shortName: 'WHU', nickname: 'The Hammers', city: 'London', primary: '#7A263A', secondary: '#1BB1E7', pattern: 'chevron', stadium: 'London Stadium', founded: 1895, ext: { 'api-football': 48, 'football-data': 563 } },
];

export async function seedReference(prisma: PrismaClient) {
  const leagueIds: Record<string, string> = {};
  for (const l of LEAGUES) {
    const row = await prisma.league.upsert({
      where: { slug: l.slug },
      create: { ...l, externalIds: l.externalIds as Prisma.InputJsonValue },
      update: { name: l.name, nameAm: l.nameAm, season: l.season, sortOrder: l.sortOrder, externalIds: l.externalIds as Prisma.InputJsonValue },
    });
    leagueIds[l.slug] = row.id;
  }
  const clubs = [
    ...ETHIOPIAN_CLUBS.map((c) => ({ ...c, league: 'ethiopian-premier-league', country: 'ET' })),
    ...PREMIER_LEAGUE_CLUBS.map((c) => ({ ...c, league: 'premier-league', country: 'GB' })),
  ];
  for (const c of clubs) {
    const data = {
      name: c.name,
      nameAm: c.nameAm,
      shortName: c.shortName,
      nickname: c.nickname ?? null,
      nicknameAm: c.nicknameAm ?? null,
      city: c.city,
      country: c.country,
      leagueId: leagueIds[c.league]!,
      primaryColor: c.primary,
      secondaryColor: c.secondary,
      crestPattern: c.pattern,
      stadium: c.stadium ?? null,
      founded: c.founded ?? null,
      externalIds: (c.ext ?? {}) as Prisma.InputJsonValue,
    };
    await prisma.club.upsert({ where: { slug: c.slug }, create: { slug: c.slug, ...data }, update: data });
  }
  for (const [i, p] of DEFAULT_PLANS.entries()) {
    await prisma.plan.upsert({
      where: { code: p.code },
      create: { code: p.code, name: p.name, tagline: p.tagline, priceEtbCents: p.priceEtbCents, priceUsdCents: p.priceUsdCents, limits: p.limits as unknown as Prisma.InputJsonValue, highlights: p.highlights, sortOrder: i },
      // Never overwrite admin-edited prices/limits on re-seed.
      update: { tagline: p.tagline, highlights: p.highlights, sortOrder: i },
    });
  }
  for (const action of CREDIT_ACTIONS) {
    await prisma.creditCost.upsert({ where: { action }, create: { action, credits: DEFAULT_CREDIT_COSTS[action] }, update: {} });
  }
  for (const pack of DEFAULT_CREDIT_PACKS) {
    await prisma.creditPack.upsert({ where: { code: pack.code }, create: pack, update: { name: pack.name } });
  }
  for (const b of BADGES) {
    await prisma.badge.upsert({ where: { code: b.code }, create: b, update: { name: b.name, description: b.description, tier: b.tier, icon: b.icon } });
  }
  return { leagues: LEAGUES.length, clubs: clubs.length, plans: DEFAULT_PLANS.length, badges: BADGES.length };
}
