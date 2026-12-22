#!/usr/bin/env node
/**
 * Soak test: many distinct fans using the app for a sustained period across
 * several API processes, to catch what short benchmarks miss — memory growth,
 * latency drift, errors under mixed reads and writes, Redis or database
 * growth, and paging that breaks when requests land on different processes.
 *
 *   BASES=http://localhost:4101,http://localhost:4102 node load/soak.mjs --fans 300 --minutes 30
 *
 * Needs a database seeded with infra/load/seed-load.sql (fans load1..N@load.test,
 * demo password). Run the API with RATE_LIMIT_MULTIPLIER high enough that the
 * limiter doesn't cap a single machine sending every fan's traffic. Never point it
 * at production: it signs in, posts, comments, reacts and follows.
 */
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { promisify } from 'node:util';

const run = promisify(execFile);
const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const BASES = (process.env.BASES ?? 'http://localhost:4100').split(',');
const FANS = Number(arg('fans', '300'));
const MINUTES = Number(arg('minutes', '30'));
const THINK_MS = Number(arg('think', '2000')); // mean pause between a fan's actions
const SAMPLE_S = Number(arg('sample', '30'));
const OUT = arg('out', 'soak-results.json');
const H = { 'content-type': 'application/json', 'x-requested-with': 'rivalry' };
const end = Date.now() + MINUTES * 60_000;
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const base = () => pick(BASES); // a load balancer: any process may answer
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const think = () => sleep(-Math.log(1 - Math.random()) * THINK_MS); // exponential pauses

/* ------------------------------------------------------------ recording */
const all = new Map(); // op -> latencies (whole run)
let window = new Map(); // op -> latencies (current sample)
const status = new Map(); // "op status" -> count
let scrollRepeats = 0;
let scrollSessions = 0;
const repeatAt = [];
let total = 0;
const record = (op, ms, code) => {
  for (const m of [all, window]) (m.get(op) ?? m.set(op, []).get(op)).push(ms);
  const k = `${op} ${code}`;
  status.set(k, (status.get(k) ?? 0) + 1);
  total++;
};
const pct = (xs, p) => {
  if (!xs?.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]);
};

/** Keeps a fan's cookies (access and refresh token) up to date from Set-Cookie headers. */
const cookieHeader = (fan) => [...fan.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
function storeCookies(fan, res) {
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    fan.cookies.set(pair.slice(0, i), pair.slice(i + 1));
  }
}

/** Like the web app: when the 15-minute access token has expired, refresh the session once and retry. */
async function refresh(fan) {
  const t = performance.now();
  const res = await fetch(`${base()}/api/auth/refresh`, { method: 'POST', headers: { ...H, cookie: cookieHeader(fan) } }).catch(() => null);
  record('refresh', performance.now() - t, res?.status ?? 'ERR');
  if (!res?.ok) return false;
  storeCookies(fan, res);
  await res.text();
  return true;
}

async function call(op, fan, path, init = {}, retried = false) {
  const t = performance.now();
  let code = 'ERR';
  let body = null;
  try {
    const res = await fetch(base() + path, { ...init, headers: { ...H, cookie: cookieHeader(fan), ...(init.headers ?? {}) } });
    code = res.status;
    const text = await res.text();
    body = text ? JSON.parse(text) : null;
  } catch {
    // network error: recorded as ERR
  }
  if (code === 401 && !retried && (await refresh(fan))) return call(op, fan, path, init, true);
  record(op, performance.now() - t, code);
  return { code, body };
}

/* -------------------------------------------------------------- the fans */
async function login(n) {
  const res = await fetch(`${BASES[n % BASES.length]}/api/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ email: `load${n}@load.test`, password: 'Rivalry-demo-2026' }) });
  if (!res.ok) throw new Error(`login load${n}: ${res.status}`);
  const fan = { n, username: `load_${n}`, cookies: new Map(), seen: [] };
  storeCookies(fan, res);
  return fan;
}

async function session(fan) {
  // Open the feed, then scroll 0–3 more pages; every page may hit a different process.
  // /me first: it needs a session, so an expired token is refreshed here rather than the
  // feed quietly answering as a signed-out visitor.
  await call('me', fan, '/api/me');
  await think();
  const first = await call('feed open', fan, '/api/feed?tab=for_you');
  if (first.code !== 200) return;
  scrollSessions++;
  const ids = first.body.items.map((p) => p.id);
  let cursor = first.body.nextCursor;
  for (let pages = Math.floor(Math.random() * 4); pages > 0 && cursor; pages--) {
    await think();
    const page = await call('feed scroll', fan, `/api/feed?tab=for_you&cursor=${cursor}`);
    if (page.code !== 200) break;
    ids.push(...page.body.items.map((p) => p.id));
    cursor = page.body.nextCursor;
  }
  if (new Set(ids).size !== ids.length) {
    scrollRepeats++;
    repeatAt.push(Math.round((Date.now() - (end - MINUTES * 60_000)) / 6000) / 10); // minute it happened
  }
  fan.seen = ids.length ? ids : fan.seen;
  // Then a few things a fan does after reading.
  for (let k = 1 + Math.floor(Math.random() * 3); k > 0 && Date.now() < end; k--) {
    await think();
    const post = pick(fan.seen);
    const r = Math.random();
    if (r < 0.3 && post) await call('react', fan, `/api/posts/${post}/reactions`, { method: 'POST', body: JSON.stringify({ kind: pick(['laugh', 'fire', 'goal', 'cold', 'respect']) }) });
    else if (r < 0.38 && post) await call('comment', fan, `/api/posts/${post}/comments`, { method: 'POST', body: JSON.stringify({ body: `Soak comment ${Date.now()} — see you at the derby.` }) });
    else if (r < 0.41) await call('post', fan, '/api/posts', { method: 'POST', body: JSON.stringify({ body: `Soak banter ${Date.now()}: this is our year.`, language: 'en' }) });
    else if (r < 0.43) {
      const other = 1 + Math.floor(Math.random() * FANS);
      if (other !== fan.n) await call('follow', fan, `/api/users/load_${other}/follow`, { method: 'POST' }); // can't follow yourself
    }
    else if (r < 0.63 && post) await call('post page', fan, `/api/posts/${post}`);
    else if (r < 0.75) await call('feed latest', fan, '/api/feed?tab=latest');
    else if (r < 0.9) await call('profile', fan, `/api/users/load_${1 + Math.floor(Math.random() * FANS)}`);
    else await call('fixtures', fan, '/api/football/fixtures?window=upcoming');
  }
}

async function fanLoop(fan) {
  await sleep(Math.random() * THINK_MS * 2); // stagger the start
  while (Date.now() < end) {
    await session(fan);
    await think();
  }
}

/* --------------------------------------------------------------- sampler */
const samples = [];
async function processMetrics(b) {
  try {
    const text = await (await fetch(`${b}/api/metrics`)).text();
    const g = (name) => Number(new RegExp(`^${name} (\\S+)$`, 'm').exec(text)?.[1]);
    return { rssMb: Math.round(g('process_resident_memory_bytes') / 1e6), heapMb: Math.round(g('nodejs_heap_used_bytes') / 1e6), lagP99Ms: Math.round(g('nodejs_eventloop_lag_p99_seconds') * 1000), cpuS: g('process_cpu_seconds_total') };
  } catch {
    return null;
  }
}
async function redisInfo() {
  try {
    const mem = (await run('redis-cli', ['info', 'memory'])).stdout.match(/used_memory:(\d+)/)?.[1];
    const keys = (await run('redis-cli', ['dbsize'])).stdout.trim();
    const snaps = (await run('sh', ['-c', "redis-cli --scan --pattern 'feed:snap:*' | wc -l"])).stdout.trim();
    return { redisMb: Math.round(Number(mem) / 1e5) / 10, redisKeys: Number(keys), savedRankings: Number(snaps) };
  } catch {
    return {};
  }
}
async function dbInfo() {
  if (!process.env.DATABASE_URL) return {};
  try {
    const out = (await run('psql', [process.env.DATABASE_URL, '-Atc', "select count(*) from pg_stat_activity where datname = current_database(); select pg_database_size(current_database())"])).stdout.trim().split('\n');
    return { dbConnections: Number(out[0]), dbSizeMb: Math.round(Number(out[1]) / 1e6) };
  } catch {
    return {};
  }
}
let lastTotal = 0;
let lastAt = Date.now();
async function sample(startedAt) {
  const now = Date.now();
  const procs = await Promise.all(BASES.map(processMetrics));
  const w = window;
  window = new Map();
  const errors = [...status].filter(([k]) => !/ 2\d\d$/.test(k)).reduce((n, [, c]) => n + c, 0);
  const s = {
    minute: Math.round(((now - startedAt) / 60000) * 10) / 10,
    reqPerSec: Math.round((total - lastTotal) / ((now - lastAt) / 1000)),
    openP95: pct(w.get('feed open'), 95),
    scrollP95: pct(w.get('feed scroll'), 95),
    writeP95: pct([...(w.get('react') ?? []), ...(w.get('comment') ?? []), ...(w.get('post') ?? [])], 95),
    errorsSoFar: errors,
    rssMb: procs.map((p) => p?.rssMb ?? null),
    heapMb: procs.map((p) => p?.heapMb ?? null),
    lagP99Ms: procs.map((p) => p?.lagP99Ms ?? null),
    ...(await redisInfo()),
    ...(await dbInfo()),
  };
  lastTotal = total;
  lastAt = now;
  samples.push(s);
  console.log(JSON.stringify(s));
}

/* ------------------------------------------------------------------ main */
console.log(`Signing in ${FANS} fans across ${BASES.length} process(es)…`);
const fans = [];
for (let n = 1; n <= FANS; n += 20) fans.push(...(await Promise.all(Array.from({ length: Math.min(20, FANS - n + 1) }, (_, i) => login(n + i)))));
console.log(`Soaking for ${MINUTES} min (mean pause ${THINK_MS} ms)…`);
const startedAt = Date.now();
lastAt = startedAt;
const timer = setInterval(() => void sample(startedAt), SAMPLE_S * 1000);
await Promise.all(fans.map(fanLoop));
clearInterval(timer);
await sample(startedAt);

const ops = [...all.keys()].sort();
const summary = ops.map((op) => ({ op, requests: all.get(op).length, p50: pct(all.get(op), 50), p95: pct(all.get(op), 95), p99: pct(all.get(op), 99), errors: [...status].filter(([k]) => k.startsWith(`${op} `) && !/ 2\d\d$/.test(k)).reduce((n, [, c]) => n + c, 0) }));
console.table(summary);
const nonOk = Object.fromEntries([...status].filter(([k]) => !/ 2\d\d$/.test(k)));
const first = samples[1] ?? samples[0];
const last = samples.at(-1);
const result = {
  fans: FANS,
  processes: BASES.length,
  minutes: MINUTES,
  requests: total,
  avgReqPerSec: Math.round(total / ((Date.now() - startedAt) / 1000)),
  scrollSessions,
  scrollSessionsWithRepeats: scrollRepeats,
  repeatsAtMinute: repeatAt,
  nonOkResponses: nonOk,
  summary,
  drift: { rssMbFirst: first?.rssMb, rssMbLast: last?.rssMb, heapMbFirst: first?.heapMb, heapMbLast: last?.heapMb, openP95First: first?.openP95, openP95Last: last?.openP95, redisMbFirst: first?.redisMb, redisMbLast: last?.redisMb },
  samples,
};
writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ requests: total, avgReqPerSec: result.avgReqPerSec, scrollSessions, scrollSessionsWithRepeats: scrollRepeats, nonOkResponses: nonOk, drift: result.drift }, null, 2));
console.log(`Full results: ${OUT}`);
