import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repo = join(__dirname, '../../..');
const monitoring = join(repo, 'infra/monitoring');

/** Every metric name the API and worker can emit, read from the source. */
function emittedMetrics() {
  const names = new Set<string>(['up', 'ALERTS']); // added by Prometheus itself
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? (f === 'generated' ? [] : walk(p)) : p.endsWith('.ts') ? [p] : [];
    });
  for (const file of walk(join(repo, 'apps/api/src'))) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/metrics\.(?:inc|set)\('([a-z0-9_]+)'/g)) names.add(m[1]!);
    for (const m of src.matchAll(/metrics\.observe\('([a-z0-9_]+)'/g)) for (const s of ['_bucket', '_sum', '_count']) names.add(m[1]! + s);
    for (const m of src.matchAll(/'# TYPE ([a-z0-9_]+) /g)) names.add(m[1]!);
  }
  return names;
}

/** Metric names in a PromQL expression: identifiers followed by a selector or range. */
const metricsIn = (expr: string) => [...expr.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\s*(?=\{|\[)/g)].map((m) => m[1]!).filter((n) => !['by', 'without', 'on', 'ignoring'].includes(n));

describe('monitoring', () => {
  const emitted = emittedMetrics();

  it('the dashboard only charts metrics the app produces', () => {
    const dash = JSON.parse(readFileSync(join(monitoring, 'grafana/dashboards/sceneai.json'), 'utf8')) as { panels: { title: string; targets?: { expr: string }[] }[] };
    const used = dash.panels.flatMap((p) => (p.targets ?? []).flatMap((t) => metricsIn(t.expr).map((m) => `${p.title}: ${m}`)));
    expect(used.length).toBeGreaterThan(30);
    expect(used.filter((u) => !emitted.has(u.split(': ')[1]!))).toEqual([]);
  });

  it('every alert rule watches metrics the app produces', () => {
    const rules = readFileSync(join(monitoring, 'alerts.yml'), 'utf8');
    const exprs = [...rules.matchAll(/expr: (?:\|\n((?:\s{10}.*\n?)+)|(.*))/g)].map((m) => m[1] ?? m[2]!);
    expect(exprs.length).toBe(15);
    expect(exprs.flatMap(metricsIn).filter((m) => !emitted.has(m))).toEqual([]);
  });

  it('the dashboard has unique panel ids and only uses the provisioned data source', () => {
    const dash = JSON.parse(readFileSync(join(monitoring, 'grafana/dashboards/sceneai.json'), 'utf8')) as { uid: string; panels: { id: number; datasource?: { uid: string } }[] };
    const ids = dash.panels.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(dash.uid).toBe('sceneai');
    expect(dash.panels.filter((p) => p.datasource && p.datasource.uid !== 'prometheus')).toEqual([]);
    expect(readFileSync(join(monitoring, 'grafana/provisioning/datasources/prometheus.yml'), 'utf8')).toContain('uid: prometheus');
  });
});
