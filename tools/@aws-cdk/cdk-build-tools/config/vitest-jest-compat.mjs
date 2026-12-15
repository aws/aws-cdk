/**
 * A Vite plugin that lets Vitest run test suites written for Jest + ts-jest, without changing them.
 *
 * Vitest evaluates modules as ESM, but this codebase relies on CommonJS semantics in a number of places:
 *
 * - imports that are deliberately placed at the bottom of a file to break import cycles (ESM hoists them);
 * - tests that assign to, or `spyOn()`, the exports of a module (ESM namespaces are immutable);
 * - `import x = require()`, `export =` and lazy `require()` calls.
 *
 * So we compile TypeScript to CommonJS, exactly like ts-jest does, and then replace every top-level
 * `require()` by `await import()`. That way modules are still loaded through Vitest, which is what
 * makes `vi.mock()` work. The CommonJS `exports` object becomes the default export of the module.
 *
 * In addition, a couple of Jest features that Vitest can only handle statically are rewritten:
 *
 * - `jest.mock()` becomes `vi.mock()`, because calls have to be spelled like that to be hoisted. Vitest hoists
 *   all of them to the top of the file though, so the ones inside a function become `vi.doMock()`;
 * - a `jest.mock()` factory returns the `module.exports` of the mock, in Vitest it returns an ES module;
 * - mocks that are called with `new` cannot be implemented using arrow functions in Vitest;
 * - `toThrow(error)` only compares the message of the error in Jest, Vitest compares the entire object;
 * - `jest.requireActual()` is synchronous, the Vitest equivalent is not: we load the module up front;
 * - the `%p` placeholder in `test.each()` titles does not exist in Vitest, it becomes `%j`.
 *
 * The runtime counterpart of this plugin is `vitest-jest-compat.setup.mjs`.
 */
import * as fs from 'node:fs';
import { createRequire, isBuiltin } from 'node:module';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ts = createRequire(import.meta.url)('typescript');
const f = ts.factory;

// What the Jest API is called on 'vi', and what it is called when it should not be hoisted
const MOCK_APIS = { mock: 'doMock', unmock: 'doUnmock', doMock: 'doMock', doUnmock: 'doUnmock' };
const TO_THROW = ['toThrow', 'toThrowError'];
const MOCK_IMPLEMENTATION_APIS = ['mockImplementation', 'mockImplementationOnce'];

export function jestCompat() {
  let root;
  let compilerOptions;

  return {
    name: 'cdk:jest-compat',
    enforce: 'pre',

    configResolved(config) {
      root = config.root;
      compilerOptions = loadCompilerOptions(root);
    },

    // Transformed files are cached on disk (`experimental.fsModuleCache`): what we produce depends on more than the source file
    configureVitest({ experimental_defineCacheKeyGenerator }) {
      const thisPlugin = fs.readFileSync(fileURLToPath(import.meta.url), 'utf-8');
      experimental_defineCacheKeyGenerator(() => thisPlugin + ts.version + JSON.stringify(compilerOptions));
    },

    // Our code is CommonJS, so packages need to be resolved the way `require()` does it. That makes a
    // difference for packages that ship both ES modules and CommonJS: Vite would pick the former.
    resolveId(source, importer) {
      // A relative import that explicitly asks for the compiled JavaScript of a TypeScript file gets the TypeScript
      // file, otherwise we end up with 2 copies of the module (and mocks only apply to one of them).
      if (source.startsWith('.') && source.endsWith('.js') && importer && !importer.includes('/node_modules/')) {
        const typescriptFile = path.resolve(path.dirname(importer.split('?')[0]), source.replace(/\.js$/, '.ts'));
        if (fs.existsSync(typescriptFile)) {
          return typescriptFile;
        }
      }

      if (/^[@\w]/.test(source) && !isBuiltin(source) && !/(^@?|\/)vitest(\/|$)/.test(source) && !importer?.includes('/node_modules/')) {
        try {
          return createRequire(importer ?? `${root}/`).resolve(source);
        } catch {
          // Leave it to Vite
        }
      }
      return undefined;
    },

    transform(code, id) {
      const fileName = id.split('?')[0];
      if (fileName.endsWith('.d.ts') || fileName.includes('/node_modules/')) {
        return undefined;
      }

      // Everything we add to the first line goes in front of '"use strict";', so that the source map remains valid.
      const prelude = [
        '"use strict";',
        'var module = { exports: {} }, exports = module.exports;',
        `var require = __cdkJestCompat.require(${JSON.stringify(fileName)}, module);`,
        'const __cjs = __cdkJestCompat.interop;',
        'let __cjsExports = exports;',
        'export { __cjsExports as default };',
      ].join(' ');

      // The compiled JavaScript of a TypeScript file in this repository, for example because it is the 'main' of
      // a package. Leave its `require()` calls alone: they will load the TypeScript sources of what they refer to.
      // In the case of aws-cdk-lib that only happens when a submodule is first used, which saves a lot of time.
      if (fileName.endsWith('.js') && fs.existsSync(fileName.replace(/\.js$/, '.ts'))) {
        return { code: `${prelude} ${code}\n__cjsExports = module.exports;\n`, map: null };
      }
      if (!/\.[cm]?ts$/.test(fileName)) {
        return undefined;
      }

      // Modules loaded with `jest.requireActual()`, to be loaded up front
      const preloads = [];

      const output = ts.transpileModule(code, {
        fileName,
        compilerOptions,
        transformers: { after: [(context) => (sourceFile) => rewrite(sourceFile, context, preloads)] },
      });

      const epilogue = [
        // For 'export =' and 'module.exports ='
        '__cjsExports = module.exports;',
        // `vi.hoisted()` makes these run before the rest of the file, but after `vi.mock()` calls have been registered.
        ...preloads.map((specifier, i) =>
          `const __jestActual${i} = await vi.hoisted(async () => __cdkJestCompat.interop(await vi.importActual(${specifier})));`),
      ].join('\n');

      return {
        code: `${prelude} ${output.outputText.replace(/^\/\/# sourceMappingURL=.*$/m, '')}\n${epilogue}\n`,
        map: output.sourceMapText,
      };
    },
  };
}

function loadCompilerOptions(root) {
  const configFile = ts.findConfigFile(root, ts.sys.fileExists);
  const options = configFile
    // Don't bother finding the source files, we only want the options
    ? ts.parseJsonConfigFileContent(ts.readConfigFile(configFile, ts.sys.readFile).config, { ...ts.sys, readDirectory: () => [] }, path.dirname(configFile)).options
    : { target: ts.ScriptTarget.ES2022, esModuleInterop: true };

  return {
    ...options,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: undefined,
    verbatimModuleSyntax: false,
    isolatedModules: true,
    sourceMap: true,
    inlineSourceMap: false,
    inlineSources: false,
    declaration: false,
    declarationMap: false,
    composite: false,
    incremental: false,
    noEmit: false,
  };
}

function rewrite(sourceFile, context, preloads) {
  // `topLevel` is false inside functions and classes: `await` is not allowed there.
  const visitor = (topLevel) => (node) => {
    // jest.fn(() => x) -> jest.fn(function () { return x; }), same for mockImplementation()
    if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isArrowFunction(node.arguments[0])
      && (jestApi(node.expression) === 'fn' || (ts.isPropertyAccessExpression(node.expression) && MOCK_IMPLEMENTATION_APIS.includes(node.expression.name.text)))
      && !usesThis(node.arguments[0])) {
      const arrow = node.arguments[0];
      const body = ts.isBlock(arrow.body) ? arrow.body : f.createBlock([f.createReturnStatement(arrow.body)]);
      const fn = f.createFunctionExpression(arrow.modifiers, undefined, undefined, undefined, arrow.parameters, undefined, body);
      return ts.visitEachChild(f.updateCallExpression(node, node.expression, undefined, [fn]), visitor(topLevel), context);
    }

    // jest.mock('x', factory) -> jest.mock('x', __cdkJestCompat.mockFactory('x', factory))
    if (ts.isCallExpression(node) && node.arguments.length >= 2 && ['mock', 'doMock'].includes(jestApi(node.expression))) {
      const [specifier, factory, ...rest] = node.arguments;
      const wrapped = f.createCallExpression(f.createIdentifier('__cdkJestCompat.mockFactory'), undefined, [specifier, factory]);
      return ts.visitEachChild(f.updateCallExpression(node, node.expression, undefined, [specifier, wrapped, ...rest]), visitor(topLevel), context);
    }

    if (ts.isCallExpression(node) && node.arguments.length >= 1 && ts.isStringLiteralLike(node.arguments[0])) {
      // require('x') -> __cjs(await import('x'))
      if (topLevel && ts.isIdentifier(node.expression) && node.expression.text === 'require') {
        const dynamicImport = f.createCallExpression(f.createToken(ts.SyntaxKind.ImportKeyword), undefined, [node.arguments[0]]);
        return f.createCallExpression(f.createIdentifier('__cjs'), undefined, [f.createAwaitExpression(dynamicImport)]);
      }

      // jest.requireActual('x') -> __jestActual0, where '__jestActual0 = await vi.importActual('x')'
      if (jestApi(node.expression) === 'requireActual') {
        preloads.push(JSON.stringify(node.arguments[0].text));
        return f.createIdentifier(`__jestActual${preloads.length - 1}`);
      }

      // test.each(...)('title %p', ...) -> test.each(...)('title %j', ...)
      if (isEach(node.expression) && node.arguments[0].text.includes('%p')) {
        const title = f.createStringLiteral(node.arguments[0].text.replaceAll('%p', '%j'));
        return ts.visitEachChild(f.updateCallExpression(node, node.expression, undefined, [title, ...node.arguments.slice(1)]), visitor(topLevel), context);
      }
    }

    // jest.mock -> vi.mock, because that is the spelling that Vitest hoists
    const mockApi = jestApi(node);
    if (mockApi in MOCK_APIS) {
      return f.updatePropertyAccessExpression(node, f.createIdentifier('vi'), topLevel ? node.name : f.createIdentifier(MOCK_APIS[mockApi]));
    }

    // toThrow(error) -> toThrow(__cdkJestCompat.toThrow(error))
    if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isPropertyAccessExpression(node.expression)
      && TO_THROW.includes(node.expression.name.text) && (ts.isNewExpression(node.arguments[0]) || ts.isIdentifier(node.arguments[0]))) {
      const wrapped = f.createCallExpression(f.createIdentifier('__cdkJestCompat.toThrow'), undefined, node.arguments);
      return ts.visitEachChild(f.updateCallExpression(node, node.expression, undefined, [wrapped]), visitor(topLevel), context);
    }

    return ts.visitEachChild(node, visitor(topLevel && !ts.isFunctionLike(node) && !ts.isClassLike(node)), context);
  };

  return ts.visitNode(sourceFile, visitor(true));
}

/**
 * Whether the arrow function refers to the `this` or `arguments` of its surroundings
 */
function usesThis(arrow) {
  const visit = (node) => node.kind === ts.SyntaxKind.ThisKeyword
    || (ts.isIdentifier(node) && node.text === 'arguments')
    || (!(ts.isFunctionLike(node) && !ts.isArrowFunction(node)) && !ts.isClassLike(node) && ts.forEachChild(node, visit) === true);
  return ts.forEachChild(arrow, visit) === true;
}

/**
 * Whether the node is `<something>.each(...)` or `<something>.each`...``
 */
function isEach(node) {
  const callee = ts.isCallExpression(node) ? node.expression : ts.isTaggedTemplateExpression(node) ? node.tag : undefined;
  return callee !== undefined && ts.isPropertyAccessExpression(callee) && callee.name.text === 'each';
}

/**
 * If the node is `jest.<name>`, return `<name>`
 */
function jestApi(node) {
  return ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'jest'
    ? node.name.text
    : undefined;
}
