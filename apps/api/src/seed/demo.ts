import { DEFAULT_MEME_SPEC, type MemeSpec } from '@sceneai/shared';
import type { INestApplicationContext } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../common/prisma.service';
import { isProd } from '../config/env';
import { hashPassword } from '../modules/auth/password';
import { defaultNotificationSettings } from '../modules/auth/auth.service';
import { ChallengesService } from '../modules/challenges/challenges.service';
import { CommunitiesService } from '../modules/community/communities.service';
import { PostsService } from '../modules/community/posts.service';
import { FootballService } from '../modules/football/football.service';
import { StudioService } from '../modules/studio/studio.service';
import { UsersService } from '../modules/users/users.service';
import { CreditsService } from '../modules/billing/credits.service';

/**
 * Development demo content: believable fans, communities, posts and battles
 * built through the real services (so moderation, points and badges apply).
 * Refuses to run in production.
 */

export const DEMO_PASSWORD = 'SceneAi-demo-2026';

interface FanSeed {
  username: string;
  displayName: string;
  email: string;
  club: string;
  rivals: string[];
  language: 'en' | 'am';
  country: string;
  bio: string;
  role?: 'ADMIN' | 'MODERATOR';
}

export const FANS: FanSeed[] = [
  { username: 'sceneai_team', displayName: 'SceneAi Team', email: 'admin@sceneai.local', club: 'saint-george', rivals: ['ethiopian-coffee'], language: 'en', country: 'ET', bio: 'Keeping the banter fun and the battles fair.', role: 'ADMIN' },
  { username: 'meron_mod', displayName: 'Meron Alemu', email: 'meron@sceneai.local', club: 'hawassa-city', rivals: ['sidama-coffee'], language: 'am', country: 'ET', bio: 'Community moderator · Hawassa sunsets & clean banter.', role: 'MODERATOR' },
  { username: 'dawit_gunner', displayName: 'Dawit Bekele', email: 'dawit@sceneai.local', club: 'arsenal', rivals: ['tottenham-hotspur', 'chelsea'], language: 'en', country: 'ET', bio: 'Bole café TV front row. Arsenal till the last minute of stoppage time.' },
  { username: 'hanna_kop', displayName: 'Hanna Girma', email: 'hanna@sceneai.local', club: 'liverpool', rivals: ['manchester-united', 'everton'], language: 'en', country: 'GB', bio: 'Addis → London. Sings louder than the TV.' },
  { username: 'kidus_yonas', displayName: 'Yonas Alemayehu', email: 'yonas@sceneai.local', club: 'saint-george', rivals: ['ethiopian-coffee', 'fasil-kenema'], language: 'am', country: 'ET', bio: 'ፈረሰኞቹ ለዘላለም። Addis Ababa Stadium, east stand.' },
  { username: 'selam_bunna', displayName: 'Selam Tadesse', email: 'selam@sceneai.local', club: 'ethiopian-coffee', rivals: ['saint-george'], language: 'am', country: 'ET', bio: 'ቡና ብቻ። Derby days are national holidays in my house.' },
  { username: 'miki_utd', displayName: 'Mikiyas Haile', email: 'mikiyas@sceneai.local', club: 'manchester-united', rivals: ['manchester-city', 'liverpool'], language: 'en', country: 'ET', bio: 'Rebuilding since 2013. Still believing.' },
  { username: 'betty_blues', displayName: 'Bethlehem Assefa', email: 'betty@sceneai.local', club: 'chelsea', rivals: ['arsenal', 'tottenham-hotspur'], language: 'en', country: 'US', bio: 'DC diaspora. Blue is the colour, banter is the language.' },
  { username: 'rahel_atse', displayName: 'Rahel Mengistu', email: 'rahel@sceneai.local', club: 'fasil-kenema', rivals: ['bahir-dar-kenema', 'saint-george'], language: 'am', country: 'ET', bio: 'ከጎንደር ጋር። አፄዎቹ!' },
  { username: 'kal_citizen', displayName: 'Kaleab Worku', email: 'kaleab@sceneai.local', club: 'manchester-city', rivals: ['manchester-united'], language: 'en', country: 'SE', bio: 'Stockholm winters, sky-blue heart.' },
  { username: 'nahom_spurs', displayName: 'Nahom Desta', email: 'nahom@sceneai.local', club: 'tottenham-hotspur', rivals: ['arsenal'], language: 'en', country: 'ET', bio: 'Yes, still Spurs. Character building.' },
  { username: 'tana_wave', displayName: 'Eyerusalem Kebede', email: 'eyerus@sceneai.local', club: 'bahir-dar-kenema', rivals: ['fasil-kenema'], language: 'am', country: 'ET', bio: 'የጣና ልጅ። Lakeside derbies only.' },
];

const meme = (over: Partial<MemeSpec>): MemeSpec => ({ ...DEFAULT_MEME_SPEC, ...over });

/**
 * Demo accounts seeded before the product was called SceneAi keep their content but get
 * the current sign-in addresses, team name and password, so the documented login works.
 */
export async function renameOldDemoAccounts(prisma: PrismaService) {
  const old = await prisma.user.findMany({ where: { email: { endsWith: '@rivalry.local' } }, select: { id: true, email: true, username: true } });
  if (!old.length) return 0;
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  for (const u of old) {
    const team = u.username === 'rivalry_team' ? { username: 'sceneai_team', displayName: 'SceneAi Team' } : {};
    await prisma.user.update({ where: { id: u.id }, data: { email: u.email!.replace('@rivalry.local', '@sceneai.local'), passwordHash, ...team } });
  }
  return old.length;
}

export async function seedDemo(app: INestApplicationContext) {
  if (isProd) throw new Error('Refusing to seed demo content in production');
  const prisma = app.get(PrismaService);
  if (await prisma.user.findUnique({ where: { username: 'dawit_gunner' } })) {
    await renameOldDemoAccounts(prisma);
    await seedDemoLeague(prisma);
    return { skipped: true };
  }

  const users = app.get(UsersService);
  const studio = app.get(StudioService);
  const posts = app.get(PostsService);
  const communities = app.get(CommunitiesService);
  const challenges = app.get(ChallengesService);
  const football = app.get(FootballService);
  const credits = app.get(CreditsService);

  await football.sync(14); // so the demo league has a whole week behind it, whatever day it is
  const clubs = Object.fromEntries((await prisma.club.findMany()).map((c) => [c.slug, c]));
  const free = await prisma.plan.findUniqueOrThrow({ where: { code: 'free' } });
  const creator = await prisma.plan.findUniqueOrThrow({ where: { code: 'creator' } });
  const communityPlan = await prisma.plan.findUniqueOrThrow({ where: { code: 'community' } });
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  const ids: Record<string, string> = {};
  for (const [i, f] of FANS.entries()) {
    const u = await prisma.user.create({
      data: {
        email: f.email,
        username: f.username,
        displayName: f.displayName,
        passwordHash,
        role: f.role ?? 'USER',
        bio: f.bio,
        emailVerifiedAt: new Date(),
        createdAt: new Date(Date.now() - (40 - i) * 86400000),
        lastSeenAt: new Date(),
        preference: { create: { notifications: defaultNotificationSettings() } },
        creditAccount: { create: { balance: 0 } },
        subscription: {
          create: {
            planId: f.username === 'selam_bunna' ? communityPlan.id : i % 4 === 2 ? creator.id : free.id,
            status: 'ACTIVE',
            currentPeriodEnd: f.username === 'selam_bunna' || i % 4 === 2 ? new Date(Date.now() + 20 * 86400000) : null,
          },
        },
      },
    });
    ids[f.username] = u.id;
    await users.onboard(u.id, {
      favoriteClubId: clubs[f.club]!.id,
      rivalClubIds: f.rivals.map((r) => clubs[r]!.id),
      language: f.language,
      country: f.country,
      humorStyles: ['savage_friendly', 'clever'],
      contentPreferences: ['memes', 'banter', 'videos'],
    });
    await credits.ensureMonthlyGrant(u.id);
  }
  await credits.apply({ userId: ids.sceneai_team!, amount: 500, kind: 'ADMIN_ADJUSTMENT', description: 'Demo top-up', idempotencyKey: 'demo:admin-topup' });

  // Communities
  const comm = async (owner: string, name: string, slug: string, description: string, club: string | null, members: string[]) => {
    const c = await communities.create(ids[owner]!, { name, slug, description, clubId: club ? clubs[club]!.id : null, visibility: 'public' });
    for (const m of members) await communities.join(ids[m]!, slug);
    return c;
  };
  const gooners = await comm('dawit_gunner', 'Gooners Addis', 'gooners-addis', 'Arsenal fans across Addis — watch parties in Bole, banter everywhere.', 'arsenal', ['nahom_spurs']);
  const horsemen = await comm('kidus_yonas', 'የፈረሰኞቹ ደጋፊዎች · Horsemen Faithful', 'horsemen-faithful', 'Saint George supporters. Derby days, east stand, ፈረሰኞቹ ለዘላለም።', 'saint-george', ['sceneai_team']);
  const bunna = await comm('selam_bunna', 'Bunna Brotherhood', 'bunna-brotherhood', 'Ethiopian Coffee fans. ቡና ብቻ — coffee, songs and the occasional heartbreak.', 'ethiopian-coffee', ['meron_mod']);
  await comm('miki_utd', 'Red Devils Ethiopia', 'red-devils-ethiopia', 'Manchester United fans in Ethiopia and the diaspora. Patience is our tactic.', 'manchester-united', ['kal_citizen']);
  await comm('hanna_kop', 'Addis Kop', 'addis-kop', 'Liverpool supporters from Addis to Anfield.', 'liverpool', ['betty_blues']);
  const diaspora = await comm('betty_blues', 'Diaspora Derby Club', 'diaspora-derby-club', 'For fans watching at 5am in DC, London and Stockholm. Every club welcome.', null, ['hanna_kop', 'kal_citizen', 'dawit_gunner', 'miki_utd']);

  // Creations + posts
  const publish = async (username: string, opts: { title: string; body: string; language: 'en' | 'am'; club: string; rival: string; meme?: Partial<MemeSpec>; community?: string; hoursAgo: number }) => {
    const club = clubs[opts.club]!;
    const rival = clubs[opts.rival]!;
    const project = await studio.saveProject(ids[username]!, {
      title: opts.title,
      contentType: opts.meme ? 'meme' : 'banter',
      language: opts.language,
      body: opts.body,
      clubId: club.id,
      rivalClubId: rival.id,
      fixtureId: null,
      humorStyle: 'savage_friendly',
      meme: opts.meme
        ? meme({ primaryColor: club.primaryColor, secondaryColor: rival.primaryColor, homeLabel: club.shortName, awayLabel: rival.shortName, font: opts.language === 'am' ? 'noto_ethiopic' : 'anton', ...opts.meme })
        : null,
      sourceGenerationId: null,
    });
    const post = await posts.create(ids[username]!, { body: opts.body, projectId: project.id, communityId: opts.community ?? null, fixtureId: null, language: opts.language });
    const at = new Date(Date.now() - opts.hoursAgo * 3600000);
    await prisma.post.update({ where: { id: post.id }, data: { createdAt: at } });
    await prisma.contentProject.update({ where: { id: project.id }, data: { createdAt: at, updatedAt: at } });
    return post.id;
  };

  const p1 = await publish('dawit_gunner', { title: 'North London weather report', body: 'Forecast for the derby: 90 minutes of Spurs fans saying “this is our year”. Again.', language: 'en', club: 'arsenal', rival: 'tottenham-hotspur', meme: { template: 'split_derby', topText: 'Spurs fans in August', bottomText: '"This is our year"', format: 'square' }, community: gooners.id, hoursAgo: 5 });
  const p2 = await publish('kidus_yonas', { title: 'የቡና ካቢኔ', body: 'የኢትዮጵያ ቡና የዋንጫ ካቢኔ ውስጥ ሸረሪቷ ኪራይ መሰብሰብ ጀምራለች።', language: 'am', club: 'saint-george', rival: 'ethiopian-coffee', meme: { template: 'reaction', topText: 'የቡና የዋንጫ ካቢኔ', bottomText: 'ሸረሪቷ ብቻ ናት የምትኖርበት', format: 'square' }, community: horsemen.id, hoursAgo: 9 });
  const p3 = await publish('selam_bunna', { title: 'ሦስተኛው ዙር', body: 'ጊዮርጊስ በመጀመሪያው አጋማሽ፦ ጥሩ። በሁለተኛው፦ እንደ ሦስተኛ ዙር ቡና ቀዘቀዘ።', language: 'am', club: 'ethiopian-coffee', rival: 'saint-george', meme: { template: 'versus', topText: 'ጊዮርጊስ በ45ኛው ደቂቃ', bottomText: 'ጊዮርጊስ በ90ኛው ደቂቃ', format: 'portrait' }, community: bunna.id, hoursAgo: 14 });
  const p4 = await publish('hanna_kop', { title: 'Patience is a tactic', body: 'United fans explaining the new project for the 11th season in a row deserve a documentary.', language: 'en', club: 'liverpool', rival: 'manchester-united', meme: { template: 'headline', topText: 'United unveil 14th "long-term project" since 2013', bottomText: 'Fans told results expected "very soon, probably"', format: 'square' }, community: diaspora.id, hoursAgo: 20 });
  const p5 = await publish('miki_utd', { title: 'Noisy neighbours', body: 'City fans after one trophy-less month: "Is the club in crisis?" Welcome to our world, enjoy the buffet.', language: 'en', club: 'manchester-united', rival: 'manchester-city', meme: { template: 'quote_card', topText: 'A trophy-less month is not a crisis. It is a lifestyle.', bottomText: 'Every United fan, calmly', format: 'square' }, hoursAgo: 26 });
  const p6 = await publish('betty_blues', { title: '5am in DC', body: 'Setting a 5am alarm to watch Arsenal bottle it so I can tag Dawit. Dedication.', language: 'en', club: 'chelsea', rival: 'arsenal', meme: { template: 'scoreboard', topText: 'Me at 5am in DC', bottomText: 'Watching purely for the banter', format: 'square' }, community: diaspora.id, hoursAgo: 31 });
  const p7 = await publish('rahel_atse', { title: 'የጣና ሞገድ', body: 'ባሕር ዳር ከነማ ሞገድ ይላሉ፤ በደርቢው ቀን ግን ጸጥ ያለ ሐይቅ ነበሩ። አፄዎቹ!', language: 'am', club: 'fasil-kenema', rival: 'bahir-dar-kenema', meme: { template: 'split_derby', topText: 'ከጨዋታው በፊት፦ "ሞገድ ነን"', bottomText: 'ከጨዋታው በኋላ፦ ጸጥ ያለ ሐይቅ', format: 'square' }, hoursAgo: 38 });
  const p8 = await publish('kal_citizen', { title: 'Stockholm derby watch', body: 'Watched the Manchester derby at -12°C. United defence was colder.', language: 'en', club: 'manchester-city', rival: 'manchester-united', hoursAgo: 44 });
  const p9 = await publish('nahom_spurs', { title: 'Character building', body: 'Being a Spurs fan in a house full of Arsenal fans is basically a leadership course. Certificate pending.', language: 'en', club: 'tottenham-hotspur', rival: 'arsenal', hoursAgo: 52 });
  const p10 = await publish('tana_wave', { title: 'አፄዎቹ', body: 'አፄዎቹ ዘውዳቸውን ፈልገው ጨረሱ? ጎንደር ላይ ጠፍቶባቸው ይሆናል።', language: 'am', club: 'bahir-dar-kenema', rival: 'fasil-kenema', hoursAgo: 60 });

  // Social graph
  const follows: [string, string][] = [
    ['dawit_gunner', 'hanna_kop'], ['dawit_gunner', 'betty_blues'], ['hanna_kop', 'dawit_gunner'], ['betty_blues', 'dawit_gunner'], ['nahom_spurs', 'dawit_gunner'],
    ['kidus_yonas', 'selam_bunna'], ['selam_bunna', 'kidus_yonas'], ['rahel_atse', 'tana_wave'], ['tana_wave', 'rahel_atse'], ['miki_utd', 'kal_citizen'], ['kal_citizen', 'miki_utd'], ['meron_mod', 'kidus_yonas'],
  ];
  for (const [a, b] of follows) await users.follow(ids[a]!, b);
  const reacts: [string, string, 'laugh' | 'fire' | 'goal' | 'cold' | 'respect'][] = [
    [p1, 'hanna_kop', 'laugh'], [p1, 'betty_blues', 'cold'], [p1, 'miki_utd', 'laugh'], [p1, 'kal_citizen', 'fire'], [p1, 'nahom_spurs', 'respect'],
    [p2, 'selam_bunna', 'cold'], [p2, 'rahel_atse', 'laugh'], [p2, 'meron_mod', 'laugh'], [p2, 'tana_wave', 'fire'],
    [p3, 'kidus_yonas', 'respect'], [p3, 'meron_mod', 'laugh'], [p3, 'rahel_atse', 'laugh'],
    [p4, 'dawit_gunner', 'laugh'], [p4, 'kal_citizen', 'laugh'], [p4, 'betty_blues', 'fire'], [p4, 'miki_utd', 'cold'],
    [p5, 'hanna_kop', 'respect'], [p6, 'dawit_gunner', 'cold'], [p6, 'nahom_spurs', 'laugh'], [p7, 'kidus_yonas', 'fire'], [p7, 'tana_wave', 'cold'],
    [p8, 'miki_utd', 'cold'], [p9, 'dawit_gunner', 'laugh'], [p9, 'betty_blues', 'respect'], [p10, 'rahel_atse', 'goal'],
  ];
  for (const [post, u, kind] of reacts) await posts.react(ids[u]!, post, kind);
  const comments: [string, string, string][] = [
    [p1, 'nahom_spurs', 'Bold words for someone who watched the last derby through his fingers.'],
    [p1, 'betty_blues', 'Saving this for when you lose the league in April.'],
    [p2, 'selam_bunna', 'ሸረሪቷ እንኳ ቡናን ትደግፋለች። ጣዕም አላት።'],
    [p4, 'miki_utd', 'This one hurt. Reporting it to my therapist, not the mods.'],
    [p6, 'dawit_gunner', 'Imagine waking at 5am to watch someone else’s team. Couldn’t be me.'],
    [p7, 'tana_wave', 'ሐይቁ ጸጥ ያለው ማዕበል ለማዘጋጀት ነው። ጠብቁ።'],
  ];
  for (const [post, u, body] of comments) await posts.comment(ids[u]!, post, body, null);

  // Battles
  const admin = { id: ids.sceneai_team!, role: 'ADMIN' };
  const now = Date.now();
  const H = 3600000;
  const memeBattle = await challenges.create(admin, {
    title: 'Funniest North London Derby meme',
    description: 'Arsenal vs Spurs bragging rights, settled by the community. Original memes only.',
    rules: 'One entry per fan. Entries must be your own SceneAi creations published this week. No hate, no personal attacks. Community vote decides.',
    type: 'funniest_meme',
    fixtureId: null,
    communityId: null,
    homeClubId: clubs.arsenal!.id,
    awayClubId: clubs['tottenham-hotspur']!.id,
    opensAt: new Date(now - 72 * H),
    submissionClosesAt: new Date(now + 2 * H),
    votingClosesAt: new Date(now + 50 * H),
    prizePoints: 300,
  });
  await challenges.submit(ids.dawit_gunner!, memeBattle.slug, { kind: 'post', postId: p1 });
  await challenges.submit(ids.betty_blues!, memeBattle.slug, { kind: 'post', postId: p6 });
  // Move the battle into its voting window, then vote through the real rules.
  await prisma.challenge.update({ where: { id: memeBattle.id }, data: { submissionClosesAt: new Date(now - H) } });
  const e = await prisma.challengeEntry.findMany({ where: { challengeId: memeBattle.id } });
  const dawitEntry = e.find((x) => x.userId === ids.dawit_gunner)!;
  const bettyEntry = e.find((x) => x.userId === ids.betty_blues)!;
  for (const u of ['hanna_kop', 'kal_citizen', 'kidus_yonas']) await challenges.vote(ids[u]!, memeBattle.slug, dawitEntry.id);
  for (const u of ['nahom_spurs', 'miki_utd']) await challenges.vote(ids[u]!, memeBattle.slug, bettyEntry.id);

  await challenges.create(admin, {
    title: 'Addis derby: best pre-match banter',
    description: 'Saint George vs Ethiopian Coffee. Bring your sharpest (friendliest) pre-match banter in Amharic or English.',
    rules: 'Text, meme or video entries. Keep it about football — never about people’s identity. Voting opens when entries close.',
    type: 'pre_match_banter',
    fixtureId: null,
    communityId: null,
    homeClubId: clubs['saint-george']!.id,
    awayClubId: clubs['ethiopian-coffee']!.id,
    opensAt: new Date(now - 12 * H),
    submissionClosesAt: new Date(now + 60 * H),
    votingClosesAt: new Date(now + 108 * H),
    prizePoints: 250,
  });

  const nextFixture = await prisma.fixture.findFirst({ where: { status: 'SCHEDULED', kickoffAt: { gt: new Date(now + 6 * H) }, homeClubId: { not: null }, awayClubId: { not: null } }, orderBy: { kickoffAt: 'asc' } });
  if (nextFixture) {
    const pred = await challenges.create(admin, {
      title: `Predict it: ${nextFixture.homeName} vs ${nextFixture.awayName}`,
      description: 'Call the exact score. Exact scorelines earn 50 points and The Oracle badge; the right result earns 20.',
      rules: 'Predictions lock at kick-off. Settled automatically from the official result once the match is final.',
      type: 'score_prediction',
      fixtureId: nextFixture.id,
      communityId: null,
      homeClubId: null,
      awayClubId: null,
      opensAt: new Date(now - 6 * H),
      submissionClosesAt: nextFixture.kickoffAt,
      votingClosesAt: null,
      prizePoints: 0,
    });
    await challenges.submit(ids.kidus_yonas!, pred.slug, { kind: 'prediction', homeScore: 2, awayScore: 1 });
    await challenges.submit(ids.hanna_kop!, pred.slug, { kind: 'prediction', homeScore: 1, awayScore: 1 });
  }

  await challenges.create(
    { id: ids.selam_bunna!, role: 'USER' },
    {
      title: 'Bunna Brotherhood: song of the season',
      description: 'Community battle: the best terrace chant lyric about Bunna — original lyrics only.',
      rules: 'Members only. Keep it family friendly. Community vote decides.',
      type: 'community_vote',
      fixtureId: null,
      communityId: bunna.id,
      homeClubId: clubs['ethiopian-coffee']!.id,
      awayClubId: null,
      opensAt: new Date(now - 2 * H),
      submissionClosesAt: new Date(now + 96 * H),
      votingClosesAt: new Date(now + 168 * H),
      prizePoints: 150,
    },
  );
  await seedDemoLeague(prisma);
  return { skipped: false, users: FANS.length };
}

/**
 * A prediction league among four of the demo fans, with guesses on the sample matches: one who knows
 * football, two who sometimes do, and one who always picks the wrong side. Runs at every seeding: new
 * matches get their guesses, and nobody's own are touched.
 */
export async function seedDemoLeague(prisma: PrismaService) {
  const name = 'Bole Café Experts';
  const names = ['dawit_gunner', 'betty_blues', 'selam_bunna', 'hanna_kop'];
  const fans = names.map(async (username) => (await prisma.user.findUnique({ where: { username }, select: { id: true } }))?.id);
  const ids = (await Promise.all(fans)).filter((id) => id !== undefined);
  const competition = await prisma.league.findUnique({ where: { slug: 'premier-league' }, select: { id: true } });
  if (ids.length < names.length || !competition) return;
  const before = new Date(Date.now() - 21 * 86400_000);
  if (!(await prisma.predictionLeague.count({ where: { ownerId: ids[0], name } }))) {
    await prisma.predictionLeague.create({
      data: { name, token: randomBytes(18).toString('base64url'), competitionId: competition.id, ownerId: ids[0]!, createdAt: before, members: { create: ids.map((userId) => ({ userId, joinedAt: before })) } },
    });
  }
  const fixtures = await prisma.fixture.findMany({ where: { leagueId: competition.id, isSample: true, kickoffAt: { gt: before, lt: new Date(Date.now() + 5 * 86400_000) } }, orderBy: { kickoffAt: 'asc' } });
  await prisma.prediction.createMany({
    skipDuplicates: true,
    data: fixtures.flatMap((f, i) => {
      const [home, away] = [f.homeScore ?? 1 + (i % 2), f.awayScore ?? i % 3];
      const homeAhead = home > away;
      const guesses = [i % 3 ? [home, away] : [home + 1, away + 1], i % 2 ? [home + 1, away + 1] : [1, 1], i % 3 ? [2, 0] : [home, away], homeAhead ? [0, 3] : [3, 0]];
      return guesses.map(([homeScore, awayScore], who) => ({ userId: ids[who]!, fixtureId: f.id, homeScore: homeScore!, awayScore: awayScore!, guessedAt: new Date(Math.min(f.kickoffAt.getTime() - 3 * 3600_000, Date.now())) }));
    }),
  });
}
