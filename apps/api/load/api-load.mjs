// API load test. Point it at a NON-production API whose rate limits are raised
// (RATE_LIMIT_MULTIPLIER=1000) so the limiter doesn't cap the measurement.
//   BASE=http://localhost:4100 node load/api-load.mjs [--duration 15] [--connections 10,50] [--only feed]
import autocannon from 'autocannon';

const BASE = process.env.BASE ?? 'http://localhost:4100';
const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const duration = Number(arg('duration', '15'));
const levels = arg('connections', '10,50').split(',').map(Number);
const only = arg('only', '');
const H = { 'content-type': 'application/json', 'x-requested-with': 'sceneai' };

async function login(email) {
  const res = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ email, password: 'SceneAi-demo-2026' }) });
  if (!res.ok) throw new Error(`login ${email}: ${res.status} ${await res.text()}`);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

const cookie = await login('yonas@sceneai.local');
const auth = { ...H, cookie };
const latest = await (await fetch(`${BASE}/api/feed?tab=latest`, { headers: auth })).json();
const postId = latest.items.find((p) => p.commentCount > 0)?.id ?? latest.items[0].id;

/** Each scenario: one request shape, as the browser would send it. */
const scenarios = [
  { name: 'health', path: '/api/health' },
  { name: 'feed for-you (signed out)', path: '/api/feed?tab=for_you' },
  { name: 'feed for-you (signed in)', path: '/api/feed?tab=for_you', headers: auth },
  // Scrolling: the cursor is taken just before the run (opening the feed replaces the saved order it points to).
  { name: 'feed for-you page 2 (signed in)', path: async () => `/api/feed?tab=for_you&cursor=${(await (await fetch(`${BASE}/api/feed?tab=for_you`, { headers: auth })).json()).nextCursor}`, headers: auth },
  { name: 'feed latest (signed in)', path: '/api/feed?tab=latest', headers: auth },
  { name: 'me', path: '/api/me', headers: auth },
  { name: 'fixtures', path: '/api/football/fixtures?window=upcoming' },
  { name: 'post page', path: `/api/posts/${postId}`, headers: auth },
  { name: 'comments', path: `/api/posts/${postId}/comments` },
  { name: 'react (write)', path: `/api/posts/${postId}/reactions`, method: 'POST', headers: auth, body: JSON.stringify({ kind: 'fire' }) },
  { name: 'sign-in (argon2)', path: '/api/auth/login', method: 'POST', headers: H, body: JSON.stringify({ email: 'yonas@sceneai.local', password: 'SceneAi-demo-2026' }) },
].filter((s) => !only || s.name.includes(only));

const rows = [];
for (const s of scenarios) {
  for (const connections of levels) {
    const path = typeof s.path === 'function' ? await s.path() : s.path;
    const r = await autocannon({ url: BASE + path, method: s.method ?? 'GET', headers: s.headers ?? {}, body: s.body, connections, duration });
    const bad = r.non2xx + r.errors + r.timeouts;
    rows.push({
      scenario: s.name,
      conns: connections,
      'req/s': Math.round(r.requests.average),
      'p50 ms': r.latency.p50,
      'p97.5 ms': r.latency.p97_5,
      'p99 ms': r.latency.p99,
      errors: bad,
    });
    console.log(JSON.stringify(rows.at(-1)));
  }
}
console.table(rows);
