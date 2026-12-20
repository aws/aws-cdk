// @ts-check
import { defineConfig } from 'eslint/config';
import typescriptEslint from 'typescript-eslint';
import importPlugin from 'eslint-plugin-import';
import cdklabs from '@cdklabs/eslint-plugin';
import stylistic from '@stylistic/eslint-plugin';
import jest from 'eslint-plugin-jest';
import jsdoc from 'eslint-plugin-jsdoc';
import path from 'path';
import fs from 'fs';
import { makeIntegTestRules, makeRules, makeTestRules } from './rules.js';
import { tsdocSyntax } from './tsdoc-syntax.js';

// The node resolver reads and parses a handful of package.json files from disk for every
// import it resolves, which made `import/no-extraneous-dependencies` the slowest rule we have.
// shortcut: never invalidated, restart a long-running ESLint server after editing 'main' or 'exports' of a package.json
/** @type{Map<string, any>} */
const packageJsons = new Map();
function readPackageSync(/** @type{typeof fs.readFileSync} */ readFileSync, /** @type{string} */ pkgfile) {
  let pkg = packageJsons.get(pkgfile);
  if (!pkg) {
    pkg = JSON.parse(readFileSync(pkgfile, 'utf-8'));
    packageJsons.set(pkgfile, pkg);
  }
  return pkg;
}

export function makeConfig(/** @type{string} */ tsconfigFile, /** @type{any} */ options) {
  options = options ?? {};
  tsconfigFile = path.resolve(tsconfigFile);
  const tsconfigRootDir = path.dirname(tsconfigFile);
  const tsConfig = JSON.parse(fs.readFileSync(tsconfigFile, 'utf-8'));
  const include = tsConfig?.include ?? [];
  const exclude = tsConfig?.exclude ?? [];

  const currentPackageJson = JSON.parse(fs.readFileSync(`${tsconfigRootDir}/package.json`, 'utf-8'));
  const isConstructLibrary = currentPackageJson.name === 'aws-cdk-lib' || ('aws-cdk-lib' in (currentPackageJson.peerDependencies ?? {}));
  const isJsiiPackage = currentPackageJson.jsii !== undefined;

  for (let i = 0; i < exclude.length; i++) {
    if (isDirectory(exclude[i])) {
      exclude[i] = `${exclude[i]}/**/*`;
    }
  }

  // Always exclude these
  exclude.push('**/*.d.ts');
  exclude.push('**/*.generated.ts');

  /** @type{ Parameters<typeof defineConfig>[0] }*/
  const prodConfig = {
    name: 'aws-cdk/eslint-config',
    files: include,
    ignores: exclude,
    plugins: {
      // Prefixes must match (legacy) rule prefixes
      '@cdklabs': cdklabs,
      jest,
      // @ts-ignore
      '@stylistic': stylistic,
      // @ts-ignore
      jsdoc,
    },

    // Necessary for type-checked rules
    languageOptions: {
      parserOptions: {
        tsconfigRootDir,
        projectService: true,
      },
    },
    extends: [
      typescriptEslint.configs.base,
      jest.configs['flat/recommended'],
      importPlugin.flatConfigs.typescript,
    ],
    settings: {
      'import/parsers': {
        '@typescript-eslint/parser': ['.ts', '.tsx'],
      },
      'import/resolver': {
        node: { readPackageSync },
        typescript: {
          project: './tsconfig.json',
        },
      },
    },
  };

  const testConfig = {
    name: 'aws-cdk/eslint-config/tests',
    files: [
      'test/**/*.ts',
      '*/test/**/*.ts',
      'build-tools/**/*.ts',
      '*/build-tools/**/*.ts',
      'scripts/**/*.ts',
      '*/scripts/**/*.ts',
    ],
    ignores: exclude,
    plugins: {
      // Prefixes must match (legacy) rule prefixes
      '@cdklabs': cdklabs,
    },
  };

  const rules = makeRules(isConstructLibrary);
  const testRules = makeTestRules(isConstructLibrary);

  return defineConfig(
    // Ignores must be an object by itself and apply to all rules, otherwise it won't work.
    // Also ignore the directories that tests write while they run: a concurrent lint can pick up (or lose) files in them.
    { ignores: ['**/*.js', '**/cdk.out/', '**/cdk-integ.out.*/', '**/.cdk.staging/', '**/*.ts.snapshot/'] },
    { ...prodConfig, rules },
    // Apply some more rules to test files (used to switch some rules off again)
    isConstructLibrary ? { ...testConfig, rules: testRules } : {},
    // Integration tests: the same files as the two configs above, narrowed to integ.*.ts
    {
      name: 'aws-cdk/eslint-config/integ-tests',
      files: onlyIntegTests(include),
      ignores: exclude,
      rules: makeIntegTestRules(rules),
    },
    // Doc comments of jsii packages must be valid TSDoc. The provider framework runtime is skipped:
    // its compiled .js files are the Lambda asset, so any comment change there changes the asset hash.
    isJsiiPackage ? {
      name: 'aws-cdk/eslint-config/tsdoc',
      files: include,
      ignores: [...exclude, '**/test/**', '**/*.test.ts', '**/integ.*.ts', '**/build-tools/**', '**/scripts/**', '**/provider-framework/runtime/**'],
      plugins: { 'aws-cdk': { rules: { 'tsdoc-syntax': tsdocSyntax } } },
      rules: { 'aws-cdk/tsdoc-syntax': ['error'] },
    } : {},
    isConstructLibrary ? {
      name: 'aws-cdk/eslint-config/tests/integ-tests',
      files: onlyIntegTests(testConfig.files),
      ignores: exclude,
      rules: makeIntegTestRules(testRules),
    } : {},
  );
}

/**
 * Narrow each pattern to integration test files (a file must match all patterns in a nested array).
 */
function onlyIntegTests(/** @type{string[]} */ patterns) {
  return patterns.map((p) => [p, '**/integ.*.ts']);
}

function isDirectory(/** @type{string} */ p) {
  try {
    const f = fs.statSync(p);
    return f.isDirectory;
  } catch (/** @type{any} */ e) {
    if (e.code === 'ENOENT') {
      return false;
    }
    throw e;
  }
}
