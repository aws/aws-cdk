import { spawnSync } from 'child_process';
import * as path from 'path';

const docker = process.env.CDK_DOCKER ?? 'docker';
beforeAll(() => {
  const process = spawnSync(docker, ['build', '-t', 'esbuild', path.join(__dirname, '..', 'lib', 'docker')], { stdio: 'inherit' });
  expect(process.error).toBeUndefined();
  expect(process.status).toBe(0);
});

test('esbuild is available', () => {
  const proc = spawnSync(docker, [
    'run', 'esbuild',
    'esbuild', '--version',
  ]);
  expect(proc.status).toEqual(0);
});

test('can npm install with non root user', () => {
  const proc = spawnSync(docker, [
    'run', '-u', '1000:1000',
    'esbuild',
    'bash', '-c', [
      'mkdir /tmp/test',
      'cd /tmp/test',
      'npm i constructs',
    ].join(' && '),
  ]);
  expect(proc.status).toEqual(0);
});

test('can npm ci with non root user', () => {
  // npm writes a debug log under <cache>/_logs on every run. That directory must be
  // writable by an arbitrary non-root user, or npm cannot write its log files.
  const proc = spawnSync(docker, [
    'run', '-u', '500:500',
    'esbuild',
    'bash', '-c', [
      'mkdir /tmp/test',
      'cd /tmp/test',
      'npm init --yes',
      'npm i constructs --package-lock-only',
      'npm ci',
      'test -w /tmp/npm-cache/_logs',
    ].join(' && '),
  ]);
  expect(proc.status).toEqual(0);
});

test('can yarn install with non root user', () => {
  const proc = spawnSync(docker, [
    'run', '-u', '500:500',
    'esbuild',
    'bash', '-c', [
      'mkdir /tmp/test',
      'cd /tmp/test',
      'yarn add constructs',
    ].join(' && '),
  ]);
  expect(proc.status).toEqual(0);
});

test('can pnpm install with non root user', () => {
  const proc = spawnSync(docker, [
    'run', '-u', '500:500',
    'esbuild',
    'bash', '-c', [
      'mkdir /tmp/test',
      'cd /tmp/test',
      'pnpm add constructs',
    ].join(' && '),
  ]);
  expect(proc.status).toEqual(0);
});

test('can bun install with non root user', () => {
  const proc = spawnSync(docker, [
    'run', '-u', '500:500',
    'esbuild',
    'bash', '-c', [
      'mkdir /tmp/test',
      'cd /tmp/test',
      'bun add constructs',
    ].join(' && '),
  ]);
  expect(proc.status).toEqual(0);
});

test('cache folders have the right permissions', () => {
  const proc = spawnSync(docker, [
    'run', 'esbuild',
    'bash', '-c', [
      'stat -c \'%a\' /tmp/npm-cache',
      'stat -c \'%a\' /tmp/yarn-cache',
      'stat -c \'%a\' /tmp/pnpm-cache',
    ].join(' &&  '),
  ]);
  expect(proc.stdout.toString()).toMatch('777\n777');
});
