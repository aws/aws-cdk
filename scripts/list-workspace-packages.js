#!/usr/bin/env node
/**
 * Lists the packages of this repository, as Nx sees them, dependencies first.
 *
 * Usage: list-workspace-packages [--all] [--json] [--scope NAME [--include-dependencies | --include-dependents]]
 *
 *   --all                   also list private packages
 *   --json                  print [{ name, version, private, location }] instead of one directory per line
 *   --scope NAME            only list package NAME...
 *   --include-dependencies  ...and the packages it depends on
 *   --include-dependents    ...and the packages that depend on it
 *
 * Also usable as a module: `listWorkspacePackages({ all, scope, include })`.
 */
const child_process = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');

function projectGraph() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-graph-'));
  try {
    const file = path.join(dir, 'graph.json');
    child_process.execFileSync(process.execPath, [require.resolve('nx/bin/nx', { paths: [REPO_ROOT] }), 'graph', `--file=${file}`], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    return JSON.parse(fs.readFileSync(file, 'utf-8')).graph;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * @param {{ all?: boolean, scope?: string, include?: 'dependencies' | 'dependents' }} options
 */
function listWorkspacePackages(options = {}) {
  const graph = projectGraph();
  const deps = {};
  for (const name of Object.keys(graph.nodes)) {
    deps[name] = (graph.dependencies[name] ?? []).map((d) => d.target).filter((t) => t in graph.nodes && t !== name);
  }

  // Dependencies first
  const sorted = [];
  const state = {};
  const visit = (name, trail) => {
    if (state[name] === 'done') { return; }
    if (state[name] === 'visiting') {
      throw new Error(`dependency cycle: ${[...trail, name].join(' -> ')}`);
    }
    state[name] = 'visiting';
    for (const dep of [...deps[name]].sort()) { visit(dep, [...trail, name]); }
    state[name] = 'done';
    sorted.push(name);
  };
  for (const name of Object.keys(graph.nodes).sort()) { visit(name, []); }

  let selected = sorted;
  if (options.scope) {
    if (!(options.scope in graph.nodes)) {
      throw new Error(`no such package: ${options.scope}`);
    }
    const edges = options.include === 'dependents'
      ? Object.fromEntries(sorted.map((n) => [n, sorted.filter((m) => deps[m].includes(n))]))
      : deps;
    const keep = new Set();
    const add = (name) => {
      if (keep.has(name)) { return; }
      keep.add(name);
      if (options.include) { edges[name].forEach(add); }
    };
    add(options.scope);
    selected = sorted.filter((n) => keep.has(n));
  }

  return selected
    .map((name) => {
      const location = path.join(REPO_ROOT, graph.nodes[name].data.root);
      const pkg = JSON.parse(fs.readFileSync(path.join(location, 'package.json'), 'utf-8'));
      return { name, version: pkg.version, private: !!pkg.private, location };
    })
    .filter((p) => options.all || !p.private);
}

module.exports = { listWorkspacePackages };

if (require.main === module) {
  const args = process.argv.slice(2);
  const options = { all: false, json: false };
  while (args.length > 0) {
    const arg = args.shift();
    switch (arg) {
      case '--all': options.all = true; break;
      case '--json': options.json = true; break;
      case '--scope': options.scope = args.shift(); break;
      case '--include-dependencies': options.include = 'dependencies'; break;
      case '--include-dependents': options.include = 'dependents'; break;
      default:
        process.stderr.write(`Unknown argument: ${arg}\n`);
        process.exit(1);
    }
  }
  const packages = listWorkspacePackages(options);
  process.stdout.write(options.json
    ? JSON.stringify(packages, undefined, 2) + '\n'
    : packages.map((p) => p.location + '\n').join(''));
}
