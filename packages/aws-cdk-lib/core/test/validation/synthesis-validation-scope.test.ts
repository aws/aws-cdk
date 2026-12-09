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
  const addRes = (scope: Stack) => new CfnResource(scope, 'DefaultResource', { type: 'Test::Resource::Fake', properties: { result: 'success' } });
  const seedFile = (filePath: string, content: string) => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  };
  const mutatorPlugin = (name: string, fn: (templatePaths: string[]) => void): IPolicyValidationPluginBeta1 => ({
    name,
    validate(ctx) { fn(ctx.templatePaths); return { success: true, violations: [] }; },
  });

  test('ignores stale asset directories, stale templates, and stale nested stages in outdir', () => {
    const staleAssetFile = path.join(outdir, 'asset.stale-prior-run', 'nested', 'payload.txt');
    const staleTemplate = path.join(outdir, 'OldDeletedStack.template.json');
    const staleNestedStageFile = path.join(outdir, 'assembly-RemovedStage', 'OldStageStack.template.json');
    seedFile(staleAssetFile, 'stale');
    seedFile(staleTemplate, '{}');
    seedFile(staleNestedStageFile, '{}');

    const app = createApp([mutatorPlugin('stale-cleanup-plugin', () => {
      fs.writeFileSync(staleAssetFile, 'mutated');
      fs.unlinkSync(staleTemplate);
      fs.rmSync(path.dirname(staleNestedStageFile), { recursive: true, force: true });
    })]);
    addRes(new Stack(app, 'CurrentStack'));
    expect(() => app.synth()).not.toThrow();
  });

  test.each(['modify', 'delete'] as const)('catches plugin attempting to %s current-assembly directory asset file', (action) => {
    const assetFile = path.join(outdir, 'asset.active-dir', 'subdir', 'handler.js');
    seedFile(assetFile, 'exports.handler = () => {};');
    const app = createApp([mutatorPlugin('dir-asset-mutator', () => {
      if (action === 'modify') { fs.writeFileSync(assetFile, 'tampered'); } else { fs.unlinkSync(assetFile); }
    })]);
    const stack = new Stack(app, 'Stack');
    addRes(stack);
    stack.synthesizer.addFileAsset({ fileName: 'asset.active-dir', packaging: FileAssetPackaging.ZIP_DIRECTORY, sourceHash: 'active-dir-hash' });
    expect(() => app.synth()).toThrow(/dir-asset-mutator.*modified the cloud assembly/);
  });

  test.each(['asset-file', 'asset-manifest', 'stack-metadata', 'tree', 'manifest'] as const)(
    'catches plugin modifying current-assembly %s artifact',
    (target) => {
      const stagedAsset = path.join(outdir, 'asset.single.txt');
      fs.writeFileSync(stagedAsset, 'original');
      const targetByKind: Record<typeof target, string> = {
        'asset-file': stagedAsset,
        'asset-manifest': path.join(outdir, 'Stack.assets.json'),
        'stack-metadata': path.join(outdir, 'Stack.metadata.json'),
        'tree': path.join(outdir, 'tree.json'),
        'manifest': path.join(outdir, 'manifest.json'),
      };
      const app = createApp([mutatorPlugin('artifact-mutator', () => fs.writeFileSync(targetByKind[target], 'tampered'))]);
      const stack = new Stack(app, 'Stack');
      addRes(stack);
      stack.node.addMetadata('custom:key', 'custom-value');
      stack.synthesizer.addFileAsset({ fileName: 'asset.single.txt', packaging: FileAssetPackaging.FILE, sourceHash: 'single-file-hash' });
      expect(() => app.synth()).toThrow(/artifact-mutator.*modified the cloud assembly/);
    },
  );

  test('catches plugin modifying docker build context, shared Stage asset, and NestedStack template', () => {
    const contextFile = path.join(outdir, 'asset.docker-context', 'config.json');
    seedFile(path.join(outdir, 'asset.docker-dir', 'Dockerfile'), 'FROM scratch\n');
    seedFile(contextFile, '{"env":"prod"}');
    const dockerApp = createApp([mutatorPlugin('docker-context-mutator', () => fs.writeFileSync(contextFile, 'tampered'))]);
    const dockerStack = new Stack(dockerApp, 'Stack');
    addRes(dockerStack);
    dockerStack.synthesizer.addDockerImageAsset({
      directoryName: 'asset.docker-dir',
      sourceHash: 'docker-dir-hash',
      dockerBuildContexts: { extra: 'asset.docker-context' },
    });
    expect(() => dockerApp.synth()).toThrow(/docker-context-mutator.*modified the cloud assembly/);

    const sharedAsset = path.join(outdir, 'asset.nested-stage.txt');
    fs.writeFileSync(sharedAsset, 'stage asset');
    const stageApp = createApp([]);
    const stagePlugin = mutatorPlugin('nested-stage-mutator', () => fs.writeFileSync(sharedAsset, 'tampered'));
    const stage = new Stage(stageApp, 'ChildStage', { policyValidationBeta1: [stagePlugin] });
    const stageStack = new Stack(stage, 'StageStack');
    addRes(stageStack);
    const relAsset = path.join('..', 'asset.nested-stage.txt');
    stageStack.synthesizer.addFileAsset({ fileName: relAsset, packaging: FileAssetPackaging.FILE, sourceHash: 'nested-stage-hash' });
    expect(() => stageApp.synth()).toThrow(/nested-stage-mutator.*modified the cloud assembly/);

    const nestedPlugin = mutatorPlugin('nested-template-mutator', (paths) => {
      fs.writeFileSync(paths.find(p => p.endsWith('.nested.template.json'))!, 'tampered');
    });
    const nestedApp = createApp([nestedPlugin]);
    addRes(new NestedStack(new Stack(nestedApp, 'ParentStack'), 'ChildNested'));
    expect(() => nestedApp.synth()).toThrow(/nested-template-mutator.*modified the cloud assembly/);
  });

  test('does not hash external asset paths outside outdir or treat "." as outdir walk', () => {
    const externalDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdk-external-src-'));
    try {
      const externalFile = path.join(externalDir, 'source.txt');
      const staleAssetFile = path.join(outdir, 'asset.stale-with-dot', 'file.txt');
      seedFile(externalFile, 'external source');
      seedFile(staleAssetFile, 'stale payload');
      const app = createApp([mutatorPlugin('external-touching-plugin', () => {
        fs.writeFileSync(externalFile, 'modified outside outdir');
        fs.writeFileSync(staleAssetFile, 'modified stale asset');
      })]);
      const stack = new Stack(app, 'Stack');
      addRes(stack);
      stack.synthesizer.addFileAsset({ fileName: externalFile, packaging: FileAssetPackaging.FILE, sourceHash: 'external-hash' });
      stack.synthesizer.addFileAsset({ fileName: '.', packaging: FileAssetPackaging.ZIP_DIRECTORY, sourceHash: 'dot-self-hash' });
      expect(() => app.synth()).not.toThrow();
    } finally {
      fs.rmSync(externalDir, { recursive: true, force: true });
    }
  });
});
