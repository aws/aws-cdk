const { groupTests } = require('../../nx-test-groups/plugin');

const profile = { medianSeconds: 10, slowFiles: { 'slow.test.ts': 25, 'huge.test.ts': 100 } };

test('files fill up groups of 30 seconds, longest first', () => {
  const groups = groupTests(['a.test.ts', 'b.test.ts', 'c.test.ts', 'd.test.ts', 'slow.test.ts'], profile);

  expect(groups).toEqual([
    { files: ['slow.test.ts'], seconds: 25 },
    { files: ['a.test.ts', 'b.test.ts', 'c.test.ts'], seconds: 30 },
    { files: ['d.test.ts'], seconds: 10 },
  ]);
});

test('a file that takes longer than a group gets a group to itself', () => {
  expect(groupTests(['a.test.ts', 'huge.test.ts'], profile)).toEqual([
    { files: ['huge.test.ts'], seconds: 100 },
    { files: ['a.test.ts'], seconds: 10 },
  ]);
});

test('the order of the files does not matter', () => {
  const files = ['b.test.ts', 'slow.test.ts', 'a.test.ts'];
  expect(groupTests(files, profile)).toEqual(groupTests([...files].reverse(), profile));
});
