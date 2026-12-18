const { groupTests } = require('../plugin');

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

test('lint groups are neighbouring files, and together all of them', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { lintGroups } = require('../plugin');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-groups-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { lint: 'cdk-lint' } }));
  const files = Array.from({ length: 1001 }, (_, i) => `lib/f${String(i).padStart(4, '0')}.ts`);
  fs.mkdirSync(path.join(dir, 'lib'));
  for (const f of [...files, 'lib/x.d.ts', 'lib/x.js']) {
    fs.writeFileSync(path.join(dir, f), '');
  }

  const groups = lintGroups(dir);

  expect(groups.map((g) => g.length)).toEqual([333, 334, 334]);
  expect(groups.flat()).toEqual(files);
});

test('snapshot test groups get whole directories under test/', () => {
  const { integTestGroups } = require('../plugin');
  const dir = makePackage([
    ...Array.from({ length: 30 }, (_, i) => `test/big/sub/integ.f${i}.ts`),
    ...Array.from({ length: 10 }, (_, i) => `test/small/integ.f${i}.ts`),
    ...Array.from({ length: 10 }, (_, i) => `test/other/integ.f${i}.ts`),
    'test/other/integ.x.d.ts', 'test/none/integ.y.js', 'lib/integ.z.ts',
  ]);

  expect(integTestGroups(dir)).toEqual([['test/big'], ['test/other'], ['test/small']]);
});

test('snapshot tests directly in test/ make all of test/ one group', () => {
  const { integTestGroups } = require('../plugin');
  const dir = makePackage([...Array.from({ length: 30 }, (_, i) => `test/sub/integ.f${i}.ts`), 'test/integ.a.ts']);

  expect(integTestGroups(dir)).toEqual([['test']]);
});

function makePackage(files) {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integ-groups-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'cdk-test' } }));
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), '');
  }
  return dir;
}
