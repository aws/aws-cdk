import { spawnSync } from 'child_process';
import * as path from 'path';

// test.sh runs test_helm.py in a docker build; a cold runner pulls the Lambda Python base image first.
test('helm handler python tests pass', () => {
  const proc = spawnSync('bash', [path.join(__dirname, 'test.sh')], { encoding: 'utf-8' });
  expect(proc.error).toBeUndefined();
  if (proc.status !== 0) {
    throw new Error(`test.sh exited with ${proc.status}\n${proc.stdout}\n${proc.stderr}`);
  }
}, 600_000);
