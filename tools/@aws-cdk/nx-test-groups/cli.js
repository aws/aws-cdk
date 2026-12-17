#!/usr/bin/env node
// The commands behind the Nx targets that plugin.js creates. Run from a package directory.
//
//   cli.js group <id>                                     Run one group of tests
//   cli.js finish                                         Finish up after all groups have run
//   cli.js lint-group <id>                                Lint one group of files
//   cli.js integ-group <id>                               Run one group of snapshot tests
const child_process = require('child_process');
const fs = require('fs');
const { createRequire } = require('module');
const path = require('path');
const { COLLECT_PROFILE_ENV, REPO_ROOT, profileFile, testGroups, lintGroups, integTestGroups } = require('./plugin');

// A file ends up in the profile if it takes more than this many times the median
const SLOW_FACTOR = 3;

// A group that takes this many times longer than expected, compared to the other groups, has a slow file we don't know about
const OVERSHOOT_FACTOR = 2;

// Resolve jest and friends as the package would, not as this script would
const packageRequire = createRequire(path.join(process.cwd(), 'package.json'));
const groupDir = (id) => path.join('coverage', 'groups', `${id}`);
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf-8'));

// Not the directories that are there: a previous run may have had more groups
function currentGroupIds() {
  return testGroups(process.cwd()).map((_, i) => i + 1);
}

function jest(args, options) {
  return child_process.spawnSync(process.execPath, [packageRequire.resolve('jest/bin/jest'), ...args], options);
}

function median(xs) {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * cdk-test only runs jest if the package compiles its tests, and some packages have tests that don't even compile
 *
 * We can't know that when the groups are made, which is before the build.
 */
function cdkTestWouldSkipJest() {
  return readJson('package.json').scripts.test === 'cdk-test'
    && !(fs.existsSync('test') && fs.readdirSync('test', { recursive: true }).some((f) => f.endsWith('.test.js')));
}

function group([id]) {
  if (cdkTestWouldSkipJest()) {
    console.log('Not running jest: this package has no compiled tests');
    return;
  }
  const { files, seconds: expectedSeconds } = testGroups(process.cwd())[id - 1];

  const dir = groupDir(id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const start = Date.now();
  const result = jest([
    '--runInBand',
    // The coverage of all groups is combined and held against the thresholds afterwards; one group never meets them
    '--coverageThreshold', '{}',
    '--json', '--outputFile', path.join(dir, 'results.json'),
    '--runTestsByPath', ...files,
  ], {
    stdio: 'inherit',
    env: {
      ...process.env,
      JEST_JUNIT_OUTPUT_DIR: dir,
      // Picked up by the jest config of cdk-build-tools, relative to the coverage directory
      CDK_TEST_GROUP_COVERAGE_FILE: path.join('groups', `${id}`, 'coverage-final.json'),
    },
  });
  fs.writeFileSync(path.join(dir, 'group.json'), JSON.stringify({
    files,
    expectedSeconds,
    actualSeconds: (Date.now() - start) / 1000,
  }));
  process.exitCode = result.status ?? 1;
}

function finish() {
  if (cdkTestWouldSkipJest()) {
    return;
  }
  const ids = currentGroupIds();
  const groups = ids.map((id) => readJson(path.join(groupDir(id), 'group.json')));

  checkAllTestsRan(groups);
  combineCoverage(ids);
  if (process.env[COLLECT_PROFILE_ENV]) {
    writeProfile(ids);
  } else {
    warnAboutSlowGroups(groups);
  }
}

/**
 * The plugin finds test files by itself. Make sure it found the same ones jest would have.
 */
function checkAllTestsRan(groups) {
  const listed = jest(['--listTests', '--json'], { encoding: 'utf-8' });
  if (listed.status !== 0) {
    throw new Error(`jest --listTests failed: ${listed.stderr}`);
  }
  const expected = new Set(JSON.parse(listed.stdout).map((f) => path.relative(fs.realpathSync(process.cwd()), f)));
  const ran = new Set(groups.flatMap((g) => g.files));
  const missed = [...expected].filter((f) => !ran.has(f));
  const extra = [...ran].filter((f) => !expected.has(f));
  if (missed.length > 0 || extra.length > 0) {
    throw new Error([
      'The test groups do not contain the same tests as jest would run by itself.',
      ...missed.map((f) => `  not in any group: ${f}`),
      ...extra.map((f) => `  not a jest test: ${f}`),
      'Fix findTestFiles() in tools/@aws-cdk/nx-test-groups/plugin.js, or the testMatch of this package.',
    ].join('\n'));
  }
}

/**
 * Do with the coverage of all groups what jest does at the end of a normal run: write the reports, check the thresholds
 */
function combineCoverage(ids) {
  const coverageFiles = ids.map((id) => path.join(groupDir(id), 'coverage-final.json')).filter((f) => fs.existsSync(f));
  if (coverageFiles.length === 0) {
    return; // This package doesn't collect coverage
  }
  const jestRequire = createRequire(packageRequire.resolve('@jest/reporters'));
  const coverageMap = jestRequire('istanbul-lib-coverage').createCoverageMap({});
  for (const file of coverageFiles) {
    coverageMap.merge(readJson(file));
  }

  const config = JSON.parse(jest(['--showConfig'], { encoding: 'utf-8' }).stdout).globalConfig;
  const context = jestRequire('istanbul-lib-report').createContext({ dir: config.coverageDirectory, coverageMap });
  for (const reporter of config.coverageReporters) {
    const [name, options] = Array.isArray(reporter) ? reporter : [reporter, {}];
    jestRequire('istanbul-reports').create(name, options).execute(context);
  }

  const { global: thresholds, ...others } = config.coverageThreshold ?? {};
  if (Object.keys(others).length > 0 || Object.values(thresholds ?? {}).some((t) => t < 0)) {
    throw new Error('Only positive global coverage thresholds are supported with test groups, add the others to tools/@aws-cdk/nx-test-groups/cli.js');
  }
  const summary = coverageMap.getCoverageSummary();
  const failures = Object.entries(thresholds ?? {})
    .filter(([key, threshold]) => summary[key].pct < threshold)
    .map(([key, threshold]) => `Jest: "global" coverage threshold for ${key} (${threshold}%) not met: ${summary[key].pct}%`);
  if (failures.length > 0) {
    throw new Error(failures.join('\n'));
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
    // Small groups are mostly jest starting up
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
    .flatMap((id) => readJson(path.join(groupDir(id), 'results.json')).testResults)
    .map((t) => [path.relative(cwd, t.name), (t.endTime - t.startTime) / 1000]));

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

function integGroup([id]) {
  const groups = integTestGroups(process.cwd());
  const integRunnerPj = packageRequire.resolve('@aws-cdk/integ-runner/package.json');
  const integRunner = path.resolve(path.dirname(integRunnerPj), readJson(integRunnerPj).bin);
  // What cdk-test runs integ-runner with
  const env = { ...process.env, CDK_DISABLE_STACK_TRACE: '1' };

  // Only once per package: the plugin finds the snapshot tests by itself. Make sure it found the same ones integ-runner would have.
  if (id === '1') {
    const listed = child_process.spawnSync(process.execPath, [integRunner, '--list'], { encoding: 'utf-8', env });
    if (listed.status !== 0) {
      throw new Error(`integ-runner --list failed: ${listed.stderr}`);
    }
    const expected = new Set(listed.stdout.split('\n').filter((f) => f).map((f) => path.posix.join('test', f)));
    const grouped = new Set(groups.flat());
    const missed = [...expected].filter((f) => !grouped.has(f));
    if (missed.length > 0) {
      throw new Error([
        'The snapshot test groups do not contain all tests integ-runner would run by itself.',
        ...missed.map((f) => `  not in any group: ${f}`),
        'Fix findIntegTestFiles() in tools/@aws-cdk/nx-test-groups/plugin.js.',
      ].join('\n'));
    }
  }

  // One test at a time: Nx runs many groups at the same time already. --strict fails for a test in the group that integ-runner doesn't know.
  const result = child_process.spawnSync(process.execPath, [integRunner, '--max-workers', '1', '--strict', ...groups[id - 1]], { stdio: 'inherit', env });
  process.exitCode = result.status ?? 1;
}

const [command, ...args] = process.argv.slice(2);
const commands = { group, finish, 'lint-group': lintGroup, 'integ-group': integGroup };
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
