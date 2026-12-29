import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Construct } from 'constructs';
import { Match, Template } from '../../assertions';
import * as iam from '../../aws-iam';
import * as cxschema from '../../cloud-assembly-schema';
import * as cdk from '../../core';
import { flattenMeta } from '../../core/test/util';
import * as cxapi from '../../cx-api';
import { Asset } from '../lib/asset';
import type { AssetProps } from '../lib/asset';

const SAMPLE_ASSET_DIR = path.join(__dirname, 'sample-asset-directory');
const SAMPLE_ASSET_HASH = '6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2';

test('simple use case', () => {
  const app = new cdk.App({
    context: {
      [cxapi.DISABLE_ASSET_STAGING_CONTEXT]: 'true',
      [cxapi.NEW_STYLE_STACK_SYNTHESIS_CONTEXT]: false,
    },
  });
  const stack = new cdk.Stack(app, 'MyStack');
  new Asset(stack, 'MyAsset', {
    path: SAMPLE_ASSET_DIR,
  });

  // verify that metadata contains an "aws:cdk:asset" entry with
  // the correct information
  const entry = stack.node.metadata.find(m => m.type === 'aws:cdk:asset');
  expect(entry).toBeTruthy();

  // verify that now the template contains parameters for this asset
  const session = app.synth();

  expect(stack.resolve(entry!.data)).toEqual({
    path: SAMPLE_ASSET_DIR,
    id: '6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2',
    packaging: 'zip',
    sourceHash: '6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2',
    s3BucketParameter: 'AssetParameters6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2S3Bucket50B5A10B',
    s3KeyParameter: 'AssetParameters6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2S3VersionKey1F7D75F9',
    artifactHashParameter: 'AssetParameters6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2ArtifactHash220DE9BD',
  });

  const template = JSON.parse(fs.readFileSync(path.join(session.directory, 'MyStack.template.json'), { encoding: 'utf-8' }));

  expect(template.Parameters.AssetParameters6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2S3Bucket50B5A10B.Type).toBe('String');
  expect(template.Parameters.AssetParameters6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2S3VersionKey1F7D75F9.Type).toBe('String');
});

test('verify that the app resolves tokens in metadata', () => {
  const app = new cdk.App({
    context: {
      [cxapi.NEW_STYLE_STACK_SYNTHESIS_CONTEXT]: false,
    },
  });
  const stack = new cdk.Stack(app, 'my-stack');
  const dirPath = path.resolve(__dirname, 'sample-asset-directory');

  new Asset(stack, 'MyAsset', {
    path: dirPath,
  });

  const synth = app.synth().getStackByName(stack.stackName);
  const meta = flattenMeta(synth.metadata || {});
  expect(meta).toMatchObject({
    '/my-stack': {
      'aws:cdk:asset': [{
        path: 'asset.6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2',
        id: '6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2',
        packaging: 'zip',
        sourceHash: '6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2',
        s3BucketParameter: 'AssetParameters6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2S3Bucket50B5A10B',
        s3KeyParameter: 'AssetParameters6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2S3VersionKey1F7D75F9',
        artifactHashParameter: 'AssetParameters6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2ArtifactHash220DE9BD',
      }],
    },
  });
});

test('"file" assets', () => {
  const app = new cdk.App({
    context: {
      [cxapi.NEW_STYLE_STACK_SYNTHESIS_CONTEXT]: false,
    },
  });
  const stack = new cdk.Stack(app);
  const filePath = path.join(__dirname, 'file-asset.txt');
  new Asset(stack, 'MyAsset', { path: filePath });
  const entry = stack.node.metadata.find(m => m.type === 'aws:cdk:asset');
  expect(entry).toBeTruthy();

  // synthesize first so "prepare" is called
  const template = Template.fromStack(stack);

  expect(stack.resolve(entry!.data)).toEqual({
    path: 'asset.78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197.txt',
    packaging: 'file',
    id: '78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197',
    sourceHash: '78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197',
    s3BucketParameter: 'AssetParameters78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197S3Bucket2C60F94A',
    s3KeyParameter: 'AssetParameters78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197S3VersionKey9482DC35',
    artifactHashParameter: 'AssetParameters78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197ArtifactHash22BFFA67',
  });

  // verify that now the template contains parameters for this asset
  expect(template.findParameters('AssetParameters78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197S3Bucket2C60F94A')
    .AssetParameters78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197S3Bucket2C60F94A.Type)
    .toBe('String');
  expect(template.findParameters('AssetParameters78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197S3VersionKey9482DC35')
    .AssetParameters78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197S3VersionKey9482DC35.Type)
    .toBe('String');
});

test('"readers" or "grantRead" can be used to grant read permissions on the asset to a principal', () => {
  const app = new cdk.App({
    context: {
      [cxapi.NEW_STYLE_STACK_SYNTHESIS_CONTEXT]: false,
    },
  });
  const stack = new cdk.Stack(app);
  const user = new iam.User(stack, 'MyUser');
  const group = new iam.Group(stack, 'MyGroup');

  const asset = new Asset(stack, 'MyAsset', {
    path: path.join(__dirname, 'sample-asset-directory'),
    readers: [user],
  });

  asset.grantRead(group);

  Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: {
      Version: '2012-10-17',
      Statement: [
        {
          Action: ['s3:GetObject*', 's3:GetBucket*', 's3:List*'],
          Effect: 'Allow',
          Resource: [
            { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':s3:::', { Ref: 'AssetParameters6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2S3Bucket50B5A10B' }]] },
            { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':s3:::', { Ref: 'AssetParameters6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2S3Bucket50B5A10B' }, '/*']] },
          ],
        },
      ],
    },
  });
});

test('fails if path is empty', () => {
  const stack = new cdk.Stack();
  expect(() => new Asset(stack, 'MyDirectory', {
    path: '',
  })).toThrow(/Asset path cannot be empty/);
});

test('fails if directory not found', () => {
  const stack = new cdk.Stack();
  expect(() => new Asset(stack, 'MyDirectory', {
    path: '/path/not/found/' + Math.random() * 999999,
  })).toThrow(/Cannot find asset/);
});

test('multiple assets under the same parent', () => {
  // GIVEN
  const stack = new cdk.Stack();

  // WHEN
  expect(() => new Asset(stack, 'MyDirectory1', { path: path.join(__dirname, 'sample-asset-directory') })).not.toThrow();
  expect(() => new Asset(stack, 'MyDirectory2', { path: path.join(__dirname, 'sample-asset-directory') })).not.toThrow();
});

test('isFile indicates if the asset represents a single file', () => {
  // GIVEN
  const stack = new cdk.Stack();

  // WHEN
  const directoryAsset = new Asset(stack, 'DirectoryAsset', {
    path: path.join(__dirname, 'sample-asset-directory'),
  });

  const fileAsset = new Asset(stack, 'FileAsset', {
    path: path.join(__dirname, 'sample-asset-directory', 'sample-asset-file.txt'),
  });

  // THEN
  expect(directoryAsset.isFile).toBe(false);
  expect(fileAsset.isFile).toBe(true);
});

test('isZipArchive indicates if the asset represents a .zip file (either explicitly or via ZipDirectory packaging)', () => {
  // GIVEN
  const stack = new cdk.Stack();

  // WHEN
  const nonZipAsset = new Asset(stack, 'NonZipAsset', {
    path: path.join(__dirname, 'sample-asset-directory', 'sample-asset-file.txt'),
  });

  const zipDirectoryAsset = new Asset(stack, 'ZipDirectoryAsset', {
    path: path.join(__dirname, 'sample-asset-directory'),
  });

  const zipFileAsset = new Asset(stack, 'ZipFileAsset', {
    path: path.join(__dirname, 'sample-asset-directory', 'sample-zip-asset.zip'),
  });

  const jarFileAsset = new Asset(stack, 'JarFileAsset', {
    path: path.join(__dirname, 'sample-asset-directory', 'sample-jar-asset.jar'),
  });

  // THEN
  expect(nonZipAsset.isZipArchive).toBe(false);
  expect(zipDirectoryAsset.isZipArchive).toBe(true);
  expect(zipFileAsset.isZipArchive).toBe(true);
  expect(jarFileAsset.isZipArchive).toBe(true);
});

test('addResourceMetadata can be used to add CFN metadata to resources', () => {
  // GIVEN
  const stack = new cdk.Stack();
  stack.node.setContext(cxapi.ASSET_RESOURCE_METADATA_ENABLED_CONTEXT, true);

  const location = path.join(__dirname, 'sample-asset-directory');
  const resource = new cdk.CfnResource(stack, 'MyResource', { type: 'My::Resource::Type' });
  const asset = new Asset(stack, 'MyAsset', { path: location });

  // WHEN
  asset.addResourceMetadata(resource, 'PropName');

  // THEN
  Template.fromStack(stack).hasResource('My::Resource::Type', {
    Metadata: {
      'aws:asset:path': 'asset.6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2',
      'aws:asset:is-bundled': false,
      'aws:asset:property': 'PropName',
    },
  });
});

test('asset metadata is only emitted if ASSET_RESOURCE_METADATA_ENABLED_CONTEXT is defined', () => {
  // GIVEN
  const stack = new cdk.Stack();

  const resource = new cdk.CfnResource(stack, 'MyResource', { type: 'My::Resource::Type' });
  const asset = new Asset(stack, 'MyAsset', { path: SAMPLE_ASSET_DIR });

  // WHEN
  asset.addResourceMetadata(resource, 'PropName');

  // THEN
  Template.fromStack(stack).hasResource('My::Resource::Type', Match.not({
    Metadata: {
      'aws:asset:path': SAMPLE_ASSET_DIR,
      'aws:asset:is-bundled': false,
      'aws:asset:property': 'PropName',
    },
  }));
});

test('assets have a display name based on their construct path', () => {
  // GIVEN
  const app = new cdk.App();
  const stack1 = new cdk.Stack(new cdk.Stage(app, 'Stage1'), 'Stack');
  const ctr1 = new Construct(stack1, 'Ctr');

  // WHEN
  new Asset(ctr1, 'MyAsset', { path: SAMPLE_ASSET_DIR });

  // THEN
  const assembly = app.synth();

  // Read the assets from the asset manifest
  for (const stageName of ['Stage1']) {
    const manifestArtifact = assembly.getNestedAssembly(`assembly-${stageName}`).artifacts.filter(cxapi.AssetManifestArtifact.isAssetManifestArtifact)[0];
    const manifest = JSON.parse(fs.readFileSync(manifestArtifact.file, { encoding: 'utf-8' }));

    expect(manifest.files[SAMPLE_ASSET_HASH]).toEqual(expect.objectContaining({
      displayName: 'Ctr/MyAsset',
    }));
  }
});

test('nested assemblies share assets: legacy synth edition', () => {
  // GIVEN
  const app = new cdk.App();
  const stack1 = new cdk.Stack(new cdk.Stage(app, 'Stage1'), 'Stack', { synthesizer: new cdk.LegacyStackSynthesizer() });
  const stack2 = new cdk.Stack(new cdk.Stage(app, 'Stage2'), 'Stack', { synthesizer: new cdk.LegacyStackSynthesizer() });

  // WHEN
  new Asset(stack1, 'MyAsset', { path: SAMPLE_ASSET_DIR });
  new Asset(stack2, 'MyAsset', { path: SAMPLE_ASSET_DIR });

  // THEN
  const assembly = app.synth();

  // Read the assets from the stack metadata
  for (const stageName of ['Stage1', 'Stage2']) {
    const stackArtifact = assembly.getNestedAssembly(`assembly-${stageName}`).artifacts.filter(isStackArtifact)[0];
    const assetMeta = stackArtifact.findMetadataByType(cxschema.ArtifactMetadataEntryType.ASSET);
    expect(assetMeta[0]).toEqual(
      expect.objectContaining({
        data: expect.objectContaining({
          packaging: 'zip',
          path: `../asset.${SAMPLE_ASSET_HASH}`,
        }),
      }),
    );
  }
});

test('nested assemblies share assets: default synth edition', () => {
  // GIVEN
  const app = new cdk.App();
  const stack1 = new cdk.Stack(new cdk.Stage(app, 'Stage1'), 'Stack', { synthesizer: new cdk.DefaultStackSynthesizer() });
  const stack2 = new cdk.Stack(new cdk.Stage(app, 'Stage2'), 'Stack', { synthesizer: new cdk.DefaultStackSynthesizer() });

  // WHEN
  new Asset(stack1, 'MyAsset', { path: SAMPLE_ASSET_DIR });
  new Asset(stack2, 'MyAsset', { path: SAMPLE_ASSET_DIR });

  // THEN
  const assembly = app.synth();

  // Read the asset manifests to verify the file paths
  for (const stageName of ['Stage1', 'Stage2']) {
    const manifestArtifact = assembly.getNestedAssembly(`assembly-${stageName}`).artifacts.filter(cxapi.AssetManifestArtifact.isAssetManifestArtifact)[0];
    const manifest = JSON.parse(fs.readFileSync(manifestArtifact.file, { encoding: 'utf-8' }));

    expect(manifest.files[SAMPLE_ASSET_HASH].source).toEqual({
      packaging: 'zip',
      path: `../asset.${SAMPLE_ASSET_HASH}`,
      symlinks: 'FOLLOW_INTERNAL_REJECT_EXTERNAL',
    });
  }
});

describe('allowExternalSymlinks', () => {
  function synthSymlinksMode(props: Partial<AssetProps>): string | undefined {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack');
    const asset = new Asset(stack, 'MyAsset', { path: SAMPLE_ASSET_DIR, ...props });
    return synthManifest(app).files[asset.assetHash].source.symlinks;
  }

  test.each([
    [{}, 'FOLLOW_INTERNAL_REJECT_EXTERNAL'],
    [{ followSymlinks: cdk.SymlinkFollowMode.ALWAYS }, 'FOLLOW_INTERNAL_REJECT_EXTERNAL'],
    [{ followSymlinks: cdk.SymlinkFollowMode.EXTERNAL }, 'FOLLOW_INTERNAL_REJECT_EXTERNAL'],
    [{ followSymlinks: cdk.SymlinkFollowMode.BLOCK_EXTERNAL }, 'FOLLOW_INTERNAL_REJECT_EXTERNAL'],
    [{ followSymlinks: cdk.SymlinkFollowMode.NEVER }, 'FOLLOW_ALL'],
    [{ allowExternalSymlinks: true }, 'FOLLOW_ALL'],
    [{ allowExternalSymlinks: false }, 'FOLLOW_INTERNAL_REJECT_EXTERNAL'],
    [{ followSymlinks: cdk.SymlinkFollowMode.NEVER, allowExternalSymlinks: false }, 'FOLLOW_INTERNAL_REJECT_EXTERNAL'],
    [{ followSymlinks: cdk.SymlinkFollowMode.ALWAYS, allowExternalSymlinks: true }, 'FOLLOW_ALL'],
  ])('props %j produce symlinks mode %s', (props, expected) => {
    expect(synthSymlinksMode(props)).toEqual(expected);
  });

  test.each([undefined, false, true])('single-file assets never get a symlinks setting (allowExternalSymlinks: %s)', (allowExternalSymlinks) => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack');
    const asset = new Asset(stack, 'MyAsset', { path: path.join(SAMPLE_ASSET_DIR, 'sample-asset-file.txt'), allowExternalSymlinks });

    const manifest = synthManifest(app);
    expect(manifest.files[asset.assetHash].source.packaging).toEqual('file');
    expect(manifest.files[asset.assetHash].source).not.toHaveProperty('symlinks');
  });

  test('allowExternalSymlinks: true changes the asset hash', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack');
    const a = new Asset(stack, 'A', { path: SAMPLE_ASSET_DIR });
    const b = new Asset(stack, 'B', { path: SAMPLE_ASSET_DIR, allowExternalSymlinks: true });
    expect(a.assetHash).not.toEqual(b.assetHash);

    // Both end up in the manifest with their own symlinks setting
    expect(synthManifest(app).files[a.assetHash].source.symlinks).toEqual('FOLLOW_INTERNAL_REJECT_EXTERNAL');
    expect(synthManifest(app).files[b.assetHash].source.symlinks).toEqual('FOLLOW_ALL');
  });

  test('allowExternalSymlinks: false does not change the asset hash', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'Stack');
    const a = new Asset(stack, 'A', { path: SAMPLE_ASSET_DIR });
    const b = new Asset(stack, 'B', { path: SAMPLE_ASSET_DIR, allowExternalSymlinks: false });
    expect(a.assetHash).toEqual(SAMPLE_ASSET_HASH);
    expect(b.assetHash).toEqual(SAMPLE_ASSET_HASH);
  });
});

function synthManifest(app: cdk.App): any {
  const assembly = app.synth();
  const manifestArtifact = assembly.artifacts.filter(cxapi.AssetManifestArtifact.isAssetManifestArtifact)[0];
  return JSON.parse(fs.readFileSync(manifestArtifact.file, { encoding: 'utf-8' }));
}

describe('staging', () => {
  // These tests chdir into a temp dir. Jest reuses the worker process across test
  // files, so restore cwd or later files (e.g. aws-s3/test/validation.test.ts,
  // which renders paths relative to cwd) fail depending on scheduling.
  let originalCwd: string;
  beforeEach(() => { originalCwd = process.cwd(); });
  afterEach(() => { process.chdir(originalCwd); });

  test('copy file assets under <outdir>/${fingerprint}.ext', () => {
    const tempdir = mkdtempSync();
    process.chdir(tempdir); // change current directory to somewhere in /tmp

    // GIVEN
    const app = new cdk.App({ outdir: tempdir });
    const stack = new cdk.Stack(app, 'stack');

    // WHEN
    new Asset(stack, 'ZipFile', {
      path: path.join(SAMPLE_ASSET_DIR, 'sample-zip-asset.zip'),
    });

    new Asset(stack, 'TextFile', {
      path: path.join(SAMPLE_ASSET_DIR, 'sample-asset-file.txt'),
    });

    // THEN
    app.synth();
    expect(fs.existsSync(tempdir)).toBe(true);
    expect(fs.existsSync(path.join(tempdir, 'asset.a7a79cdf84b802ea8b198059ff899cffc095a1b9606e919f98e05bf80779756b.zip'))).toBe(true);
  });

  test('copy directory under .assets/fingerprint/**', () => {
    const tempdir = mkdtempSync();
    process.chdir(tempdir); // change current directory to somewhere in /tmp

    // GIVEN
    const app = new cdk.App({ outdir: tempdir });
    const stack = new cdk.Stack(app, 'stack');

    // WHEN
    new Asset(stack, 'ZipDirectory', {
      path: SAMPLE_ASSET_DIR,
    });

    // THEN
    app.synth();
    expect(fs.existsSync(tempdir)).toBe(true);
    const hash = 'asset.6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2';
    expect(fs.existsSync(path.join(tempdir, hash, 'sample-asset-file.txt'))).toBe(true);
    expect(fs.existsSync(path.join(tempdir, hash, 'sample-jar-asset.jar'))).toBe(true);
    expect(() => fs.readdirSync(tempdir)).not.toThrow();
  });

  test('staging path is relative if the dir is below the working directory', () => {
    // GIVEN
    const tempdir = mkdtempSync();
    process.chdir(tempdir); // change current directory to somewhere in /tmp

    const staging = '.my-awesome-staging-directory';
    const app = new cdk.App({
      outdir: staging,
      context: {
        [cxapi.ASSET_RESOURCE_METADATA_ENABLED_CONTEXT]: 'true',
      },
    });

    const stack = new cdk.Stack(app, 'stack');

    const resource = new cdk.CfnResource(stack, 'MyResource', { type: 'My::Resource::Type' });
    const asset = new Asset(stack, 'MyAsset', { path: SAMPLE_ASSET_DIR });

    // WHEN
    asset.addResourceMetadata(resource, 'PropName');

    const template = Template.fromStack(stack);
    expect(template.findResources('My::Resource::Type').MyResource.Metadata).toEqual({
      'aws:asset:path': 'asset.6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2',
      'aws:asset:is-bundled': false,
      'aws:asset:property': 'PropName',
    });
  });

  test('if staging is disabled, asset path is absolute', () => {
    // GIVEN
    const staging = path.resolve(mkdtempSync());
    const app = new cdk.App({
      outdir: staging,
      context: {
        [cxapi.DISABLE_ASSET_STAGING_CONTEXT]: 'true',
        [cxapi.ASSET_RESOURCE_METADATA_ENABLED_CONTEXT]: 'true',
      },
    });

    const stack = new cdk.Stack(app, 'stack');

    const resource = new cdk.CfnResource(stack, 'MyResource', { type: 'My::Resource::Type' });
    const asset = new Asset(stack, 'MyAsset', { path: SAMPLE_ASSET_DIR });

    // WHEN
    asset.addResourceMetadata(resource, 'PropName');

    const template = Template.fromStack(stack);
    expect(template.findResources('My::Resource::Type').MyResource.Metadata).toEqual({
      'aws:asset:path': SAMPLE_ASSET_DIR,
      'aws:asset:is-bundled': false,
      'aws:asset:property': 'PropName',
    });
  });

  test('cdk metadata points to staged asset', () => {
    // GIVEN
    const app = new cdk.App({
      context: {
        [cxapi.NEW_STYLE_STACK_SYNTHESIS_CONTEXT]: false,
      },
    });
    const stack = new cdk.Stack(app, 'stack');
    new Asset(stack, 'MyAsset', { path: SAMPLE_ASSET_DIR });

    // WHEN
    const session = app.synth();
    const artifact = session.getStackByName(stack.stackName);
    const metadata = flattenMeta(artifact.metadata || {});
    expect(metadata).toMatchObject({
      '/stack': {
        'aws:cdk:asset': [
          {
            path: 'asset.6b84b87243a4a01c592d78e1fd3855c4bfef39328cd0a450cc97e81717fea2a2',
          },
        ],
      },
    });
  });
});

function mkdtempSync() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'assets.test'));
}

function isStackArtifact(x: any): x is cxapi.CloudFormationStackArtifact {
  return x instanceof cxapi.CloudFormationStackArtifact;
}
