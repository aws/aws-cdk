#!/usr/bin/env node
// The commands behind the Nx targets that plugin.js creates. Run from a package directory.
//
//   cli.js group <id>                                     Run one group of tests
//   cli.js finish                                         Finish up after all groups have run
const child_process = require('child_process');
const fs = require('fs');
const { createRequire } = require('module');
const path = require('path');
const { COLLECT_PROFILE_ENV, REPO_ROOT, profileFile, testGroups } = require('./plugin');

// A file ends up in the profile if it takes more than this many times the median
const SLOW_FACTOR = 3;

// A group that takes this many times longer than expected, compared to the other groups, has a slow file we don't know about
const OVERSHOOT_FACTOR = 2;

// Resolve vitest as the package would, not as this script would
const packageRequire = createRequire(path.join(process.cwd(), 'package.json'));
const groupDir = (id) => path.join('coverage', 'groups', `${id}`);
// Where `finish` gathers the blob reports of the current groups, to merge them. Not a number, so not a group.
const BLOBS_DIR = path.join('coverage', 'groups', 'blobs');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf-8'));

// Not the directories that are there: a previous run may have had more groups
function currentGroupIds() {
  return testGroups(process.cwd()).map((_, i) => i + 1);
}

function vitest(args, options) {
  // The executable itself is not exported by the package
  const executable = path.join(path.dirname(packageRequire.resolve('vitest/package.json')), 'vitest.mjs');
  return child_process.spawnSync(process.execPath, [executable, ...args], options);
}

/**
 * The test files in the blob report of a group, in the format vitest writes it in
 */
function readBlobFiles(id) {
  const { parse } = createRequire(packageRequire.resolve('vitest/package.json'))('flatted');
  const [_version, files] = parse(fs.readFileSync(path.join(groupDir(id), 'blob.json'), 'utf-8'));
  return files;
}

function median(xs) {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * cdk-test only runs vitest if the package compiles its tests, and some packages have tests that don't even compile
 *
 * We can't know that when the groups are made, which is before the build.
 */
function cdkTestWouldSkipVitest() {
  return readJson('package.json').scripts.test === 'cdk-test'
    && !(fs.existsSync('test') && fs.readdirSync('test', { recursive: true }).some((f) => f.endsWith('.test.js')));
}

function group([id]) {
  if (cdkTestWouldSkipVitest()) {
    console.log('Not running vitest: this package has no compiled tests');
    return;
  }
  const { files, seconds: expectedSeconds } = testGroups(process.cwd())[id - 1];

  const dir = groupDir(id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const start = Date.now();
  const result = vitest([
    'run',
    '--maxWorkers', '1',
    // These replace the reporters of the config, which write to the same files in every group
    '--reporter', 'default',
    // Failure annotations on the PR
    ...(process.env.GITHUB_ACTIONS ? ['--reporter', 'github-actions'] : []),
    '--reporter', 'junit', '--outputFile.junit', path.join(dir, 'junit.xml'),
    // 'finish' merges the blobs, for the coverage of all groups together. They also say how long every file took.
    '--reporter', 'blob', '--outputFile.blob', path.join(dir, 'blob.json'),
    // The coverage is in the blob. Vitest empties the reports directory first, so not the one other groups write to.
    '--coverage.reporter', 'none', '--coverage.reportsDirectory', path.join(dir, 'coverage'),
    // The coverage of all groups is combined and held against the thresholds afterwards; one group never meets them
    ...['lines', 'functions', 'branches', 'statements'].flatMap((key) => [`--coverage.thresholds.${key}`, '0']),
    // Filters, which match any file whose path contains them: absolute paths only match that file
    ...files.map((f) => path.resolve(f)),
  ], { stdio: 'inherit' });
  fs.writeFileSync(path.join(dir, 'group.json'), JSON.stringify({
    files,
    expectedSeconds,
    actualSeconds: (Date.now() - start) / 1000,
  }));
  process.exitCode = result.status ?? 1;
}

function finish() {
  if (cdkTestWouldSkipVitest()) {
    return;
  }
  const ids = currentGroupIds();
  const groups = ids.map((id) => readJson(path.join(groupDir(id), 'group.json')));

  checkAllTestsRan(groups);
  mergeReports(ids);
  if (process.env[COLLECT_PROFILE_ENV]) {
    writeProfile(ids);
  } else {
    warnAboutSlowGroups(groups);
  }
}

/**
 * The plugin finds test files by itself. Make sure it found the same ones vitest would have.
 */
function checkAllTestsRan(groups) {
  const listed = vitest(['list', '--filesOnly', '--json'], { encoding: 'utf-8' });
  if (listed.status !== 0) {
    throw new Error(`vitest list failed: ${listed.stderr}`);
  }
  const expected = new Set(JSON.parse(listed.stdout).map((f) => path.relative(fs.realpathSync(process.cwd()), f.file)));
  const ran = new Set(groups.flatMap((g) => g.files));
  const missed = [...expected].filter((f) => !ran.has(f));
  const extra = [...ran].filter((f) => !expected.has(f));
  if (missed.length > 0 || extra.length > 0) {
    throw new Error([
      'The test groups do not contain the same tests as vitest would run by itself.',
      ...missed.map((f) => `  not in any group: ${f}`),
      ...extra.map((f) => `  not a vitest test: ${f}`),
      'Fix findTestFiles() in tools/@aws-cdk/nx-test-groups/plugin.js, or the include of this package.',
    ].join('\n'));
  }
}

/**
 * Make the coverage reports of all groups together, and check the thresholds
 */
function mergeReports(ids) {
  // The blobs of the current groups only: a previous run may have had more groups
  fs.rmSync(BLOBS_DIR, { recursive: true, force: true });
  fs.mkdirSync(BLOBS_DIR, { recursive: true });
  for (const id of ids) {
    fs.symlinkSync(path.resolve(groupDir(id), 'blob.json'), path.join(BLOBS_DIR, `${id}.json`));
  }
  // Not the reporters of the config: the groups did those already. 'dot' because the output of the groups is enough.
  const result = vitest(['run', '--merge-reports', BLOBS_DIR, '--reporter', 'dot'], { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error('vitest --merge-reports failed, see above');
  }
}

/**
 * Notice when the profile is out of date
 *
 * Machines differ in speed, so compare every group to the others in this run instead of to the clock.
 */
function warnAboutSlowGroups(groups) {
  const overshoot = (g) => g.actualSeconds / g.expectedSeconds;
  const typical = median(groups.map(overshoot));
  const slow = groups.filter((g) => g.files.length > 1 && overshoot(g) > OVERSHOOT_FACTOR * typical
    // Small groups are mostly vitest starting up
    && g.expectedSeconds > 10);
  if (slow.length > 0) {
    const message = `${slow.length} test group(s) of ${path.basename(process.cwd())} took over ${OVERSHOOT_FACTOR}x longer than expected.`
      + ` Run the tests with ${COLLECT_PROFILE_ENV}=1 and commit ${profileFile(process.cwd())}.`;
    console.warn(process.env.GITHUB_ACTIONS ? `::warning::${message}` : `WARNING: ${message}`);
  }
}

/**
 * Write down how long the test files took in this run, to make the groups from next time
 */
function writeProfile(ids) {
  const cwd = fs.realpathSync(process.cwd());
  // Loading the modules counts too: in aws-cdk-lib that is much of the time of a file
  const milliseconds = (f) => (f.prepareDuration ?? 0) + (f.environmentLoad ?? 0) + (f.setupDuration ?? 0) + (f.collectDuration ?? 0) + (f.result?.duration ?? 0);
  const seconds = Object.fromEntries(ids
    .flatMap(readBlobFiles)
    .map((f) => [path.relative(cwd, f.filepath), milliseconds(f) / 1000]));

  const medianSeconds = Number(median(Object.values(seconds)).toFixed(1));
  const slowFiles = Object.fromEntries(Object.entries(seconds)
    .filter(([_, s]) => s > SLOW_FACTOR * medianSeconds)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([file, s]) => [file, Math.round(s)]));
  const file = profileFile(process.cwd());
  fs.mkdirSync(path.dirname(path.join(REPO_ROOT, file)), { recursive: true });
  fs.writeFileSync(path.join(REPO_ROOT, file), JSON.stringify({ medianSeconds, slowFiles }, undefined, 2) + '\n');
  console.log(`${file}: median ${medianSeconds}s, ${Object.keys(slowFiles).length} slow files out of ${Object.keys(seconds).length}`);
}

const [command, ...args] = process.argv.slice(2);
const commands = { group, finish };
if (!commands[command]) {
  console.error(`Usage: ${path.basename(__filename)} ${Object.keys(commands).join('|')}`);
  process.exit(1);
}
try {
  commands[command](args);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
