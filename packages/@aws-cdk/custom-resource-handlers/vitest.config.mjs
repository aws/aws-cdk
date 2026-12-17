import baseConfig, { mergeConfig } from '@aws-cdk/cdk-build-tools/config/vitest.config.mjs';

export default mergeConfig(baseConfig, {
  test: {
    coverage: {
      thresholds: {
        branches: 50,
        statements: 60,
        functions: 50,
        lines: 70,
      },
    },
  },
});
