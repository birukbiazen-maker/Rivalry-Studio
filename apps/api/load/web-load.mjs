// Web tier load test: server-rendered pages, and API calls through the web server's
// /api proxy (as browsers make them). Point it at a NON-production web server built
// with `next build` and started with `next start`, whose API has raised rate limits
// (RATE_LIMIT_MULTIPLIER=1000) so the limiter doesn't cap the measurement.
//   WEB=http://localhost:3200 API=http://localhost:4000 [WEB_PID=… API_PID=…] node load/web-load.mjs [--duration 10] [--connections 10,50]
// With WEB_PID / API_PID (the `next-server` and API process ids) it also reports the CPU
// each request cost those processes, which gives requests per core whatever the machine.
import { readFileSync } from 'node:fs';
import autocannon from 'autocannon';

const WEB = process.env.WEB ?? 'http://localhost:3200';
const API = process.env.API ?? 'http://localhost:4000';
const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const duration = Number(arg('duration', '10'));
const levels = arg('connections', '10,50').split(',').map(Number);
const H = { 'content-type': 'application/json', 'x-requested-with': 'sceneai' };

/** CPU seconds a process has used so far (user + system), from /proc. */
const cpuOf = (pid) => {
  if (!pid) return null;
  const f = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
  return (Number(f[11]) + Number(f[12])) / 100; // clock ticks; 100 per second on Linux
};

const login = await fetch(`${API}/api/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ email: 'yonas@sceneai.local', password: 'SceneAi-demo-2026' }) });
if (!login.ok) throw new Error(`login: ${login.status} ${await login.text()}`);
const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const lang = 'rv_lang=en';
const latest = await (await fetch(`${API}/api/feed?tab=latest`, { headers: { ...H, cookie } })).json();
const postId = latest.items[0].id;

const scenarios = [
  { name: 'page: landing (signed out)', path: '/', headers: { cookie: lang } },
  { name: 'page: sign-in (signed out)', path: '/login', headers: { cookie: lang } },
  { name: 'page: public post (signed out)', path: `/p/${postId}`, headers: { cookie: lang } },
  { name: 'page: home feed (signed in)', path: '/home', headers: { cookie: `${cookie}; ${lang}` } },
  { name: 'proxy: /api/health', path: '/api/health', headers: {} },
  { name: 'proxy: feed (signed in)', path: '/api/feed?tab=for_you', headers: { ...H, cookie } },
];

const rows = [];
for (const s of scenarios) {
  // Check the request works before measuring it.
  const probe = await fetch(WEB + s.path, { headers: s.headers, redirect: 'manual' });
  if (probe.status !== 200) throw new Error(`${s.name}: HTTP ${probe.status}`);
  for (const connections of levels) {
    const web0 = cpuOf(process.env.WEB_PID);
    const api0 = cpuOf(process.env.API_PID);
    const r = await autocannon({ url: WEB + s.path, headers: s.headers, connections, duration });
    const n = r.requests.total;
    const perReq = (pid, before) => (pid ? +(((cpuOf(pid) - before) * 1000) / n).toFixed(2) : null);
    rows.push({
      scenario: s.name,
      connections,
      'req/s': Math.round(r.requests.average),
      'p50 ms': r.latency.p50,
      'p97.5 ms': r.latency.p97_5,
      errors: r.errors + r.non2xx,
      'web CPU ms/req': perReq(process.env.WEB_PID, web0),
      'API CPU ms/req': perReq(process.env.API_PID, api0),
    });
    console.log(rows.at(-1));
  }
}
console.table(rows);
