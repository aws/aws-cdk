import { spawnSync } from 'child_process';
import { runCommand } from '../lib/util';

jest.mock('child_process', () => ({ spawnSync: jest.fn() }));

const spawn = jest.mocked(spawnSync);
const success = { status: 0, stdout: '', stderr: '', pid: 1, output: [], signal: null };

test('runs the command without a shell', () => {
  spawn.mockReturnValueOnce(success);
  runCommand('python', ['--version'], { shell: true });
  expect(spawn).toHaveBeenCalledWith('python', ['--version'], { shell: false });
});

test('reports the command, exit status and both output streams', () => {
  spawn.mockReturnValueOnce({ ...success, status: 1, stdout: 'progress', stderr: 'failed' });
  expect(() => runCommand('python', ['build.py'])).toThrow(expect.objectContaining({
    name: 'PythonLocalBundlingCommandFailed',
    message: expect.stringContaining('[Status 1] python build.py\nstdout: progress\nstderr: failed'),
  }));
});

test('reports the exit status when the command fails silently', () => {
  spawn.mockReturnValueOnce({ ...success, status: 2 });
  expect(() => runCommand('python', ['build.py'])).toThrow('python build.py exited with status 2');
});

test('rethrows the spawn error', () => {
  const error = new Error('spawn python ENOENT');
  spawn.mockReturnValueOnce({ ...success, error, status: null });
  expect(() => runCommand('python', [])).toThrow(error);
});
