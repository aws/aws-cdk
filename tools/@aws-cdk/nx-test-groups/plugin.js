// An Nx plugin that splits the jest tests of a package into groups, each its own Nx task.
//
// When Nx runs many tasks at a time, we don't want jest to start workers of its own on top
// of that. Instead every group is one single-threaded jest process, and Nx schedules them.
// A group holds 12 test files on average, so that the cost of starting jest (a few seconds)
// is spread over many test files.
//
// All of this is behind the `nxtest` target, which `build.sh` runs. The `test` script of a
// package is not involved: it runs all tests itself, with jest's own workers.
//
// The same goes for eslint and the `nxlint` target: big packages get their files linted in
// groups, and the rest of the `lint` script (pkglint, awslint, ...) runs next to them.
//
// See README.md in this directory.
const fs = require('fs');
const path = require('path');

/**
 * How many test files go into a group, on average. For aws-cdk-lib that makes groups of about 30 seconds.
 *
 * The number of groups only depends on the number of test files, not on how long they take.
 * Nx would otherwise build a package again whenever its profile changes, since that changes its targets.
 */
const FILES_PER_GROUP = 12;

/**
 * How many files go into a lint group.
 *
 * eslint with type information takes ~10s and ~3GB to start, after that a file takes ~25ms.
 * For aws-cdk-lib this makes groups of about 20 seconds.
 */
const FILES_PER_LINT_GROUP = 500;

/**
 * How many snapshot tests go into a group. integ-runner takes ~2s to start, after that a test takes ~1s.
 */
const FILES_PER_INTEG_GROUP = 24;

/** What we assume a test file takes in a package that has no profile yet */
const DEFAULT_MEDIAN_SECONDS = 3;

/** Where the profiles are, relative to the root of the repository. Not in the packages: they are not part of them. */
const PROFILE_DIR = 'scripts/test-profiles';

/** Run 'nxtest' with this set to write the profile of a package from that run */
const COLLECT_PROFILE_ENV = 'CDK_COLLECT_TEST_PROFILE';
const CLI = path.join(__dirname, 'cli.js');
const REPO_ROOT = path.join(__dirname, '..', '..', '..');

/**
 * Environment that `cdk-test` runs jest with, and only jest (see cdk-test.ts in cdk-build-tools)
 */
const CDK_TEST_ENV = { CDK_DISABLE_STACK_TRACE: '1', JSII_DEPRECATED: 'fail' };

/**
 * Find the unit test files of a package, as paths relative to the package directory
 *
 * `cli.js finish` checks this against what jest itself would run, so that a difference
 * between this and a package's `testMatch` fails the build instead of skipping tests.
 */
function findTestFiles(packageDir) {
  return findFiles(packageDir, (rel) => /(^|\/)test\/.*\.test\.ts$/.test(rel) && !rel.endsWith('.d.ts'));
}

/**
 * Find the files of a package that eslint lints, as paths relative to the package directory
 *
 * The ones that the eslint config ignores are skipped by eslint itself. `.js` files are not
 * here: our eslint config ignores them all, and there are many of them.
 */
function findLintFiles(packageDir) {
  return findFiles(packageDir, (rel) => /\.([mc]?ts|tsx|[mc]js)$/.test(rel) && !/\.d\.[mc]?ts$/.test(rel));
}

function findFiles(packageDir, include) {
  const ret = [];
  (function recurse(dir) {
    let entries;
    try {
      entries = fs.readdirSync(path.join(packageDir, dir), { withFileTypes: true });
    } catch (e) {
      // Groups look for the test files while other groups are running tests, which make and remove directories
      if (e.code === 'ENOENT') {
        return;
      }
      throw e;
    }
    for (const entry of entries) {
      const rel = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'cdk.out' && !entry.name.endsWith('.snapshot')) {
          recurse(rel);
        }
      } else if (include(rel)) {
        ret.push(rel);
      }
    }
  })('');
  return ret.sort();
}

/**
 * Find the snapshot tests that `cdk-test` would run in this package, from the sources: this runs before the build
 */
function findIntegTestFiles(packageDir) {
  return findFiles(path.join(packageDir, 'test'), (rel) => /(^|\/)integ\.[^/]*\.ts$/.test(rel) && !rel.endsWith('.d.ts'))
    .map((rel) => path.posix.join('test', rel));
}

/**
 * The snapshot test groups of a package, as the directories every group runs integ-runner in. Empty if `cdk-test` runs no snapshot tests.
 *
 * integ-runner looks at every file under the directory it runs in, while the tests of other groups make and remove
 * directories there. So a group gets whole directories under `test/`, or all of `test/` if there are tests in it directly.
 *
 * There is no profile for these: a snapshot test takes about a second, and they don't differ much.
 */
function integTestGroups(packageDir) {
  const packageJson = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf-8'));
  if (packageJson.scripts?.test !== 'cdk-test' || packageJson.name === '@aws-cdk/integ-runner') {
    return [];
  }
  const files = findIntegTestFiles(packageDir);
  const testsInRoot = files.some((f) => f.split('/').length === 2);
  const testsPerDir = {};
  for (const file of files) {
    const dir = testsInRoot ? 'test' : file.split('/').slice(0, 2).join('/');
    testsPerDir[dir] = (testsPerDir[dir] ?? 0) + 1;
  }
  const count = Math.min(Object.keys(testsPerDir).length, Math.ceil(files.length / FILES_PER_INTEG_GROUP));
  return groupTests(Object.keys(testsPerDir), { medianSeconds: 0, slowFiles: testsPerDir }, count).map((g) => g.files);
}

/**
 * The profile of a package, relative to the root of the repository: named after the package, `@aws-cdk/foo` is `aws-cdk-foo.json`
 */
function profileFile(packageDir) {
  const name = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf-8')).name;
  return path.posix.join(PROFILE_DIR, `${name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}.json`);
}

/**
 * Read the timing profile of a package, written by 'nxtest' when run with CDK_COLLECT_TEST_PROFILE=1
 *
 * It holds the median run time of a test file, and the run time of every file that takes a
 * lot longer than that. Any file not in there is assumed to take the median.
 */
function readProfile(packageDir) {
  const file = path.join(REPO_ROOT, profileFile(packageDir));
  return fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, 'utf-8'))
    : { medianSeconds: DEFAULT_MEDIAN_SECONDS, slowFiles: {} };
}

/**
 * Divide test files over a number of groups that take about equally long
 *
 * Longest file first, each into the group that has the least to do so far. A file that
 * takes very long ends up in a group (nearly) by itself.
 */
function groupTests(files, profile, count) {
  const seconds = (file) => profile.slowFiles[file] ?? profile.medianSeconds;
  const groups = Array.from({ length: count }, () => ({ files: [], seconds: 0 }));
  for (const file of [...files].sort((a, b) => seconds(b) - seconds(a) || a.localeCompare(b))) {
    const group = groups.reduce((least, g) => (g.seconds < least.seconds ? g : least));
    group.files.push(file);
    group.seconds += seconds(file);
  }
  return groups;
}

/**
 * The test files of a package that we run in groups, empty if we don't split its tests
 */
function groupedTestFiles(packageDir) {
  // We need to know what the 'test' script does, to be able to do the same thing in pieces
  const script = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf-8')).scripts?.test;
  if (script !== 'jest' && script !== 'cdk-test') {
    return [];
  }
  // The groups rely on the jest config of cdk-build-tools to save their coverage
  const jestConfig = path.join(packageDir, 'jest.config.js');
  if (!fs.existsSync(jestConfig) || !fs.readFileSync(jestConfig, 'utf-8').includes('cdk-build-tools/config/jest.config')) {
    return [];
  }
  return findTestFiles(packageDir);
}

/**
 * The test groups of a package as they are right now, empty if we don't split its tests
 *
 * Which files are in which group depends on the profile. That is decided when a group runs, and
 * not written into the Nx targets: Nx would build the package again whenever its targets change.
 */
function testGroups(packageDir) {
  const files = groupedTestFiles(packageDir);
  return groupTests(files, readProfile(packageDir), Math.ceil(files.length / FILES_PER_GROUP));
}

/**
 * The 'nxtest' target of a package: its tests, the way Nx should run them
 *
 * `build.sh` runs this instead of 'test'. The 'test' script is untouched, and always runs all tests itself.
 */
function createTargets(packageJsonFile, workspaceRoot) {
  const root = path.dirname(packageJsonFile);
  const packageDir = path.join(workspaceRoot, root);
  const script = JSON.parse(fs.readFileSync(path.join(workspaceRoot, packageJsonFile), 'utf-8')).scripts?.test;
  if (!script) {
    return {};
  }

  const cached = { cache: true, inputs: ['default', '^default', '{workspaceRoot}/tools/@aws-cdk/nx-test-groups/*.js'] };
  const groupCount = Math.ceil(groupedTestFiles(packageDir).length / FILES_PER_GROUP);

  // The snapshot tests of cdk-test get tasks of their own, so that they run at the same time as jest, in groups like jest
  const integGroupCount = integTestGroups(packageDir).length;
  const cli = `node ${path.relative(packageDir, CLI)}`;
  const integTargets = integGroupCount > 0 ? {} : undefined;
  for (let id = 1; id <= integGroupCount; id++) {
    integTargets[`nxtest--integ-${id}`] = {
      ...cached,
      command: `${cli} integ-group ${id}`,
      options: { cwd: root },
      dependsOn: ['build'],
    };
  }

  if (groupCount <= 1) {
    // Nothing to split: the 'test' script, under another name.
    // Jest still uses a single thread, the jest config of cdk-build-tools looks at the name of the target.
    const unitTests = {
      ...cached,
      // Not 'nx:run-script': that passes leftover arguments of the nx command line on to the script,
      // and `jest run-many` finds no tests
      command: integTargets ? 'yarn test --skip-integ' : 'yarn test',
      options: { cwd: root, forwardAllArgs: false },
      dependsOn: ['build'],
      outputs: ['{projectRoot}/coverage/**/*'],
    };
    if (!integTargets) {
      return { nxtest: unitTests };
    }
    // The unit tests get a task of their own, so that they run at the same time as the snapshot tests
    return {
      ...integTargets,
      'nxtest--1': unitTests,
      nxtest: { executor: 'nx:noop', dependsOn: ['nxtest--*'] },
    };
  }

  // The profile decides which files are in which group, so results from before a new profile can't be combined with
  // results from after. It is an input of the test targets only: the build of the package doesn't depend on it.
  cached.inputs.push(`{workspaceRoot}/${profileFile(packageDir)}`);

  const targets = { ...integTargets };
  for (let id = 1; id <= groupCount; id++) {
    targets[`nxtest--${id}`] = {
      ...cached,
      command: `${cli} group ${id}`,
      options: { cwd: root, env: script === 'cdk-test' ? CDK_TEST_ENV : {} },
      dependsOn: ['build'],
      outputs: [`{projectRoot}/coverage/groups/${id}`],
    };
  }

  // After all groups: the things that need all of them (coverage), and everything the 'test' script does besides jest
  targets.nxtest = {
    ...cached,
    // Writes the profile if asked to, so don't use the result of a run that wasn't asked
    inputs: [...cached.inputs, { env: COLLECT_PROFILE_ENV }],
    command: script === 'cdk-test' && !integTargets ? `cdk-test --skip-jest && ${cli} finish` : `${cli} finish`,
    // No environment here: cdk-test sets its own, and a different one for the snapshot tests than for jest
    options: { cwd: root },
    dependsOn: ['build', 'nxtest--*'],
    outputs: ['{projectRoot}/coverage/**/*', '!{projectRoot}/coverage/groups/**/*'],
  };
  return targets;
}

/**
 * The lint groups of a package as they are right now, empty if we don't split its linting
 *
 * Neighbouring files go together: they share most of their types, which eslint then only has to check once.
 */
function lintGroups(packageDir) {
  const packageJson = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf-8'));
  // We need to know what the 'lint' script does, to be able to do the same thing in pieces
  if (!/(^|\s)cdk-lint$/.test(packageJson.scripts?.lint ?? '') || packageJson['cdk-build']?.eslint?.disable) {
    return [];
  }
  const files = findLintFiles(packageDir);
  const count = Math.ceil(files.length / FILES_PER_LINT_GROUP);
  return Array.from({ length: count }, (_, i) => files.slice(Math.floor(i * files.length / count), Math.floor((i + 1) * files.length / count)));
}

/**
 * The 'nxlint' target of a package: its 'lint' script, the way Nx should run it
 *
 * `build.sh` runs this instead of 'lint'. The 'lint' script is untouched, and always does everything itself.
 */
function createLintTargets(packageJsonFile, workspaceRoot) {
  const root = path.dirname(packageJsonFile);
  const packageDir = path.join(workspaceRoot, root);
  if (!JSON.parse(fs.readFileSync(path.join(workspaceRoot, packageJsonFile), 'utf-8')).scripts?.lint) {
    return {};
  }

  const cached = { cache: true, inputs: ['default', '^default', '{workspaceRoot}/tools/@aws-cdk/nx-test-groups/*.js'], dependsOn: ['build'] };
  // Not 'nx:run-script', see the 'nxtest' target above
  const lintScript = (args) => ({ ...cached, command: `yarn lint${args}`, options: { cwd: root, forwardAllArgs: false } });

  const groupCount = lintGroups(packageDir).length;
  if (groupCount <= 1) {
    return { nxlint: lintScript('') };
  }

  const cli = `node ${path.relative(packageDir, CLI)}`;
  const targets = {};
  for (let id = 1; id <= groupCount; id++) {
    targets[`nxlint--${id}`] = { ...cached, command: `${cli} lint-group ${id}`, options: { cwd: root } };
  }
  // Everything the 'lint' script does besides eslint, at the same time as the groups
  targets['nxlint--others'] = lintScript(' --skip-eslint');
  targets.nxlint = { executor: 'nx:noop', dependsOn: ['nxlint--*'] };
  return targets;
}

// Only look at the packages of the yarn workspace, not at every package.json in the repository
const workspaces = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf-8')).workspaces.packages;

module.exports = {
  COLLECT_PROFILE_ENV,
  REPO_ROOT,
  profileFile,
  groupTests,
  testGroups,
  lintGroups,
  integTestGroups,
  createNodesV2: [`{${workspaces.join(',')}}/package.json`, (packageJsonFiles, _options, context) => packageJsonFiles
    .map((file) => [file, { projects: { [path.dirname(file)]: { targets: {
      ...createTargets(file, context.workspaceRoot),
      ...createLintTargets(file, context.workspaceRoot),
    } } } }])],
};
