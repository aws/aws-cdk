import os from 'os';
import { LogLevel } from '../lib';
import { LockFile, PackageManager } from '../lib/package-manager';

test('from a package-lock.json', () => {
  const packageManager = PackageManager.fromLockFile('/path/to/package-lock.json');
  expect(packageManager.lockFile).toEqual(LockFile.NPM);
  expect(packageManager.argsSeparator).toBeUndefined();
  expect(packageManager.installCommand).toEqual(['npm', 'ci']);
  expect(packageManager.runCommand).toEqual(['npx', '--no-install']);

  expect(packageManager.runBinCommand('my-bin')).toEqual(['npx', '--no-install', 'my-bin']);
});

test('from a package-lock.json with LogLevel.ERROR', () => {
  const logLevel = LogLevel.ERROR;
  const packageManager = PackageManager.fromLockFile('/path/to/package-lock.json', logLevel);
  expect(packageManager.installCommand).toEqual(['npm', 'ci', '--loglevel', logLevel]);
});

test('from a yarn.lock', () => {
  const packageManager = PackageManager.fromLockFile('/path/to/yarn.lock');
  expect(packageManager.lockFile).toEqual(LockFile.YARN);
  expect(packageManager.argsSeparator).toBeUndefined();
  expect(packageManager.installCommand).toEqual(['yarn', 'install', '--no-immutable']);
  expect(packageManager.runCommand).toEqual(['yarn', 'run']);

  expect(packageManager.runBinCommand('my-bin')).toEqual(['yarn', 'run', 'my-bin']);
});

test('from a yarn.lock with LogLevel.ERROR', () => {
  const packageManager = PackageManager.fromLockFile('/path/to/yarn.lock', LogLevel.ERROR);
  expect(packageManager.installCommand).toEqual(['yarn', 'install', '--no-immutable', '--silent']);
});

test('from a pnpm-lock.yaml', () => {
  const packageManager = PackageManager.fromLockFile('/path/to/pnpm-lock.yaml');
  expect(packageManager.lockFile).toEqual(LockFile.PNPM);
  expect(packageManager.argsSeparator).toEqual('--');
  expect(packageManager.installCommand).toEqual(['pnpm', 'install', '--config.node-linker=hoisted', '--config.package-import-method=clone-or-copy', '--no-prefer-frozen-lockfile']);
  expect(packageManager.runCommand).toEqual(['pnpm', 'exec']);

  expect(packageManager.runBinCommand('my-bin')).toEqual(['pnpm', 'exec', '--', 'my-bin']);
});

test('from a pnpm-lock.yaml with LogLevel.ERROR', () => {
  const packageManager = PackageManager.fromLockFile('/path/to/pnpm-lock.yaml', LogLevel.ERROR);
  expect(packageManager.installCommand).toEqual(['pnpm', 'install', '--reporter', 'silent', '--config.node-linker=hoisted', '--config.package-import-method=clone-or-copy', '--no-prefer-frozen-lockfile']);
});

test('from a bun.lockb', () => {
  const packageManager = PackageManager.fromLockFile('/path/to/bun.lockb');
  expect(packageManager.lockFile).toEqual(LockFile.BUN);
  expect(packageManager.argsSeparator).toBeUndefined();
  expect(packageManager.installCommand).toEqual(['bun', 'install', '--backend', 'copyfile']);
  expect(packageManager.runCommand).toEqual(['bun', 'run']);

  expect(packageManager.runBinCommand('my-bin')).toEqual(['bun', 'run', 'my-bin']);
});

test('from a bun.lock', () => {
  const packageManager = PackageManager.fromLockFile('/path/to/bun.lock');
  expect(packageManager.lockFile).toEqual(LockFile.BUN_LOCK);
  expect(packageManager.argsSeparator).toBeUndefined();
  expect(packageManager.installCommand).toEqual(['bun', 'install', '--backend', 'copyfile']);
  expect(packageManager.runCommand).toEqual(['bun', 'run']);

  expect(packageManager.runBinCommand('my-bin')).toEqual(['bun', 'run', 'my-bin']);
});

test('from a bun.lockb with LogLevel.ERROR', () => {
  const packageManager = PackageManager.fromLockFile('/path/to/bun.lockb', LogLevel.ERROR);
  expect(packageManager.installCommand).toEqual(['bun', 'install', '--backend', 'copyfile', '--silent']);
});

test('from a bun.lock with LogLevel.ERROR', () => {
  const packageManager = PackageManager.fromLockFile('/path/to/bun.lock', LogLevel.ERROR);
  expect(packageManager.installCommand).toEqual(['bun', 'install', '--backend', 'copyfile', '--silent']);
});

test('defaults to NPM', () => {
  const packageManager = PackageManager.fromLockFile('/path/to/other.lock');
  expect(packageManager.lockFile).toEqual(LockFile.NPM);
});

test.each([
  [LockFile.NPM, ['npx', '--no-install', 'my-bin']],
  [LockFile.YARN, ['yarn', 'run', 'my-bin']],
  [LockFile.PNPM, ['pnpm', 'exec', '--', 'my-bin']],
  [LockFile.BUN, ['bun', 'run', 'my-bin']],
  [LockFile.BUN_LOCK, ['bun', 'run', 'my-bin']],
])('Windows: %s does not assume that the package manager is a .cmd file', (lockFile, expected) => {
  const osPlatformMock = jest.spyOn(os, 'platform').mockReturnValue('win32');

  const packageManager = PackageManager.fromLockFile(`/path/to/${lockFile}`);
  expect(packageManager.runBinCommand('my-bin')).toEqual(expected);

  osPlatformMock.mockRestore();
});
