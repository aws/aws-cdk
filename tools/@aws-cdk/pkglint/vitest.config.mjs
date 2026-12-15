// Cannot depend on cdk-build-tools, cdk-build-tools depends on this
export default {
  test: {
    globals: true,
    include: ['test/**/*.test.ts'],
    coverage: {
      enabled: true,
      provider: 'v8',
      thresholds: {
        branches: 5,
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
