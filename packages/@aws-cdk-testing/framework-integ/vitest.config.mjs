// Purposely does not use the shared configuration: that makes tests run against the .ts files of
// `aws-cdk-lib`. The unit tests here need to use the jsii-compiled version of `aws-cdk-lib`.
export default {
  test: {
    globals: true,
    include: ['test/**/*.test.ts'],
    // Synthesizing a big app can take a while, especially on a busy build machine
    testTimeout: 600_000,
  },
};
