#!/usr/bin/env node
// Render an Nx task profile (written when NX_PROFILE is set) as an SVG Gantt chart,
// with the critical path highlighted. If a resource samples file (written by
// sample-resources.js) is given, CPU and memory usage are drawn above it on the same time scale.
//
// The task graph for the critical path is computed by asking Nx for the graph of the
// targets found in the profile, so it always matches what was actually run.
//
// Usage: node scripts/nx-profile-to-svg.js <profile.json> <output.svg> [resources.jsonl]
const fs = require('fs');
const { execFileSync } = require('child_process');

const [input, output, resourcesFile] = process.argv.slice(2);
if (!input || !output) {
  console.error('Usage: nx-profile-to-svg.js <profile.json> <output.svg> [resources.jsonl]');
  process.exit(1);
}

const tasks = JSON.parse(fs.readFileSync(input, 'utf-8'))
  .filter((e) => e.ph === 'X')
  .sort((a, b) => a.ts - b.ts);
if (tasks.length === 0) {
  console.error(`No tasks found in ${input}`);
  process.exit(1);
}

const critical = criticalPath(tasks, taskGraphFor(tasks));

const start = tasks[0].ts;
const totalSec = Math.max(...tasks.map((t) => t.ts + t.dur)) / 1e6 - start / 1e6;

// Resource samples within the time range of the chart ({ ts: epoch ms, cpu: %, mem: % })
const samples = resourcesFile && fs.existsSync(resourcesFile)
  ? fs.readFileSync(resourcesFile, 'utf-8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    .map((s) => ({ ...s, sec: s.ts / 1e3 - start / 1e6 }))
    .filter((s) => s.sec >= 0 && s.sec <= totalSec)
  : [];

const ROW = 14;
const LABEL_W = 420;
const CHART_W = 1600;
const GRAPH_TOP = 30;
const GRAPH_H = samples.length > 0 ? 100 : 0;
const HEADER = 45 + (GRAPH_H > 0 ? GRAPH_H + 10 : 0);
const pxPerSec = CHART_W / totalSec;
const width = LABEL_W + CHART_W + 20;
const height = HEADER + tasks.length * ROW + 10;

// Color by target, with `nxtest--1`, `nxtest--2`, ... grouped under `nxtest`. Colors are
// handed out alphabetically, so the same targets get the same colors in every run.
const PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#edc948', '#76b7b2', '#ff9da7', '#9c755f', '#bab0ac'];
const targetGroup = (t) => (t.args?.target?.target ?? '').split('--')[0];
const COLORS = Object.fromEntries([...new Set(tasks.map(targetGroup))].sort()
  .map((g, i) => [g, PALETTE[i % PALETTE.length]]));
const CRITICAL = '#d00';
const FAILED = '#e15759';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmt = (sec) => (sec >= 60 ? `${Math.floor(sec / 60)}m${Math.round(sec % 60)}s` : `${sec.toFixed(1)}s`);

const out = [];
out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="monospace" font-size="11">`);
out.push(`<rect width="100%" height="100%" fill="white"/>`);

// Gridline + label every minute (or every 10 minutes for long builds)
const step = totalSec > 1800 ? 600 : 60;
for (let s = 0; s <= totalSec; s += step) {
  const x = LABEL_W + s * pxPerSec;
  out.push(`<line x1="${x}" y1="${GRAPH_H > 0 ? GRAPH_TOP : HEADER - 5}" x2="${x}" y2="${height}" stroke="#ddd"/>`);
  out.push(`<text x="${x + 2}" y="${HEADER - 10}" fill="#666">${fmt(s)}</text>`);
}

// CPU and memory usage graph
if (GRAPH_H > 0) {
  const bottom = GRAPH_TOP + GRAPH_H;
  for (const p of [0, 50, 100]) {
    const y = bottom - (p / 100) * GRAPH_H;
    out.push(`<line x1="${LABEL_W}" y1="${y}" x2="${LABEL_W + CHART_W}" y2="${y}" stroke="#ddd"/>`);
    out.push(`<text x="${LABEL_W - 5}" y="${y + 4}" text-anchor="end" fill="#666">${p}%</text>`);
  }
  [['cpu', 'CPU', '#222'], ['mem', 'memory', '#9467bd']].forEach(([key, name, color], i) => {
    const points = samples.map((s) => `${(LABEL_W + s.sec * pxPerSec).toFixed(1)},${(bottom - (s[key] / 100) * GRAPH_H).toFixed(1)}`);
    const avg = samples.reduce((a, s) => a + s[key], 0) / samples.length;
    const max = Math.max(...samples.map((s) => s[key]));
    out.push(`<polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="1.5"/>`);
    out.push(`<text x="${LABEL_W - 40}" y="${GRAPH_TOP + 30 + i * 30}" text-anchor="end" fill="${color}" font-weight="bold">${name} % (avg ${Math.round(avg)}%, max ${Math.round(max)}%)</text>`);
  });
}

tasks.forEach((t, i) => {
  const y = HEADER + i * ROW;
  const x = LABEL_W + ((t.ts - start) / 1e6) * pxPerSec;
  const w = Math.max(1, (t.dur / 1e6) * pxPerSec);
  const target = targetGroup(t);
  const failed = t.args?.status === 'failure';
  const isCritical = critical.has(t.name);
  const fill = failed ? FAILED : (COLORS[target] ?? '#999');
  const title = `${t.name} (${fmt(t.dur / 1e6)}, ${t.args?.status}${isCritical ? ', critical path' : ''})`;
  const labelStyle = isCritical ? ` font-weight="bold" fill="${CRITICAL}"` : '';
  const border = isCritical ? ` stroke="${CRITICAL}" stroke-width="2"` : '';
  out.push(`<text x="${LABEL_W - 5}" y="${y + ROW - 3}" text-anchor="end"${labelStyle}>${esc(t.name)}</text>`);
  out.push(`<rect x="${x}" y="${y + 1}" width="${w}" height="${ROW - 2}" fill="${fill}"${border}><title>${esc(title)}</title></rect>`);
});

// Legend, with the total seconds spent in each task type
const groupSec = {};
for (const t of tasks) groupSec[targetGroup(t)] = (groupSec[targetGroup(t)] ?? 0) + t.dur / 1e6;
[
  ...Object.entries(COLORS).map(([name, color]) => [`${name} (${Math.round(groupSec[name])}s)`, `fill="${color}"`]),
  ['critical path', `fill="white" stroke="${CRITICAL}" stroke-width="2"`],
  ['failed', `fill="${FAILED}"`],
].forEach(([name, style], i) => {
  const x = 10 + i * 180;
  out.push(`<rect x="${x}" y="6" width="10" height="10" ${style}/><text x="${x + 14}" y="15">${esc(name)}</text>`);
});

out.push('</svg>');
fs.writeFileSync(output, out.join('\n'));
console.log(`Wrote ${output} (${tasks.length} tasks, ${critical.size} on critical path, ${fmt(totalSec)})`);

/**
 * Ask Nx for the task graph of the targets that appear in the profile (graph only, nothing is run)
 */
function taskGraphFor(profileTasks) {
  const targets = [...new Set(profileTasks.map((t) => t.args?.target?.target).filter(Boolean))];
  const json = execFileSync('npx', ['nx', 'run-many', '-t', targets.join(','), '--graph=stdout'], {
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 1024 * 1024 * 1024,
  });
  return JSON.parse(json);
}

/**
 * Walk back from the last task to finish, each time stepping to the dependency
 * that finished latest (the one that actually gated the task's start).
 */
function criticalPath(profileTasks, taskGraph) {
  const byId = new Map(profileTasks.map((t) => [t.name, t]));
  const end = (t) => t.ts + t.dur;
  // Dependencies are `{ id }` objects in newer Nx versions, plain strings in older ones
  const depsOf = (id) => (taskGraph.tasks.dependencies[id] ?? [])
    .map((d) => byId.get(typeof d === 'string' ? d : d.id))
    .filter(Boolean);

  const path = new Set();
  let current = profileTasks.reduce((a, b) => (end(b) > end(a) ? b : a));
  while (current) {
    path.add(current.name);
    current = depsOf(current.name).reduce((a, b) => (!a || end(b) > end(a) ? b : a), undefined);
  }
  return path;
}
