'use strict';

const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..', '..', '..');
const SCRIPT = path.join(REPO_ROOT, 'scripts', 'run-rosetta.sh');
const JSII = path.join(REPO_ROOT, 'node_modules', '.bin', 'jsii');
const JSII_ROSETTA = path.join(REPO_ROOT, 'node_modules', '.bin', 'jsii-rosetta');

// One run of the script starts jsii-rosetta up to four times.
jest.setTimeout(120_000);

// ─── Helpers ────────────────────────────────────────────────────────────────────

const tempDirs = [];

afterAll(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'run-rosetta-')));
  tempDirs.push(dir);
  return dir;
}

const PACKAGE_JSON = {
  name: 'greetings',
  version: '1.0.0',
  description: 'A small jsii package',
  license: 'Apache-2.0',
  author: { name: 'Test', email: 'test@example.com' },
  repository: { type: 'git', url: 'https://example.com/greetings.git' },
  main: 'index.js',
  types: 'index.d.ts',
  jsii: { outdir: 'dist', targets: {} },
};

const INDEX_TS = `
/**
 * Greets people.
 *
 * @example
 *
 * import { Greeter } from 'greetings';
 * new Greeter().greet('world');
 */
export class Greeter {
  /** Says hello. */
  public greet(name: string): string {
    return 'Hello, ' + name;
  }
}

/** A class without an example, that no other example uses either. */
export class Bystander {
  /** Does nothing. */
  public wait(): void {}
}
`;

const README = `
# Greetings

\`\`\`ts
import { Greeter } from 'greetings';
new Greeter().greet('reader');
\`\`\`

The same example again:

\`\`\`ts
import { Greeter } from 'greetings';
new Greeter().greet('reader');
\`\`\`

An example that does not compile:

\`\`\`ts
undeclaredGreeter.greet('reader');
\`\`\`
`;

/** Compile the package once. Every test runs on its own copy, because the script changes the package. */
let compiledPackage;

beforeAll(() => {
  compiledPackage = tempDir();
  fs.writeFileSync(path.join(compiledPackage, 'package.json'), JSON.stringify(PACKAGE_JSON));
  fs.writeFileSync(path.join(compiledPackage, 'index.ts'), INDEX_TS);
  fs.writeFileSync(path.join(compiledPackage, 'README.md'), README);
  execFileSync(JSII, [], { cwd: compiledPackage });
});

/** Run the script on a copy of the package, with the given program as jsii-rosetta. */
function runRosetta({ args = [], rosetta = JSII_ROSETTA } = {}) {
  const dir = tempDir();
  const pkg = path.join(dir, 'greetings');
  fs.cpSync(compiledPackage, pkg, { recursive: true });
  fs.writeFileSync(path.join(dir, 'packages.txt'), pkg);

  const { status, stdout, stderr } = spawnSync('/bin/bash', [SCRIPT, ...args, '--pkgs-from', path.join(dir, 'packages.txt')], {
    cwd: REPO_ROOT,
    encoding: 'utf-8',
    env: {
      ...process.env,
      ROSETTA: rosetta,
      // The script writes its cache to the home directory
      HOME: dir,
      // If yarn comes from corepack, keep it from being downloaded again into the new home directory
      COREPACK_HOME: process.env.COREPACK_HOME ?? path.join(os.homedir(), '.cache', 'node', 'corepack'),
    },
  });
  return { status, output: stdout + stderr };
}

/** Write a program that takes the place of jsii-rosetta. */
function rosettaProgram(source) {
  const file = path.join(tempDir(), 'jsii-rosetta');
  fs.writeFileSync(file, `#!/usr/bin/env node\n${source}`, { mode: 0o755 });
  return file;
}

/**
 * The real jsii-rosetta, except that the translation of the Greeter example is gone after `trim-cache`.
 *
 * That command runs after the last `extract`, so nothing translates the example again.
 */
function rosettaThatLosesATranslation() {
  return rosettaProgram(`
    const { execFileSync } = require('child_process');
    const fs = require('fs');
    const { gunzipSync, gzipSync } = require('zlib');

    const args = process.argv.slice(2);
    execFileSync(${JSON.stringify(JSII_ROSETTA)}, args, { stdio: 'inherit' });

    if (args[0] === 'trim-cache') {
      const file = args.at(-1) + '/.jsii.tabl.json.gz';
      const tablet = JSON.parse(gunzipSync(fs.readFileSync(file)));
      const [key] = Object.entries(tablet.snippets).find(([_, s]) => s.location.api.fqn === 'greetings.Greeter');
      delete tablet.snippets[key];
      fs.writeFileSync(file, gzipSync(JSON.stringify(tablet)));
    }
  `);
}

// ─── Tests ──────────────────────────────────────────────────────────────────────

describe('run-rosetta', () => {
  test.each([
    ['without --infuse', []],
    ['with --infuse', ['--infuse']],
  ])('fails if an example has no translation although every command succeeded, %s', (_, args) => {
    const result = runRosetta({ args, rosetta: rosettaThatLosesATranslation() });

    expect(result).toMatchObject({
      status: 1,
      output: expect.stringMatching(/^- 1 snippets untranslated\.\n +greetings\.Greeter-example$/m),
    });
    expect(result.output).toContain('examples have no translation');
  });

  test('passes if examples are identical or do not compile', () => {
    const result = runRosetta();

    expect(result).toMatchObject({ status: 0, output: expect.stringMatching(/^- 0 snippets untranslated\.$/m) });
    // The repeated README example shares a translation
    expect(result.output).toContain('- 4 total snippets.\n- 3 translations in cache.\n');
    expect(result.output).toContain(' 1 did not successfully compile.\n');
  });

  test('passes if an example is only added and translated after the first extract, with --infuse', () => {
    const result = runRosetta({ args: ['--infuse'] });

    expect(result).toMatchObject({ status: 0, output: expect.stringMatching(/^- 0 snippets untranslated\.$/m) });
    expect(result.output).toContain('greetings: annotated 1 classes\n');
    expect(result.output).toContain('- 5 total snippets.\n- 4 translations in cache.\n');
  });

  test.each([
    ['fails', '- 0 snippets untranslated.\n', 1],
    ['prints nothing', '', 0],
    ['prints no count', '- 4 total snippets.\n', 0],
    ['prints a count that ends in 0', '- 10 snippets untranslated.\n', 0],
  ])('fails if the coverage command %s', (_, coverageOutput, coverageStatus) => {
    const result = runRosetta({
      rosetta: rosettaProgram(`
        if (process.argv[2] === 'coverage') {
          process.stdout.write(${JSON.stringify(coverageOutput)});
          process.exitCode = ${coverageStatus};
        }
      `),
    });

    expect(result).toMatchObject({ status: 1, output: expect.stringContaining(coverageOutput) });
    expect(result.output).toContain('examples have no translation');
  });
});
