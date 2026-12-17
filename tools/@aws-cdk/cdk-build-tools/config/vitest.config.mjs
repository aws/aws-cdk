import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mergeConfig } from 'vitest/config';
import { jestCompat } from './vitest-jest-compat.mjs';

// To override parts of this configuration: `export default mergeConfig(baseConfig, { test: { ... } })`
export { mergeConfig };

const thisPackagesPackageJson = JSON.parse(readFileSync(`${process.cwd()}/package.json`, 'utf-8'));

// Our tests are written against the Jest API
const setupFiles = [fileURLToPath(new URL('./vitest-jest-compat.setup.mjs', import.meta.url))];
if ('aws-cdk-lib' in (thisPackagesPackageJson.devDependencies ?? {})) {
  // If we depend on aws-cdk-lib, use the provided autoclean hook
  setupFiles.push('aws-cdk-lib/testhelpers/jest-autoclean');
  setupFiles.push('aws-cdk-lib/testhelpers/jest-global-app-testhook');
} else if (thisPackagesPackageJson.name === 'aws-cdk-lib') {
  // If we *ARE* aws-cdk-lib, use the hook in a slightly different way
  setupFiles.push('./testhelpers/jest-autoclean.ts');
  setupFiles.push('./testhelpers/jest-global-app-testhook.ts');
}

/**
 * Make the matchers of 'aws-sdk-client-mock-jest' register themselves with Vitest's `expect` instead of Jest's
 *
 * (The package has a Vitest flavor as well, but that requires a different version of 'chalk' than we have)
 */
function awsSdkClientMockJestAliases() {
  try {
    const commonJsEntryPoint = createRequire(import.meta.url).resolve('aws-sdk-client-mock-jest');
    return [
      { find: /^aws-sdk-client-mock-jest$/, replacement: commonJsEntryPoint.replace('/dist/cjs/', '/dist/es/') },
      { find: /^expect$/, replacement: 'vitest' },
    ];
  } catch {
    // Not installed, so not used
    return [];
  }
}

// In VSCode's debug terminal: disable coverage, so we can more easily attach the debugger.
const isVsCodeDebugTerminal = process.env.NODE_OPTIONS?.includes('ms-vscode.js-debug') ?? false;

// Whether Nx is running the 'nxtest' target or one of its test groups (see tools/@aws-cdk/nx-test-groups)
const runByNxTest = (process.env.NX_TASK_TARGET_TARGET ?? '').startsWith('nxtest');

/** @type {import('vitest/config').ViteUserConfig} */
export default {
  // TypeScript is compiled by this plugin, not by Vite
  plugins: [jestCompat()],
  oxc: false,

  resolve: {
    // .ts first to prefer a ts over a js if present
    extensions: ['.ts', '.js', '.json'],
    alias: awsSdkClientMockJestAliases(),
  },

  test: {
    globals: true,
    include: ['test/**/*.test.ts'],
    setupFiles,

    // Run this package through Vite, so that the aliases above apply to it
    server: { deps: { inline: [/aws-sdk-client-mock-jest/] } },

    // Set context that will apply to all unit tests in this package.
    env: {
      CDK_CONTEXT_JSON: JSON.stringify({
        '@aws-cdk/core:strictCfnValidateErrors': true,
      }),
    },

    // Jest never fails a synchronous test for taking too long, Vitest does. Be generous: synthesizing
    // a big app can take a while, especially on a busy build machine.
    testTimeout: 300_000,
    hookTimeout: 300_000,

    // Testing is resource greedy so this shouldn't be more than 50%.
    // With 'nxtest', Nx already runs many tasks at a time, so every vitest uses a single thread.
    maxWorkers: runByNxTest ? 1 : '50%',

    // Run 'afterEach' hooks in the order they were defined, like Jest does
    sequence: { hooks: 'list' },

    // Keep transformed files on disk between runs, in `node_modules/.experimental-vitest-cache` at the root of the repository
    experimental: { fsModuleCache: true },

    coverage: {
      enabled: !isVsCodeDebugTerminal,
      provider: 'v8',
      // Like Jest did, and codecov wants to know
      reportOnFailure: true,
      thresholds: {
        branches: 80,
        statements: 80,
      },
      reporter: [
        'text-summary', // for console summary
        'cobertura', // for codecov. see https://docs.codecov.com/docs/code-coverage-with-javascript
        'html', // for local deep dive
      ],
      exclude: ['**/*.generated.{js,ts}', 'test/**', '**/*.warnings.jsii.js', '**/node_modules/**', '**/analytics-data-source/**'],
    },

    reporters: [
      'default',
      // Failure annotations on the PR.
      ...(process.env.GITHUB_ACTIONS ? ['github-actions'] : []),
      ['junit', { suiteName: 'jest tests' }],
    ],
    outputFile: { junit: 'coverage/junit.xml' },
  },
};
