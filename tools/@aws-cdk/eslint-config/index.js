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

export function makeConfig(/** @type{string} */ tsconfigFile, /** @type{any} */ options) {
  options = options ?? {};
  tsconfigFile = path.resolve(tsconfigFile);
  const tsconfigRootDir = path.dirname(tsconfigFile);
  const tsConfig = JSON.parse(fs.readFileSync(tsconfigFile, 'utf-8'));
  const include = tsConfig?.include ?? [];
  const exclude = tsConfig?.exclude ?? [];

  const currentPackageJson = JSON.parse(fs.readFileSync(`${tsconfigRootDir}/package.json`, 'utf-8'));
  const isConstructLibrary = currentPackageJson.name === 'aws-cdk-lib' || ('aws-cdk-lib' in (currentPackageJson.peerDependencies ?? {}));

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
        node: {},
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
    // Anything git ignores is generated, such as the directories that tests write while they run.
    { ignores: [...gitIgnores(tsconfigRootDir), '**/*.js'] },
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
    isConstructLibrary ? {
      name: 'aws-cdk/eslint-config/tests/integ-tests',
      files: onlyIntegTests(testConfig.files),
      ignores: exclude,
      rules: makeIntegTestRules(testRules),
    } : {},
  );
}

/**
 * The patterns of the .gitignore files that apply to a directory, as ESLint ignore patterns
 */
function gitIgnores(/** @type{string} */ dir) {
  /** @type{string[]} */
  const ret = [];
  for (let current = dir; ; current = path.dirname(current)) {
    const file = path.join(current, '.gitignore');
    if (fs.existsSync(file)) {
      const patterns = fs.readFileSync(file, 'utf-8').split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
      // In front: git reads the .gitignore of a parent directory before that of the directory itself
      ret.unshift(...patterns.flatMap((pattern) => gitIgnoreToEslint(pattern, current === dir)));
    }
    if (fs.existsSync(path.join(current, '.git')) || path.dirname(current) === current) {
      return ret;
    }
  }
}

function gitIgnoreToEslint(/** @type{string} */ pattern, /** @type{boolean} */ isOwnDirectory) {
  const negation = pattern.startsWith('!') ? '!' : '';
  const glob = pattern.slice(negation.length);

  // Without a slash (other than at the end), a pattern matches at any depth
  const slash = glob.indexOf('/');
  if (slash < 0 || slash === glob.length - 1) {
    return [`${negation}**/${glob}`];
  }
  if (glob.startsWith('**/')) {
    return [`${negation}${glob}`];
  }
  // Otherwise it is relative to the directory of the .gitignore, and ours are relative to the directory we lint.
  // shortcut: such patterns from parent directories are skipped, rewrite them once one of them matters for linting
  return isOwnDirectory ? [`${negation}${glob.replace(/^\//, '')}`] : [];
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
