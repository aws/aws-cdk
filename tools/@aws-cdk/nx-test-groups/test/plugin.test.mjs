import { expect, test } from 'vitest';
import plugin from '../plugin.js';

const { groupTests } = plugin;

const profile = { medianSeconds: 10, slowFiles: { 'slow.test.ts': 25, 'huge.test.ts': 100 } };

test('files are divided so that groups take about equally long, longest first', () => {
  const groups = groupTests(['a.test.ts', 'b.test.ts', 'c.test.ts', 'd.test.ts', 'slow.test.ts'], profile, 2);

  expect(groups).toEqual([
    { files: ['slow.test.ts', 'd.test.ts'], seconds: 35 },
    { files: ['a.test.ts', 'b.test.ts', 'c.test.ts'], seconds: 30 },
  ]);
});

test('a file that takes very long gets a group to itself', () => {
  expect(groupTests(['a.test.ts', 'b.test.ts', 'huge.test.ts'], profile, 2)).toEqual([
    { files: ['huge.test.ts'], seconds: 100 },
    { files: ['a.test.ts', 'b.test.ts'], seconds: 20 },
  ]);
});

test('the order of the files does not matter', () => {
  const files = ['b.test.ts', 'slow.test.ts', 'a.test.ts'];
  expect(groupTests(files, profile, 2)).toEqual(groupTests([...files].reverse(), profile, 2));
});
