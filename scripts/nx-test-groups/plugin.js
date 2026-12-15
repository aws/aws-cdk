// An Nx plugin that splits the jest tests of a package into groups, each its own Nx task.
//
// When Nx runs many tasks at a time, we don't want jest to start workers of its own on top
// of that. Instead every group is one single-threaded jest process, and Nx schedules them.
// A group holds about 30 seconds of tests, so that the cost of starting jest (a few seconds)
// is spread over many test files.
//
// Running `yarn test` or `jest` by hand does not involve Nx, and uses jest's own workers.
//
// See README.md in this directory.
const fs = require('fs');
const path = require('path');

/** How many seconds of tests we aim to put in a group */
const GROUP_SECONDS = 30;

/** What we assume a test file takes in a package that has no profile yet */
const DEFAULT_MEDIAN_SECONDS = 3;

const PROFILE_FILE = 'test-profile.json';
const CLI = path.join(__dirname, 'cli.js');

/**
 * Environment that `cdk-test` runs jest with (see cdk-test.ts in cdk-build-tools)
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
 * Read the timing profile of a package, written by `cli.js profile`
 *
 * It holds the median run time of a test file, and the run time of every file that takes a
 * lot longer than that. Any file not in there is assumed to take the median.
 */
function readProfile(packageDir) {
  const file = path.join(packageDir, PROFILE_FILE);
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
  // We need to know what the 'test' script does, to be able to do the same thing in pieces.
  // Both of these run 'cli.js test', which finishes up after the groups instead of running jest again.
  const script = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf-8')).scripts?.test ?? '';
  if (!(script === 'cdk-test' || script.endsWith('nx-test-groups/cli.js test'))) {
    return [];
  }
  // The groups rely on the jest config of cdk-build-tools to save their coverage
  const jestConfig = path.join(packageDir, 'jest.config.js');
  if (!fs.existsSync(jestConfig) || !fs.readFileSync(jestConfig, 'utf-8').includes('cdk-build-tools/config/jest.config')) {
    return [];
  }
  return groupTests(findTestFiles(packageDir), readProfile(packageDir));
}

function createTargets(packageJsonFile, workspaceRoot) {
  const root = path.dirname(packageJsonFile);
  const script = JSON.parse(fs.readFileSync(path.join(workspaceRoot, packageJsonFile), 'utf-8')).scripts?.test;

  // The 'test' target of the package depends on all of these, see targetDefaults in nx.json
  const targets = {};
  testGroups(path.join(workspaceRoot, root)).forEach((group, i) => {
    targets[`test--${i + 1}`] = {
      command: `node ${CLI} group ${i + 1} ${group.seconds.toFixed(1)} ${group.files.join(' ')}`,
      options: { cwd: root, env: script === 'cdk-test' ? CDK_TEST_ENV : {} },
      cache: true,
      dependsOn: ['build'],
      inputs: ['default', '^default', '{workspaceRoot}/scripts/nx-test-groups/*.js'],
      outputs: [`{projectRoot}/coverage/groups/${i + 1}`],
    };
  });
  return targets;
}

// Only look at the packages of the yarn workspace, not at every package.json in the repository
const workspaces = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf-8')).workspaces.packages;

module.exports = {
  GROUP_SECONDS,
  PROFILE_FILE,
  groupTests,
  testGroups,
  createNodesV2: [`{${workspaces.join(',')}}/package.json`, (packageJsonFiles, _options, context) => packageJsonFiles
    .map((file) => [file, { projects: { [path.dirname(file)]: { targets: createTargets(file, context.workspaceRoot) } } }])],
};
