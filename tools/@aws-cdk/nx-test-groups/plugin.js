// An Nx plugin that splits the jest tests of a package into groups, each its own Nx task.
//
// When Nx runs many tasks at a time, we don't want jest to start workers of its own on top
// of that. Instead every group is one single-threaded jest process, and Nx schedules them.
// A group holds about a minute of tests, so that the cost of starting jest (a few seconds)
// is spread over many test files.
//
// All of this is behind the `nxtest` target, which `build.sh` runs. The `test` script of a
// package is not involved: it runs all tests itself, with jest's own workers.
//
// See README.md in this directory.
const fs = require('fs');
const path = require('path');

/** How many seconds of tests we aim to put in a group */
const GROUP_SECONDS = 60;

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
  const ret = [];
  (function recurse(dir) {
    for (const entry of fs.readdirSync(path.join(packageDir, dir), { withFileTypes: true })) {
      const rel = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'cdk.out' && !entry.name.endsWith('.snapshot')) {
          recurse(rel);
        }
      } else if (/(^|\/)test\/.*\.test\.ts$/.test(rel) && !rel.endsWith('.d.ts')) {
        ret.push(rel);
      }
    }
  })('');
  return ret.sort();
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
 * Divide test files into groups of about GROUP_SECONDS each
 *
 * Longest file first, each into the first group that still has room for it. A file that
 * takes longer than GROUP_SECONDS gets a group to itself.
 */
function groupTests(files, profile) {
  const seconds = (file) => profile.slowFiles[file] ?? profile.medianSeconds;
  const groups = [];
  for (const file of [...files].sort((a, b) => seconds(b) - seconds(a) || a.localeCompare(b))) {
    let group = groups.find((g) => g.seconds + seconds(file) <= GROUP_SECONDS);
    if (!group) {
      group = { files: [], seconds: 0 };
      groups.push(group);
    }
    group.files.push(file);
    group.seconds += seconds(file);
  }
  return groups;
}

/**
 * The test groups of a package, empty if we don't split its tests
 */
function testGroups(packageDir) {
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
  return groupTests(findTestFiles(packageDir), readProfile(packageDir));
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

  const cached = {
    cache: true,
    inputs: ['default', '^default', '{workspaceRoot}/tools/@aws-cdk/nx-test-groups/*.js', `{workspaceRoot}/${profileFile(packageDir)}`],
  };
  const groups = testGroups(packageDir);
  if (groups.length === 0) {
    // Nothing to split: the 'test' script, under another name
    return {
      nxtest: { ...cached, executor: 'nx:run-script', options: { script: 'test' }, dependsOn: ['build'], outputs: ['{projectRoot}/coverage/**/*'] },
    };
  }

  const cli = `node ${path.relative(packageDir, CLI)}`;
  const targets = {};
  groups.forEach((group, i) => {
    targets[`nxtest--${i + 1}`] = {
      ...cached,
      command: `${cli} group ${i + 1} ${group.seconds.toFixed(1)} ${group.files.join(' ')}`,
      options: { cwd: root, env: script === 'cdk-test' ? CDK_TEST_ENV : {} },
      dependsOn: ['build'],
      outputs: [`{projectRoot}/coverage/groups/${i + 1}`],
    };
  });

  // After all groups: the things that need all of them (coverage), and everything the 'test' script does besides jest
  targets.nxtest = {
    ...cached,
    // Writes the profile if asked to, so don't use the result of a run that wasn't asked
    inputs: [...cached.inputs, { env: COLLECT_PROFILE_ENV }],
    command: script === 'cdk-test' ? `cdk-test --skip-jest && ${cli} finish` : `${cli} finish`,
    // No environment here: cdk-test sets its own, and a different one for the snapshot tests than for jest
    options: { cwd: root },
    dependsOn: ['build', 'nxtest--*'],
    outputs: ['{projectRoot}/coverage/**/*', '!{projectRoot}/coverage/groups/**/*'],
  };
  return targets;
}

// Only look at the packages of the yarn workspace, not at every package.json in the repository
const workspaces = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf-8')).workspaces.packages;

module.exports = {
  COLLECT_PROFILE_ENV,
  GROUP_SECONDS,
  REPO_ROOT,
  profileFile,
  groupTests,
  testGroups,
  createNodesV2: [`{${workspaces.join(',')}}/package.json`, (packageJsonFiles, _options, context) => packageJsonFiles
    .map((file) => [file, { projects: { [path.dirname(file)]: { targets: createTargets(file, context.workspaceRoot) } } }])],
};
