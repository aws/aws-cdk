import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { IPolicyValidationPluginBeta1 } from '../../lib';
import { App, CfnResource, FileAssetPackaging, NestedStack, Stack, Stage } from '../../lib';

describe('policy validation plugin tamper detection is scoped to current cloud assembly (#38614)', () => {
  let outdir: string;
  beforeEach(() => { outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdk-asm-scope-')); });
  afterEach(() => { fs.rmSync(outdir, { recursive: true, force: true }); });

  const createApp = (plugins: IPolicyValidationPluginBeta1[]) => new App({
    outdir,
    confirmValidationPluginsDoNotMutate: true,
    policyValidationBeta1: plugins,
    context: { '@aws-cdk/core:strictCfnValidateErrors': false },
  });
  const addRes = (scope: Stack) => new CfnResource(scope, 'Res', { type: 'Test::Resource::Fake', properties: { result: 'success' } });
  const seedFile = (filePath: string, content: string) => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  };
  const mutator = (name: string, fn: (paths: string[]) => void): IPolicyValidationPluginBeta1 => ({
    name,
    validate(ctx) { fn(ctx.templatePaths); return { success: true, violations: [] }; },
  });

  test('ignores stale assets, templates, nested stages, external assets, and "." outdir walk', () => {
    const staleAsset = path.join(outdir, 'asset.stale-prior-run', 'nested', 'payload.txt');
    const staleTemplate = path.join(outdir, 'OldDeletedStack.template.json');
    const staleStage = path.join(outdir, 'assembly-RemovedStage', 'OldStageStack.template.json');
    const externalDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdk-external-src-'));
    const externalFile = path.join(externalDir, 'source.txt');
    try {
      seedFile(staleAsset, 'stale');
      seedFile(staleTemplate, '{}');
      seedFile(staleStage, '{}');
      seedFile(externalFile, 'external source');
      const app = createApp([mutator('stale-cleanup-plugin', () => {
        fs.writeFileSync(staleAsset, 'mutated');
        fs.unlinkSync(staleTemplate);
        fs.rmSync(path.dirname(staleStage), { recursive: true, force: true });
        fs.writeFileSync(externalFile, 'modified outside outdir');
      })]);
      const stack = new Stack(app, 'CurrentStack');
      addRes(stack);
      stack.synthesizer.addFileAsset({ fileName: externalFile, packaging: FileAssetPackaging.FILE, sourceHash: 'external-hash' });
      stack.synthesizer.addFileAsset({ fileName: '.', packaging: FileAssetPackaging.ZIP_DIRECTORY, sourceHash: 'dot-self-hash' });
      expect(() => app.synth()).not.toThrow();
    } finally { fs.rmSync(externalDir, { recursive: true, force: true }); }
  });

  test.each(['modify', 'delete'] as const)('catches plugin attempting to %s current-assembly directory asset file', (action) => {
    const assetFile = path.join(outdir, 'asset.active-dir', 'subdir', 'handler.js');
    seedFile(assetFile, 'exports.handler = () => {};');
    const app = createApp([mutator('dir-asset-mutator', () => { if (action === 'modify') fs.writeFileSync(assetFile, 'tampered'); else fs.unlinkSync(assetFile); })]);
    const stack = addRes(new Stack(app, 'Stack')).stack;
    stack.synthesizer.addFileAsset({ fileName: 'asset.active-dir', packaging: FileAssetPackaging.ZIP_DIRECTORY, sourceHash: 'active-dir-hash' });
    expect(() => app.synth()).toThrow(/dir-asset-mutator.*modified the cloud assembly/);
  });

  test.each(['asset-file', 'asset-manifest', 'stack-metadata', 'tree', 'manifest'] as const)(
    'catches plugin modifying current-assembly %s artifact',
    (target) => {
      const stagedAsset = path.join(outdir, 'asset.single.txt');
      fs.writeFileSync(stagedAsset, 'original');
      const paths: Record<typeof target, string> = {
        'asset-file': stagedAsset,
        'asset-manifest': path.join(outdir, 'Stack.assets.json'),
        'stack-metadata': path.join(outdir, 'Stack.metadata.json'),
        'tree': path.join(outdir, 'tree.json'),
        'manifest': path.join(outdir, 'manifest.json'),
      };
      const app = createApp([mutator('artifact-mutator', () => fs.writeFileSync(paths[target], 'tampered'))]);
      const stack = addRes(new Stack(app, 'Stack')).stack;
      stack.node.addMetadata('custom:key', 'custom-value');
      stack.synthesizer.addFileAsset({ fileName: 'asset.single.txt', packaging: FileAssetPackaging.FILE, sourceHash: 'single-file-hash' });
      expect(() => app.synth()).toThrow(/artifact-mutator.*modified the cloud assembly/);
    },
  );

  test('catches plugin modifying docker build context, shared Stage asset, and NestedStack template', () => {
    const contextFile = path.join(outdir, 'asset.docker-context', 'config.json');
    seedFile(path.join(outdir, 'asset.docker-dir', 'Dockerfile'), 'FROM scratch\n');
    seedFile(contextFile, '{"env":"prod"}');
    const dockerApp = createApp([mutator('docker-context-mutator', () => fs.writeFileSync(contextFile, 'tampered'))]);
    addRes(new Stack(dockerApp, 'Stack')).stack.synthesizer.addDockerImageAsset({
      directoryName: 'asset.docker-dir', sourceHash: 'docker-dir-hash', dockerBuildContexts: { extra: 'asset.docker-context' },
    });
    expect(() => dockerApp.synth()).toThrow(/docker-context-mutator.*modified the cloud assembly/);

    const sharedAsset = path.join(outdir, 'asset.nested-stage.txt');
    fs.writeFileSync(sharedAsset, 'stage asset');
    const stageApp = createApp([]);
    const stage = new Stage(stageApp, 'ChildStage', { policyValidationBeta1: [mutator('nested-stage-mutator', () => fs.writeFileSync(sharedAsset, 'tampered'))] });
    addRes(new Stack(stage, 'StageStack')).stack.synthesizer.addFileAsset({
      fileName: path.join('..', 'asset.nested-stage.txt'), packaging: FileAssetPackaging.FILE, sourceHash: 'nested-stage-hash',
    });
    expect(() => stageApp.synth()).toThrow(/nested-stage-mutator.*modified the cloud assembly/);

    const nestedApp = createApp([mutator('nested-template-mutator', ps => fs.writeFileSync(ps.find(p => p.endsWith('.nested.template.json'))!, 'tampered'))]);
    addRes(new NestedStack(new Stack(nestedApp, 'ParentStack'), 'ChildNested'));
    expect(() => nestedApp.synth()).toThrow(/nested-template-mutator.*modified the cloud assembly/);
  });
});
