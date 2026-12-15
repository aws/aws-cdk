// Cannot depend on cdk-build-tools, cdk-build-tools depends on this
export default {
  test: {
    globals: true,
    include: ['test/**/*.test.ts'],
    coverage: {
      enabled: true,
      provider: 'istanbul',
      thresholds: {
        branches: 8,
        statements: 10,
      },
      reporter: [
        'lcov',
        'html',
        'text-summary',
      ],
      exclude: ['lib/**/*.generated.{js,ts}', 'test/**'],
    },
  },
};
