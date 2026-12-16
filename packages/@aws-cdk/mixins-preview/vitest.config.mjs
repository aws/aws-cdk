import baseConfig, { mergeConfig } from '@aws-cdk/cdk-build-tools/config/vitest.config.mjs';

export default mergeConfig(baseConfig, {
  test: {
    coverage: {
      exclude: ['scripts/**'],
    },
  },
});
