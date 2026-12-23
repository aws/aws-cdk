const thisPackagesPackageJson = require(`${process.cwd()}/package.json`);
const setupFilesAfterEnv = [];
if ('aws-cdk-lib' in thisPackagesPackageJson.devDependencies ?? {}) {
  // If we depend on aws-cdk-lib, use the provided autoclean hook
  setupFilesAfterEnv.push('aws-cdk-lib/testhelpers/jest-autoclean');
  setupFilesAfterEnv.push('aws-cdk-lib/testhelpers/jest-global-app-testhook');
} else if (thisPackagesPackageJson.name === 'aws-cdk-lib') {
  // If we *ARE* aws-cdk-lib, use the hook in a slightly different way
  setupFilesAfterEnv.push('./testhelpers/jest-autoclean.ts');
  setupFilesAfterEnv.push('./testhelpers/jest-global-app-testhook.ts');
}

// Set context that will apply to all unit tests in this package.
process.env.CDK_CONTEXT_JSON = JSON.stringify({
  '@aws-cdk/core:strictCfnValidateErrors': true,
});

// In VSCode's debug terminal: disable coverage and subprocess spawning,
// so we can more easily attach the debugger to the subprocesses.
const isVsCodeDebugTerminal = process.env.NODE_OPTIONS?.includes('ms-vscode.js-debug') ?? false;

// Whether Nx is running the 'nxtest' target or one of its test groups (see tools/@aws-cdk/nx-test-groups)
const runByNxTest = (process.env.NX_TASK_TARGET_TARGET ?? '').startsWith('nxtest');

const jestJunitReporter = ['jest-junit', { suiteName: 'jest tests', outputDirectory: 'coverage', suiteNameTemplate: '{filepath}', classNameTemplate: '{classname}', titleTemplate: '{title}' }];

/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  // The preset deals with preferring TS over JS
  moduleFileExtensions: [
    // .ts first to prefer a ts over a js if present
    'ts',
    'js',
  ],
  testMatch: ['<rootDir>/test/**/?(*.)+(test).ts'],

  // Transform TypeScript using ts-jest. Use of this preset still requires the depending
  // package to depend on `ts-jest` directly.
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest'
    ],
  },
  // Jest is resource greedy so this shouldn't be more than 50%.
  // With 'nxtest', Nx already runs many tasks at a time, so every jest uses a single thread.
  maxWorkers: runByNxTest ? 1 : '50%',
  // Restart workers that grow past this between test files; V8 doesn't return the memory otherwise.
  // Not with a single thread: this setting makes jest start a worker even then.
  workerIdleMemoryLimit: runByNxTest ? undefined : '1GB',
  testEnvironment: 'node',
  coverageThreshold: {
    global: {
      branches: 80,
      statements: 80,
    },
  },
  collectCoverage: !isVsCodeDebugTerminal,
  coverageProvider: 'v8',

  // Not supported via config file :(
  // runInBand: isVsCodeDebugTerminal ? true : undefined,

  // A test group (see tools/@aws-cdk/nx-test-groups) only saves its coverage, the reports are made from all groups together.
  // The file is chosen here and not with --coverageDirectory, because every directory would get its own transform cache.
  coverageReporters: process.env.CDK_TEST_GROUP_COVERAGE_FILE ? [['json', { file: process.env.CDK_TEST_GROUP_COVERAGE_FILE }]] : [
    'text-summary', // for console summary
    'cobertura', // for codecov. see https://docs.codecov.com/docs/code-coverage-with-javascript
    'html' // for local deep dive
  ],
  coveragePathIgnorePatterns: ['\\.generated\\.[jt]s$', '<rootDir>/test/', '.warnings.jsii.js$', '/node_modules/', '/analytics-data-source/'],
  reporters: [
    // Must come before Jest's own CoverageReporter, which is added after all custom reporters
    require.resolve('./v8-coverage-compactor'),
    'default',
    // Failure annotations on the PR. Not grouped per test file, because nx
    // already groups each package's output and GitHub can't nest groups.
    ...(process.env.GITHUB_ACTIONS ? [['github-actions', { silent: true }]] : []),
    jestJunitReporter,
  ],

  setupFilesAfterEnv,
};
