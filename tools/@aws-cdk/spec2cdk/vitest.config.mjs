import baseConfig, { mergeConfig } from '@aws-cdk/cdk-build-tools/config/vitest.config.mjs';

export default mergeConfig(baseConfig, {
  test: {
    coverage: {
      thresholds: {
        // Pretty bad but we disabled snapshots
        branches: 30,
      },
    },
  },
});
