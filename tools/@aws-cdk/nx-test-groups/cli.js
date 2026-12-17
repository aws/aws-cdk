#!/usr/bin/env node
// The commands behind the Nx targets that plugin.js creates. Run from a package directory.
//
//   cli.js group <id>                                     Run one group of tests
//   cli.js finish                                         Finish up after all groups have run
//   cli.js lint-group <id>                                Lint one group of files
const child_process = require('child_process');
const fs = require('fs');
const os = require('os');
const { createRequire } = require('module');
const path = require('path');
const { COLLECT_PROFILE_ENV, REPO_ROOT, profileFile, testGroups, lintGroups } = require('./plugin');

// A file ends up in the profile if it takes more than this many times the median
const SLOW_FACTOR = 3;

// A group that takes this many times longer than expected, compared to the other groups, has a slow file we don't know about
const OVERSHOOT_FACTOR = 2;

// Resolve vitest as the package would, not as this script would
const packageRequire = createRequire(path.join(process.cwd(), 'package.json'));
const groupDir = (id) => path.join('coverage', 'groups', `${id}`);
const TIMINGS_REPORTER = path.join(__dirname, 'timings-reporter.mjs');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf-8'));

// Not the directories that are there: a previous run may have had more groups
function currentGroupIds() {
  return testGroups(process.cwd()).map((_, i) => i + 1);
}

function vitest(args, options) {
  // The executable itself is not exported by the package
  const bin = path.join(path.dirname(packageRequire.resolve('vitest/package.json')), 'vitest.mjs');
  return child_process.spawnSync(process.execPath, [bin, ...args], options);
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
    '--maxWorkers=1',
    // The blob holds the results and coverage of this group, 'finish' combines them into the reports of the package
    '--reporter=default', '--reporter=blob', `--outputFile.blob=${path.join(dir, 'blob.json')}`,
    '--reporter=junit', `--outputFile.junit=${path.join(dir, 'junit.xml')}`,
    `--reporter=${TIMINGS_REPORTER}`,
    ...(process.env.GITHUB_ACTIONS ? ['--reporter=github-actions'] : []),
    // Not in the coverage directory of the package: every group would remove that at the start.
    // The coverage of all groups is combined and held against the thresholds afterwards; one group never meets them.
    `--coverage.reportsDirectory=${path.join(dir, 'coverage')}`, '--coverage.reporter=json',
    ...['statements', 'branches', 'functions', 'lines'].map((key) => `--coverage.thresholds.${key}=0`),
    // Absolute paths: vitest takes any other path as a part of a file name, which other files can contain too
    ...files.map((f) => path.resolve(f)),
  ], {
    stdio: 'inherit',
    env: { ...process.env, CDK_TEST_GROUP_TIMINGS_FILE: path.join(dir, 'timings.json') },
  });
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
  const listFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-test-groups-')), 'list.json');
  const listed = vitest(['list', '--filesOnly', `--json=${listFile}`], { encoding: 'utf-8' });
  if (listed.status !== 0) {
    throw new Error(`vitest list failed: ${listed.stderr}`);
  }
  const expected = new Set(readJson(listFile).map((f) => path.relative(fs.realpathSync(process.cwd()), f.file)));
  const ran = new Set(groups.flatMap((g) => g.files));
  const missed = [...expected].filter((f) => !ran.has(f));
  const extra = [...ran].filter((f) => !expected.has(f));
  if (missed.length > 0 || extra.length > 0) {
    throw new Error([
      'The test groups do not contain the same tests as vitest would run by itself.',
      ...missed.map((f) => `  not in any group: ${f}`),
      ...extra.map((f) => `  not a vitest test: ${f}`),
      'Fix findTestFiles() in tools/@aws-cdk/nx-test-groups/plugin.js, or the test.include of this package.',
    ].join('\n'));
  }
}

/**
 * Do with the results of all groups what vitest does at the end of a normal run: write the reports, check the thresholds
 */
function mergeReports(ids) {
  // vitest reads all files in one directory
  const blobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-test-groups-'));
  for (const id of ids) {
    fs.copyFileSync(path.join(groupDir(id), 'blob.json'), path.join(blobDir, `blob-${id}.json`));
  }
  const result = vitest([
    `--merge-reports=${blobDir}`,
    // The groups have shown the results and written junit.xml already
    '--reporter=dot',
    // Don't remove the coverage directory: the groups are in there
    '--coverage.clean=false',
  ], { stdio: 'inherit' });
  fs.rmSync(blobDir, { recursive: true, force: true });
  if (result.status !== 0) {
    throw new Error('vitest --merge-reports failed');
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
  const seconds = Object.fromEntries(ids
    .flatMap((id) => Object.entries(readJson(path.join(groupDir(id), 'timings.json'))))
    .map(([file, s]) => [path.relative(cwd, file), s]));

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

function lintGroup([id]) {
  const files = lintGroups(process.cwd())[id - 1];
  const eslintPj = packageRequire.resolve('eslint/package.json');
  const eslint = path.resolve(path.dirname(eslintPj), readJson(eslintPj).bin.eslint);
  const result = child_process.spawnSync(process.execPath, [eslint, '--no-warn-ignored', '--', ...files], {
    stdio: 'inherit',
    // What cdk-lint runs eslint with
    env: { ...process.env, ...readJson('package.json')['cdk-build']?.env },
  });
  process.exitCode = result.status ?? 1;
}

const [command, ...args] = process.argv.slice(2);
const commands = { group, finish, 'lint-group': lintGroup };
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
