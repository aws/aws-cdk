/**
 * Runtime support for running Jest test suites on Vitest. See `vitest-jest-compat.mjs`.
 *
 * Relies on `globals: true`.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { createRequire, isBuiltin } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vm from 'node:vm';

const useFakeTimers = vi.useFakeTimers.bind(vi);

// The timers that Vitest fakes by default. Unlike Jest, that does not include 'nextTick' and 'queueMicrotask'.
const FAKED_BY_DEFAULT = ['setTimeout', 'clearTimeout', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'Date', 'performance'];

// Nearly all of the 'jest' object exists under the same name on 'vi'
globalThis.jest = Object.assign(vi, {
  setTimeout: (timeout) => vi.setConfig({ testTimeout: timeout, hookTimeout: timeout }),
  useFakeTimers: ({ doNotFake, ...options } = {}) => useFakeTimers({
    ...doNotFake ? { toFake: FAKED_BY_DEFAULT.filter((x) => !doNotFake.includes(x)) } : {},
    ...options,
  }),
});

// The CommonJS 'module' objects of all TypeScript files that have been loaded, by file name without extension
const loadedModules = new Map();

// Marks a mocked module of which the `module.exports` is its default export, because Vitest needs an object
const NOT_AN_OBJECT = '__cdkJestCompatNotAnObject';

// The factories of all modules that have been mocked using `jest.mock()`, by the name of the module
const mockFactories = new Map();

globalThis.__cdkJestCompat = {
  /**
   * Turn the result of `await import()` into what `require()` would have returned
   *
   * For a CommonJS module that is the default export. This includes our own TypeScript files, see the plugin.
   */
  interop: (m) => ((m?.[Symbol.toStringTag] === 'Module' && 'default' in m) || (m && typeof m === 'object' && NOT_AN_OBJECT in m) ? m.default : m),

  /**
   * A Jest mock factory returns the `module.exports` of the mocked module, which doesn't have to be an object
   */
  mockFactory(specifier, factory) {
    let mocked;
    const mockFactory = () => {
      if (!mocked) {
        const exports = factory();
        mocked = typeof exports === 'object' && exports !== null ? exports : { default: exports, [NOT_AN_OBJECT]: true };
      }
      return mocked;
    };
    mockFactories.set(specifier, mockFactory);
    return mockFactory;
  },

  /**
   * `toThrow(error)` only compares the message in Jest
   */
  toThrow: (expected) => expected instanceof Error ? expect.objectContaining({ message: expected.message }) : expected,

  /**
   * Register a loaded module, and return the `require` function it should use.
   *
   * Top-level `require()` calls have been replaced by imports. What remains are the calls inside
   * functions, which have to be synchronous, so Vitest cannot load those modules for us.
   */
  require(fileName, module) {
    loadedModules.set(withoutExtension(fileName), module);
    const nodeRequire = createRequire(fileName);

    const require = (specifier) => {
      // Vitest does not see this call, so we have to return mocks ourselves. Not for built-in modules: libraries
      // like 'nock' patch those in place, and we would be returning a copy from before it was patched.
      const mockFactory = isBuiltin(specifier) ? undefined : mockFactories.get(specifier);
      if (mockFactory) {
        return globalThis.__cdkJestCompat.interop(mockFactory());
      }

      // A file in this repository must not be loaded by Node: that would create a second copy
      // of the module (and everything it depends on), next to the one Vitest loads.
      const sourceFile = findSourceFile(nodeRequire, fileName, specifier);
      if (sourceFile) {
        return (loadedModules.get(withoutExtension(sourceFile)) ?? loadSourceFile(sourceFile)).exports;
      }

      return nodeRequire(specifier);
    };
    return Object.assign(require, { resolve: nodeRequire.resolve, cache: nodeRequire.cache });
  },
};

/**
 * Find the file in this repository that a `require()` call refers to, if any
 *
 * This resolves like the plugin does for imports: the TypeScript source if there is one, except
 * for the entry point of a package, where we use the compiled JavaScript it points to. That matters
 * for `aws-cdk-lib`: its `index.js` loads submodules when they are first used, `index.ts` loads them all.
 */
function findSourceFile(nodeRequire, fileName, specifier) {
  const isRelative = specifier.startsWith('.');
  let candidates = [];
  try {
    candidates = [nodeRequire.resolve(specifier)];
  } catch {
    // Not compiled
    if (isRelative) {
      const target = path.resolve(path.dirname(fileName), specifier);
      candidates = [target, path.join(target, 'index')];
    }
  }
  candidates = candidates.filter((candidate) => !candidate.includes('/node_modules/'));

  const typescriptFile = candidates.map((candidate) => `${withoutExtension(candidate)}.ts`).find((candidate) => fs.existsSync(candidate));
  if (typescriptFile && !isRelative && candidates[0]?.endsWith('.js')) {
    return candidates[0];
  }
  return typescriptFile;
}

/**
 * Synchronously load a file that Vitest has not loaded, as CommonJS
 */
function loadSourceFile(fileName) {
  const module = { exports: {} };
  const require = globalThis.__cdkJestCompat.require(fileName, module);
  const javascript = fileName.endsWith('.ts') ? transpile(fileName) : fs.readFileSync(fileName, 'utf-8');
  const evaluate = vm.compileFunction(javascript, ['exports', 'require', 'module', '__filename', '__dirname'], { filename: fileName });
  evaluate.call(module.exports, module.exports, require, module, fileName, path.dirname(fileName));
  return module;
}

/**
 * Compile a TypeScript file to CommonJS
 *
 * Every test file runs in its own process, so without a cache they would all be compiling the same files.
 * There is one cache entry per source file, so the cache does not grow when files change.
 * (Rename the cache directory when changing the compiler options)
 */
function transpile(fileName) {
  const stat = fs.statSync(fileName);
  const stamp = `\n// ${stat.mtimeMs} ${stat.size}`;
  const cacheFile = path.join(os.tmpdir(), 'cdk-vitest-cache-v1', `${createHash('sha1').update(fileName).digest('hex')}.js`);
  try {
    const cached = fs.readFileSync(cacheFile, 'utf-8');
    if (cached.endsWith(stamp)) {
      return cached;
    }
  } catch {
    // Not cached
  }

  const ts = createRequire(import.meta.url)('typescript');
  const javascript = ts.transpileModule(fs.readFileSync(fileName, 'utf-8'), {
    fileName,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, inlineSourceMap: true },
  }).outputText + stamp;

  // Other processes may be writing the same file
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(`${cacheFile}.${process.pid}`, javascript);
  fs.renameSync(`${cacheFile}.${process.pid}`, cacheFile);
  return javascript;
}

function withoutExtension(fileName) {
  return fileName.replace(/\.(ts|js)$/, '');
}
