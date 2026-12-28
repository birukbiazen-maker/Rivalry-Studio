/**
 * Response shapes returned by the REST API. Kept here so the web client is
 * typed against the same contract the API serialises.
 */
import type { VideoLanguage } from './languages';
import type { ChallengeType, ContentType, HumorStyle, Language, ReactionKind, Role, Speaker, TalkScene, VideoFormat } from './constants';
import type { MyFan } from './fan-look';
import type { MemeSpec, Scene, SceneLine, VideoSettings, VoiceSpeech } from './schemas';
import type { ProjectScriptDto } from './script-check';
import type { LookClub } from './look';
import type { ShootoutKick, ShootoutSide } from './shootout';
import type { ShootoutNames } from './shootout-scene';

export type ISODate = string;

export interface ClubDto {
  id: string;
  slug: string;
  name: string;
  shortName: string;
  city: string | null;
  country: string;
  leagueId: string;
  leagueName: string;
  primaryColor: string;
  secondaryColor: string;
  crestPattern: 'split' | 'stripes' | 'chevron' | 'hoop' | 'sash';
  nickname: string | null;
  nicknameAm: string | null;
  nameAm: string | null;
  fanCount: number;
}

export interface LeagueDto {
  id: string;
  slug: string;
  name: string;
  country: string;
  season: string | null;
}

export interface UserSummaryDto {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  favoriteClub: Pick<ClubDto, 'id' | 'slug' | 'shortName' | 'name' | 'primaryColor' | 'secondaryColor' | 'crestPattern'> | null;
  level: number;
}

/** A fan's own Telegram connection. Only ever sent to them. */
export interface TelegramLinkDto {
  /** Their name there, so they recognise which Telegram it is. */
  name: string | null;
  username: string | null;
  /** News is sent to their Telegram. */
  messages: boolean;
  /** Telegram refused our last message: they blocked the bot, or never allowed it. */
  refused: boolean;
}

export interface MeDto extends UserSummaryDto {
  /** Null for a fan who signs in with Telegram and hasn't added one. */
  email: string | null;
  /** False: they sign in with Telegram, and confirm there what others confirm with a password. */
  hasPassword: boolean;
  telegram: TelegramLinkDto | null;
  role: Role;
  bio: string | null;
  country: string | null;
  language: Language;
  onboarded: boolean;
  /** Set for a visitor without an account: their one free video, if started. They sign up to download or publish it. */
  guest: { projectId: string | null } | null;
  emailVerified: boolean;
  /** A requested new email awaiting confirmation from that address, if any. */
  pendingEmail: string | null;
  createdAt: ISODate;
  rivalClubs: ClubDto[];
  humorStyles: HumorStyle[];
  defaultIntensity: 1 | 2 | 3;
  contentPreferences: string[];
  /** Their own cartoon fan, once designed (My fan). Only in `me`: no one else is sent the design. */
  fan: MyFan | null;
  notifications: Record<string, boolean>;
  profileVisibility: 'public' | 'followers';
  showClubOnProfile: boolean;
  plan: { code: string; name: string };
  credits: number;
  unreadNotifications: number;
}

/** The second sign-in step of an admin or moderator. */
export interface SecondStepDto {
  on: boolean;
  since: ISODate | null;
  /** Staff tools work in this browser until then; null when a code is needed. */
  openUntil: ISODate | null;
  backupCodesLeft: number;
}

/** What an authenticator app needs: scanned (`uri`, as a QR code) or typed (`key`). */
export interface SecondStepSetupDto {
  key: string;
  uri: string;
}

/** Someone new, back from Telegram, before their account is made. */
export interface TelegramNewcomerDto {
  displayName: string;
  /** A free username they can keep or change. */
  username: string;
  next: string | null;
}

export interface TelegramConfigDto {
  enabled: boolean;
  /** The bot's page, for allowing its messages again. Only for signed-in fans. */
  botUrl: string | null;
}

export interface ProfileDto extends UserSummaryDto {
  bio: string | null;
  country: string | null;
  createdAt: ISODate;
  rivalClubs: ClubDto[];
  stats: { posts: number; followers: number; following: number; points: number; wins: number };
  badges: BadgeDto[];
  isFollowing: boolean;
  isMe: boolean;
}

export interface BadgeDto {
  code: string;
  name: string;
  description: string;
  tier: 'bronze' | 'silver' | 'gold';
  icon: string;
  awardedAt?: ISODate;
}

export type DataSource = { provider: string; label: string; retrievedAt: ISODate | null; isSample: boolean; stale: boolean };

export interface FixtureDto {
  id: string;
  leagueId: string;
  leagueName: string;
  kickoffAt: ISODate;
  status: 'SCHEDULED' | 'LIVE' | 'HALFTIME' | 'FINISHED' | 'POSTPONED' | 'CANCELLED';
  minute: number | null;
  homeClub: ClubDto | null;
  awayClub: ClubDto | null;
  homeName: string;
  awayName: string;
  homeScore: number | null;
  awayScore: number | null;
  /** The result was decided without the match being played out (a walkover, points awarded). */
  awarded: boolean;
  venue: string | null;
  source: DataSource;
}

export interface FixturesResponse {
  fixtures: FixtureDto[];
  availability: 'available' | 'unavailable' | 'not_configured';
  message: string | null;
  source: DataSource | null;
}

export interface StandingRowDto {
  position: number;
  club: ClubDto | null;
  teamName: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalDifference: number;
  points: number;
}

export interface MediaRef {
  id: string;
  kind: 'IMAGE' | 'AUDIO' | 'VIDEO';
  url: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  mime: string;
}

export interface ProjectDto {
  id: string;
  kind: 'TEXT' | 'MEME' | 'IMAGE' | 'VIDEO';
  title: string;
  contentType: ContentType | null;
  language: VideoLanguage;
  body: string | null;
  humorStyle: HumorStyle | null;
  meme: MemeSpec | null;
  memeBackground: MediaRef | null;
  status: 'DRAFT' | 'GENERATING' | 'READY' | 'RENDERING' | 'RENDERED' | 'FAILED';
  club: ClubDto | null;
  rivalClub: ClubDto | null;
  fixtureId: string | null;
  thumbnail: MediaRef | null;
  output: MediaRef | null;
  isFictional: boolean;
  factSources: { label: string; retrievedAt: ISODate | null }[];
  /** A video cut from the creator's own footage: it has its own editor. */
  mashup: boolean;
  publishedPostId: string | null;
  /** The post it is made to answer, while that can be answered. */
  replyTo: PostRefDto | null;
  /** The friend it is about, who came last in a prediction league, while it can be sent to them. */
  about: UserSummaryDto | null;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface VideoProjectDto extends ProjectDto {
  format: VideoFormat;
  durationSec: number;
  idea: string;
  logline: string | null;
  settings: VideoSettings;
  /** The fan's banner picture (settings.bannerAssetId), for the editor's preview. */
  banner: MediaRef | null;
  /** The creator's own fan as designed now, when this video stars them (settings.myFan). */
  fan: MyFan | null;
  /** The friend invited to play the rival, if any. */
  friend: VideoFriendDto | null;
  /** The names on the board, when this is the video of a shootout. */
  names: ShootoutNames | null;
  /** `clip`: the scene's AI video clip, when it has one (its `image` is then the clip's poster frame). `speech`: how its voice-over sounds over time, for the mouths. */
  scenes: (Scene & { image: MediaRef | null; voice: MediaRef | null; clip: MediaRef | null; speech: VoiceSpeech | null })[];
  /** Whether AI video clips can be made here, and at what price; `development` = a stand-in, not a real AI service. */
  aiClips: { available: boolean; development: boolean; creditsPerSecond: number };
  activeJob: JobDto | null;
  latestRender: RenderJobDto | null;
  /** The script the AI wrote for it, for the fan to rate; null until there is one. */
  script: ProjectScriptDto | null;
}

/** A video's friend as its creator sees them: the open invitation, or who accepted it. */
export interface VideoFriendDto {
  token: string;
  status: 'invited' | 'accepted';
  /** When the open invitation ends. */
  expiresAt: ISODate;
  /** Who accepted, and their fan as designed now. */
  friend: UserSummaryDto | null;
  fan: MyFan | null;
}

/** An invitation as the person holding its link sees it. */
export interface FanInviteDto {
  token: string;
  status: 'open' | 'accepted';
  /** Who is looking: the creator, the friend who accepted, or anyone else with the link. */
  you: 'owner' | 'friend' | 'guest';
  from: UserSummaryDto;
  projectId: string | null;
  title: string;
  language: Language;
  club: InviteClub | null;
  rivalClub: InviteClub | null;
  /** The creator's own fan, when the video stars them. */
  fan: MyFan | null;
  /** Everything said in the video as it is now, in order. */
  words: { speaker: Speaker | 'narrator'; text: string }[];
  /** The first conversation, for the preview. */
  talk: { place: TalkScene; lines: SceneLine[] } | null;
  expiresAt: ISODate;
}
export type InviteClub = NonNullable<UserSummaryDto['favoriteClub']> & { nameAm: string | null };

/** What a link to an invitation shows in other apps. */
export interface FanInvitePreviewDto {
  title: string;
  description: string;
  language: Language;
  image: string;
  width: number;
  height: number;
}

/** A friend's video that my fan is in. */
export interface FanPartDto {
  token: string;
  title: string;
  from: UserSummaryDto;
  rivalClub: InviteClub | null;
  since: ISODate;
  /** The latest post that shows my fan, if the video was posted. */
  postId: string | null;
}

/** The creator's saved voice (Settings → My voice). Only its owner ever sees this. */
export interface MyVoiceDto {
  /** Whether voices can be saved on this server; `development` = a stand-in that sounds like a robot. */
  available: boolean;
  development: boolean;
  /** The company named in the consent sentence. */
  company: string;
  voice: { status: 'PENDING' | 'READY' | 'FAILED'; language: Language; speakerName: string; error: string | null; createdAt: ISODate } | null;
}

export interface IdeaDto {
  id: string;
  title: string;
  text: string;
  memeTop: string;
  memeBottom: string;
  visualConcept: string;
  factRefs: string[];
}

export interface GenerationResultDto {
  generationId: string;
  ideas: IdeaDto[];
  facts: { id: string; text: string; source: string; retrievedAt: ISODate | null }[];
  provider: { name: string; isDevelopment: boolean };
  quota: { used: number; limit: number };
}

export type JobStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'CANCEL_REQUESTED';

export interface JobDto {
  id: string;
  type: string;
  status: JobStatus;
  progress: number;
  stage: string | null;
  message: string | null;
  error: string | null;
  creditsCharged: number;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface RenderJobDto extends JobDto {
  output: MediaRef | null;
  resolution: number;
}

/** A post as another one refers to it: what it answers. */
export interface PostRefDto {
  id: string;
  /** The creation's title, or the start of what was written. */
  title: string;
  kind: ProjectDto['kind'];
  author: UserSummaryDto;
}

export interface PostDto {
  id: string;
  author: UserSummaryDto;
  body: string;
  language: VideoLanguage;
  project: Pick<ProjectDto, 'id' | 'kind' | 'title' | 'thumbnail' | 'output' | 'isFictional'> & { meme: MemeSpec | null; durationSec: number | null; clubId: string | null; rivalClubId: string | null; /** The friend whose fan plays the rival in it. */ friend: UserSummaryDto | null } | null;
  community: { id: string; slug: string; name: string } | null;
  fixture: Pick<FixtureDto, 'id' | 'homeName' | 'awayName' | 'kickoffAt' | 'status'> | null;
  reactions: Record<ReactionKind, number>;
  myReaction: ReactionKind | null;
  commentCount: number;
  shareCount: number;
  /** The post it answers, while that can be seen. */
  replyTo: PostRefDto | null;
  replyCount: number;
  /** The friend it was made for: only its author and that friend get to see this. */
  sentTo: UserSummaryDto | null;
  /** Made for the viewer, or an answer to them: their turn. */
  forYou: boolean;
  createdAt: ISODate;
  isMine: boolean;
  reason?: string | null;
}

/** A post in its back-and-forth: what it answers, and the answers to it. */
export interface BanterDto {
  /** The exchange this post is part of, first to last; just the post itself when nobody has answered. */
  line: PostDto[];
  /** Where in the line the post is. */
  at: number;
  /** An earlier part was removed, so the line starts after it. */
  cut: boolean;
  /** Other fans' answers to this post, the most liked first. */
  others: PostDto[];
}

/** What a link to a post shows in other apps. */
export interface PostPreviewDto {
  title: string;
  description: string;
  language: VideoLanguage;
  /** Path of the picture (JPEG); changes when the post's creation does. */
  image: string;
  width: number;
  height: number;
  /** False when the author shows their profile to followers only: not for search engines. */
  indexable: boolean;
}

export interface CommentDto {
  id: string;
  author: UserSummaryDto;
  body: string;
  parentId: string | null;
  createdAt: ISODate;
  isMine: boolean;
}

export interface CommunityDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  club: ClubDto | null;
  visibility: 'public' | 'private';
  memberCount: number;
  postCount: number;
  isMember: boolean;
  myRole: 'OWNER' | 'ADMIN' | 'MEMBER' | null;
  coverColor: string;
  createdAt: ISODate;
}

export type ChallengePhase = 'UPCOMING' | 'SUBMISSIONS' | 'VOTING' | 'AWAITING_RESULT' | 'COMPLETED' | 'CANCELLED';

export interface ChallengeDto {
  id: string;
  slug: string;
  title: string;
  description: string;
  rules: string;
  type: ChallengeType;
  phase: ChallengePhase;
  opensAt: ISODate;
  submissionClosesAt: ISODate;
  votingClosesAt: ISODate | null;
  prizePoints: number;
  fixture: FixtureDto | null;
  homeClub: ClubDto | null;
  awayClub: ClubDto | null;
  community: { id: string; slug: string; name: string } | null;
  entryCount: number;
  voteCount: number;
  myEntryId: string | null;
  myVoteEntryId: string | null;
  createdAt: ISODate;
}

export interface ChallengeEntryDto {
  id: string;
  user: UserSummaryDto;
  post: PostDto | null;
  prediction: { homeScore: number; awayScore: number } | null;
  voteCount: number | null;
  rank: number | null;
  pointsAwarded: number | null;
  createdAt: ISODate;
  isMine: boolean;
}

export interface LeaderboardRowDto {
  rank: number;
  user: UserSummaryDto;
  points: number;
}

export interface NotificationDto {
  id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  actor: UserSummaryDto | null;
  readAt: ISODate | null;
  createdAt: ISODate;
}

export interface PlanDto {
  code: string;
  name: string;
  tagline: string;
  priceEtbCents: number;
  priceUsdCents: number;
  limits: import('./pricing').PlanLimits;
  highlights: string[];
  active: boolean;
}

export interface BillingOverviewDto {
  plan: PlanDto;
  subscription: { status: string; currentPeriodEnd: ISODate | null; cancelAtPeriodEnd: boolean; provider: string | null } | null;
  credits: number;
  usage: { textGenerationsToday: number; textGenerationLimit: number };
  ledger: { id: string; amount: number; balanceAfter: number; kind: string; description: string; createdAt: ISODate }[];
  payments: { id: string; provider: string; status: string; amountCents: number; currency: string; description: string; createdAt: ISODate }[];
  providers: { chapa: boolean; stripe: boolean };
  costs: Record<string, number>;
  packs: { code: string; name: string; credits: number; priceEtbCents: number; priceUsdCents: number }[];
}

export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
}

export interface ApiErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
}

/* ---------------------------------------------------- prediction leagues */

/** A football league whose matches can be guessed. */
export interface CompetitionDto {
  id: string;
  name: string;
}

/** A prediction league in the list of those a fan is in. */
export interface PredictionLeagueCardDto {
  id: string;
  name: string;
  competition: CompetitionDto;
  members: number;
  owner: boolean;
  /** The fan's place in the whole table; null before anything has counted. */
  me: { rank: number; points: number } | null;
}

export interface PredictionsOverviewDto {
  leagues: PredictionLeagueCardDto[];
  /** This week's matches they can still guess and haven't, and when the first of them kicks off. */
  toGuess: number;
  nextKickoffAt: ISODate | null;
  competitions: CompetitionDto[];
}

export interface PredictionWeekDto {
  /** Its Tuesday, "2026-12-22". */
  week: string;
  /** Its first and last day, for reading. */
  from: ISODate;
  to: ISODate;
  /** All its matches have been played (or won't be). */
  over: boolean;
  previous: string | null;
  next: string | null;
}

export interface MemberGuessDto {
  user: UserSummaryDto;
  homeScore: number;
  awayScore: number;
  points: number | null;
}

export interface PredictionMatchDto {
  fixture: FixtureDto;
  /** It can still be guessed. */
  open: boolean;
  guess: { homeScore: number; awayScore: number } | null;
  /** What the guess earned; null until the match has been played, or when it doesn't count. */
  points: number | null;
  /** In a league, once the match has started: what everyone said, best first. */
  guesses: MemberGuessDto[] | null;
}

export interface PredictionMatchesDto {
  week: PredictionWeekDto;
  matches: PredictionMatchDto[];
}

export interface PredictionRowDto {
  user: UserSummaryDto;
  /** Null for someone who guessed nothing that has counted. */
  rank: number | null;
  points: number;
  exact: number;
  right: number;
  guesses: number;
  owner: boolean;
}

/** How a finished week went. */
export interface PredictionResultDto {
  week: string;
  first: { user: UserSummaryDto; points: number }[];
  /** `video`: the viewer can make a video about them. */
  last: { user: UserSummaryDto; points: number; video: boolean }[];
}

export interface PredictionLeagueDto extends PredictionLeagueCardDto {
  /** The secret of its invitation link. */
  token: string;
  ownerName: string;
  week: PredictionWeekDto;
  matches: PredictionMatchDto[];
  /** This week's table, and the one over all weeks. */
  weekTable: PredictionRowDto[];
  table: PredictionRowDto[];
  /** The shown week's result when it is over; while the current one is on, last week's. */
  result: PredictionResultDto | null;
  /** The viewer lets others make videos about them coming last. */
  teasing: boolean;
}

/** An invitation to a prediction league, for whoever has the link. */
export interface LeagueInviteDto {
  name: string;
  competition: CompetitionDto;
  from: UserSummaryDto;
  members: number;
  full: boolean;
  /** For a member: the league itself. */
  leagueId: string | null;
}

/** What a video about whoever came last starts from. */
export interface TeaseDto {
  league: string;
  friend: UserSummaryDto;
  myPoints: number;
  theirPoints: number;
  /** The guess that went most wrong. */
  worst: { fixture: FixtureDto; guess: { homeScore: number; awayScore: number } } | null;
}

/** One of the two in a penalty shootout. */
export interface ShootoutPlayerDto {
  /** Null for a visitor playing without an account. */
  user: UserSummaryDto | null;
  /** What they are called: their name, what a visitor typed, or null. */
  name: string | null;
  /** Their own fan, if they designed one: it shoots and keeps goal for them. */
  fan: MyFan | null;
  /** Their club's colours, if they show their club. */
  club: LookClub | null;
}

/**
 * A penalty shootout as one person may see it. What the other one sealed is never in here,
 * nor the score while they are still at it.
 */
export interface ShootoutDto {
  token: string;
  /** open: waiting for someone to take it up. level: the friend seals five more. sudden_death: the challenger answers those. */
  status: 'open' | 'playing' | 'level' | 'sudden_death' | 'over' | 'expired' | 'cancelled';
  me: ShootoutSide | null;
  challenger: ShootoutPlayerDto;
  friend: ShootoutPlayerDto | null;
  /** What whoever asks can do now: take it up, pick the next kick's spot, seal five more, watch what happened, or wait. */
  move: 'join' | 'answer' | 'seal' | 'watch' | 'wait' | null;
  /** The kicks they may see, and how many of them they have watched. */
  kicks: ShootoutKick[];
  seen: number;
  /** Once it is over: who won (null: a draw). */
  winner: ShootoutSide | null;
  /** It was sent to one fan; the link is no use to others. */
  sent: boolean;
  /** Played as a visitor on this device, and now signed in: joining again puts it in their account. */
  claimable: boolean;
  /** All shootouts between the two so far. */
  record: { won: number; lost: number; drawn: number } | null;
  /** The viewer's own video of it. */
  videoId: string | null;
  expiresAt: ISODate;
}

/** A shootout in the viewer's list. */
export interface ShootoutListItemDto {
  token: string;
  status: ShootoutDto['status'];
  me: ShootoutSide;
  move: ShootoutDto['move'];
  /** Null: nobody took it up yet. */
  other: { user: UserSummaryDto | null; name: string | null } | null;
  /** Mine and theirs, once I have watched how it ended. */
  score: { mine: number; theirs: number; result: 'won' | 'lost' | 'drawn' } | null;
  updatedAt: ISODate;
}
