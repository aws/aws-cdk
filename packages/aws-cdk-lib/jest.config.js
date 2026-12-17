// @ts-check
const baseConfig = require('@aws-cdk/cdk-build-tools/config/jest.config');

/** @type {import('ts-jest').JestConfigWithTsJest} */
const config = {
  ...baseConfig,

  // Different than usual
  testMatch: [
    `<rootDir>/**/test/**/?(*.)+(test).ts`,
  ],
  coveragePathIgnorePatterns: [
    '\\.generated\\.[jt]s$', '<rootDir>/.*/test/', '.warnings.jsii.js$', '/node_modules/', '/analytics-data-source/',
    // Excluded here instead of with a 'c8 ignore' comment: the file is part of a Lambda asset, editing it changes asset hashes in many snapshots
    '/custom-resources/lib/provider-framework/runtime/outbound\\.[jt]s$',
  ],

  // Massive parallellism leads to common timeouts
  testTimeout: 60_000,

  coverageThreshold: {
    global: {
      branches: 35,
      statements: 55,
    },
  },

  testEnvironment: './testhelpers/jest-bufferedconsole.ts',

  setupFilesAfterEnv: [
    ...baseConfig.setupFilesAfterEnv ?? [],
  ],
};

module.exports = config;
