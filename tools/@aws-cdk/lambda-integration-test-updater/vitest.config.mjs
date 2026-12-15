import baseConfig, { mergeConfig } from '@aws-cdk/cdk-build-tools/config/vitest.config.mjs';

export default mergeConfig(baseConfig, {
  test: {
    coverage: {
      thresholds: {
        // Unlike Jest, Vitest counts the missing `else` of an `if` as a branch
        branches: 75,
      },
    },
  },
});
