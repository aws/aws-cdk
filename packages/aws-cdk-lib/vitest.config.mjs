import baseConfig, { mergeConfig } from '@aws-cdk/cdk-build-tools/config/vitest.config.mjs';

export default mergeConfig(baseConfig, {
  test: {
    // Different than usual
    include: ['**/test/**/*.test.ts'],

    // Only show output of failing tests
    silent: 'passed-only',
    setupFiles: ['./testhelpers/jest-bufferedconsole.ts'],

    coverage: {
      exclude: ['**/test/**'],
      thresholds: {
        branches: 35,
        statements: 55,
      },
    },
  },
});
