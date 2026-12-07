#!/usr/bin/env node
// Summary of a kube-bench.sh run, in Markdown: per value of API_WORKERS, the memory and processor
// of the api and web containers (cgroup samples, every 5 s) and the bench's response times by
// family of requests. Usage: node summarize.mjs <results directory>
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('usage: summarize.mjs <results directory>');
const MB = 1048576;
const median = (v) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const pct = (v, p) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] : null; };
const mb = (b) => (b == null ? 'n/a' : `${Math.round(b / MB)}`);
const cores = (c) => (c == null ? 'n/a' : c.toFixed(2));

// What a request is for, from its name in bench.mjs.
const FAMILIES = [
  ['list page (grid block)', (n) => /^GET \/spend-items\/summary$/.test(n)],
  ['list totals', (n) => n.includes('/summary/totals')],
  ['list filter values', (n) => n.includes('/summary/filter-values')],
  ['list ordered ids', (n) => n.includes('/summary/ids')],
  ['writes (field, budget cell)', (n) => n.startsWith('PATCH') || n.startsWith('POST')],
  ['line detail', (n) => n === 'GET /budget-lines/:ref' || n === 'GET /spend-items/:ref'],
  ['line badge count, tasks, linked values', (n) => /relation-counts|relations badge|\/tasks$|linked-values/.test(n)],
  ['budget tab reads', (n) => /versions|yearly-totals|amounts\?year|freeze-states|\/companies\/:id/.test(n)],
  ['lookups (settings, users, suppliers, companies, accounts, dimensions)', () => true],
];

function cpuSeries(rows, col) {
  const out = [];
  for (let i = 1; i < rows.length; i += 1) {
    const dt = (rows[i][0] - rows[i - 1][0]) / 1000;
    if (dt > 0) out.push({ t: rows[i][0], cores: (rows[i][col] - rows[i - 1][col]) / 1e6 / dt });
  }
  return out;
}
function meanCores(rows, col) {
  if (rows.length < 2) return null;
  const a = rows[0];
  const b = rows[rows.length - 1];
  return (b[col] - a[col]) / 1e6 / ((b[0] - a[0]) / 1000);
}

const passes = readdirSync(dir).filter((f) => /^pass-w\d+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')))
  .sort((a, b) => a.workers - b.workers);
const lines = [];
const tables = { resources: [], families: [] };
for (const pass of passes) {
  const w = `w${pass.workers}`;
  const rows = readFileSync(path.join(dir, `pod-${w}.tsv`), 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  const bench = JSON.parse(readFileSync(path.join(dir, `load-${pass.vus}vu-${w}.json`), 'utf8'));
  const ramp = bench.args.ramp * 1000;
  const idle = rows.filter((r) => r[0] < pass.benchFrom);
  const steady = rows.filter((r) => r[0] >= pass.benchFrom + ramp && r[0] <= pass.benchTo);
  const during = rows.filter((r) => r[0] >= pass.benchFrom && r[0] <= pass.benchTo);
  const ws = (r, o) => r[o + 1] - r[o + 3]; // memory.current − inactive_file, as kubectl top counts
  const apiCpu = cpuSeries(rows, 4).filter((s) => s.t > pass.benchFrom + ramp && s.t <= pass.benchTo).map((s) => s.cores);
  const webCpu = cpuSeries(rows, 8).filter((s) => s.t > pass.benchFrom + ramp && s.t <= pass.benchTo).map((s) => s.cores);
  const nodeMem = (bench.samples?.docker ?? []).map((s) => {
    const m = String(s.mem).match(/^([\d.]+)\s*([KMG]i?B)/);
    return m ? Number(m[1]) * ({ KiB: 1 / 1024, MiB: 1, GiB: 1024 }[m[2]] ?? 1) : null;
  }).filter((v) => v != null);
  const s = bench.summary;
  const machineFile = path.join(dir, `machine-${w}.tsv`);
  const machine = existsSync(machineFile)
    ? readFileSync(machineFile, 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number)).filter((r) => r[0] >= pass.benchFrom && r[0] <= pass.benchTo)
    : [];
  tables.resources.push({
    workers: pass.workers,
    limits: JSON.stringify(pass.resources),
    apiIdleWs: mb(median(idle.map((r) => ws(r, 0)))),
    apiSteadyWs: mb(median(steady.map((r) => ws(r, 0)))),
    apiMaxWs: mb(Math.max(...during.map((r) => ws(r, 0)))),
    apiPeak: mb(rows[rows.length - 1][2]),
    apiIdleCpu: cores(meanCores(idle, 4)),
    apiCpuMean: cores(meanCores(steady, 4)),
    apiCpuPeak: cores(apiCpu.length ? Math.max(...apiCpu) : null),
    webMaxWs: mb(Math.max(...during.map((r) => ws(r, 4)))),
    webCpuMean: cores(meanCores(steady, 8)),
    webCpuPeak: cores(webCpu.length ? Math.max(...webCpu) : null),
    nodeMaxMiB: nodeMem.length ? Math.round(Math.max(...nodeMem)) : 'n/a',
    requests: s.requests,
    rps: s.throughputRps,
    errors: s.errors,
    errorRate: s.errorRate,
    errorsByStatus: JSON.stringify(s.errorsByStatus),
    forbidden: Object.values(s.forbidden ?? {}).reduce((a, b) => a + b, 0),
    pgMax: bench.server.pg.connectionsMax,
    pgActiveMax: bench.server.pg.activeMax,
    probe: bench.server.eventLoopProbeMs,
    aborted: bench.aborted,
    apiRestarts: pass.apiRestarts,
    machineAvailableMin: machine.length ? Math.min(...machine.map((r) => r[1])) : 'n/a',
    machineAvailableMedian: machine.length ? median(machine.map((r) => r[1])) : 'n/a',
    machineSwapMax: machine.length ? Math.max(...machine.map((r) => r[2])) : 'n/a',
    machineLoadMax: machine.length ? Math.max(...machine.map((r) => r[3])) : 'n/a',
    postgresRestarts: pass.postgresRestarts,
  });
  // Failed requests are counted in the load table, not in the response times.
  const recs = bench.records.filter((r) => r.t >= ramp && r.scenario !== 'login' && r.name !== 'scenario-exception' && (r.expected || (r.status > 0 && r.status < 400)));
  for (const [family, test] of FAMILIES) {
    const ms = [];
    for (const r of recs) if (!r.claimed && test(r.name)) { r.claimed = true; ms.push(r.ms); }
    if (ms.length) tables.families.push({ workers: pass.workers, family, n: ms.length, p50: Math.round(median(ms)), p95: Math.round(pct(ms, 95)) });
  }
  tables.families.push({ workers: pass.workers, family: 'all answered requests', n: recs.length, p50: Math.round(median(recs.map((r) => r.ms))), p95: Math.round(pct(recs.map((r) => r.ms), 95)) });
  for (const [name, v] of Object.entries(s.scenarios)) tables.families.push({ workers: pass.workers, family: `scenario: ${name}`, n: v.n, p50: v.p50, p95: v.p95 });
}

lines.push('## Resources (api and web containers, cgroup samples every 5 s; MiB, cores)', '');
lines.push('| API_WORKERS | api at rest | api steady (median) | api max | api memory.peak | api CPU at rest | api CPU mean | api CPU peak (5 s) | web max | web CPU mean | web CPU peak | kind node max |');
lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of tables.resources) lines.push(`| ${r.workers} | ${r.apiIdleWs} | ${r.apiSteadyWs} | ${r.apiMaxWs} | ${r.apiPeak} | ${r.apiIdleCpu} | ${r.apiCpuMean} | ${r.apiCpuPeak} | ${r.webMaxWs} | ${r.webCpuMean} | ${r.webCpuPeak} | ${r.nodeMaxMiB} |`);
lines.push('', '## Load', '');
lines.push('| API_WORKERS | requests | req/s | errors | error rate | errors by status | 403 (expected) | PostgreSQL connections max | active max | probe p50/p95/max ms | aborted | api restarts | postgres restarts |');
lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of tables.resources) lines.push(`| ${r.workers} | ${r.requests} | ${r.rps} | ${r.errors} | ${r.errorRate} | ${r.errorsByStatus} | ${r.forbidden} | ${r.pgMax} | ${r.pgActiveMax} | ${r.probe.p50}/${r.probe.p95}/${r.probe.max} | ${r.aborted ? JSON.stringify(r.aborted) : 'no'} | ${r.apiRestarts} | ${r.postgresRestarts} |`);
lines.push('', '## Machine during the bench (free -m and load average, every 30 s)', '');
lines.push('| API_WORKERS | available MB, min | available MB, median | swap used MB, max | load average 1 min, max |');
lines.push('|---|---|---|---|---|');
for (const r of tables.resources) lines.push(`| ${r.workers} | ${r.machineAvailableMin} | ${r.machineAvailableMedian} | ${r.machineSwapMax} | ${r.machineLoadMax} |`);
lines.push('', '## Response times after the ramp (ms)', '');
const workers = tables.resources.map((r) => r.workers);
lines.push(`| family | ${workers.map((w) => `n (${w}) | p50 (${w}) | p95 (${w})`).join(' | ')} |`);
lines.push(`|---|${workers.map(() => '---|---|---').join('|')}|`);
for (const family of [...new Set(tables.families.map((f) => f.family))]) {
  lines.push(`| ${family} | ${workers.map((w) => { const f = tables.families.find((x) => x.workers === w && x.family === family); return f ? `${f.n} | ${f.p50} | ${f.p95}` : ' | | '; }).join(' | ')} |`);
}
lines.push('', '## Resources of the pod during each pass', '');
for (const r of tables.resources) lines.push(`- API_WORKERS=${r.workers}: ${r.limits}`);
console.log(lines.join('\n'));
