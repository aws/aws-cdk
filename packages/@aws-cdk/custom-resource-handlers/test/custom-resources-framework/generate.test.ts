import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs-extra';
import type { ComponentProps } from '../../lib/custom-resources-framework/config';
import { ComponentType, Runtime, config } from '../../lib/custom-resources-framework/config';
import { generateModules } from '../../scripts/generate';

const ENTRY = 'def handler(event, context):\n  return helm.run(event)\n';
const SUB_PACKAGE = 'def run(event):\n  return "v1"\n';
const PACKAGE_ROOT = path.resolve(__dirname, '..', '..');

const tmpDirs: string[] = [];

afterEach(() => {
  tmpDirs.splice(0).forEach((dir) => fs.removeSync(dir));
});

function makeTmpDir(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cdk-generate-test'));
  tmpDirs.push(root);
  return root;
}

async function generatedAssetHash(root: string, fqn: string, components: ComponentProps[]): Promise<string> {
  const modules = await generateModules({ [fqn]: components });
  const rendered = path.join(root, 'result.ts');
  modules[fqn].renderTo(rendered);

  const match = /assetHash: "([0-9a-f]+)"/.exec(fs.readFileSync(rendered, 'utf-8'));
  if (!match) {
    throw new Error('generated module has no assetHash');
  }
  return match[1];
}

describe('generateModules asset hash', () => {
  // A Python handler whose entry point imports a sub-package that is bundled
  // into the same asset directory as a NO_OP component.
  async function assetHashOf(files: { entry: string; subPackage: string }): Promise<string> {
    const root = makeTmpDir();
    const handlerDir = path.join(root, 'lib', 'my-module', 'my-handler');
    fs.outputFileSync(path.join(handlerDir, 'index.py'), files.entry);
    fs.outputFileSync(path.join(handlerDir, 'helm', '__init__.py'), files.subPackage);

    const components: ComponentProps[] = [
      {
        type: ComponentType.FUNCTION,
        sourceCode: path.join(handlerDir, 'index.py'),
        runtime: Runtime.PYTHON_LATEST,
        minifyAndBundle: false,
      },
      {
        type: ComponentType.NO_OP,
        sourceCode: path.join(handlerDir, 'helm', '__init__.py'),
        runtime: Runtime.PYTHON_LATEST,
        minifyAndBundle: false,
      },
    ];

    return generatedAssetHash(root, 'my-module/my-provider', components);
  }

  test('is the same for the same bundled files', async () => {
    const first = await assetHashOf({ entry: ENTRY, subPackage: SUB_PACKAGE });
    const second = await assetHashOf({ entry: ENTRY, subPackage: SUB_PACKAGE });

    expect(second).toEqual(first);
  });

  test('changes when the entry file changes', async () => {
    const before = await assetHashOf({ entry: ENTRY, subPackage: SUB_PACKAGE });
    const after = await assetHashOf({ entry: ENTRY + '# changed\n', subPackage: SUB_PACKAGE });

    expect(after).not.toEqual(before);
  });

  test('changes when a bundled file other than the entry file changes', async () => {
    const before = await assetHashOf({ entry: ENTRY, subPackage: SUB_PACKAGE });
    const after = await assetHashOf({ entry: ENTRY, subPackage: SUB_PACKAGE + '# changed\n' });

    expect(after).not.toEqual(before);
  });
});

describe('aws-eks kubectl provider asset hash', () => {
  const HELM = path.join('lib', 'aws-eks', 'kubectl-handler', 'helm', '__init__.py');

  // Generates the provider from its real components and sources, copied into a
  // temporary package root so that nothing under lib/ or dist/ is written.
  async function kubectlProviderAssetHash(helmSuffix: string): Promise<string> {
    const root = makeTmpDir();
    const components = config['aws-eks']['kubectl-provider'].map((component) => {
      const relative = path.relative(PACKAGE_ROOT, component.sourceCode);
      const sourceCode = path.join(root, relative);
      fs.copySync(component.sourceCode, sourceCode);
      if (relative === HELM) {
        fs.appendFileSync(sourceCode, helmSuffix);
      }
      return { ...component, sourceCode };
    });

    return generatedAssetHash(root, 'aws-eks/kubectl-provider', components);
  }

  test('bundles the helm sub-package', () => {
    const sources = config['aws-eks']['kubectl-provider'].map((c) => path.relative(PACKAGE_ROOT, c.sourceCode));

    expect(sources).toContain(HELM);
  });

  test('changes when the helm sub-package changes', async () => {
    const before = await kubectlProviderAssetHash('');
    const after = await kubectlProviderAssetHash('# changed\n');

    expect(after).not.toEqual(before);
  });
});
