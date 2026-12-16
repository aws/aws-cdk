import baseConfig, { mergeConfig } from '../../../tools/@aws-cdk/cdk-build-tools/config/vitest.config.mjs';

export default mergeConfig(baseConfig, {
  test: {
    include: ['*.test.{ts,js}'],
    coverage: { enabled: false },
  },
});
