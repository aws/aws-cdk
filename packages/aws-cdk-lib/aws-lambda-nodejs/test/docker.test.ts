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

test('installs an esbuild version range that contains spaces', () => {
  const build = spawnSync(docker, [
    'build', '-t', 'esbuild-version-range',
    '--build-arg', 'ESBUILD_VERSION=>=0.21.0 <0.22.0',
    path.join(__dirname, '..', 'lib', 'docker'),
  ], { stdio: 'inherit' });
  expect(build.status).toBe(0);

  const proc = spawnSync(docker, [
    'run', '--rm', 'esbuild-version-range',
    'esbuild', '--version',
  ]);
  expect(proc.stdout.toString().trim()).toMatch(/^0\.21\.\d+$/);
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
