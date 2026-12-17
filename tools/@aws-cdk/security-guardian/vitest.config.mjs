import baseConfig, { mergeConfig } from '../cdk-build-tools/config/vitest.config.mjs';

export default mergeConfig(baseConfig, {
  test: {
    coverage: { enabled: false },
  },
});
