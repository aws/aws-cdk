/**
 * This file asserts that it is possible to write a custom stacksynthesizer that will synthesize
 * ONE thing to the asset manifest, while returning another thing (including tokens) to the
 * CloudFormation template -- without reaching into the library internals
 */

import * as path from 'path';
import { Template } from '../../assertions';
import type { FileAssetSource, FileAssetLocation, DockerImageAssetSource, DockerImageAssetLocation, ISynthesisSession } from '../../core';
import { StackSynthesizer, App, Stack, AssetManifestBuilder, CfnParameter, CfnResource } from '../../core';
import { UnscopedValidationError } from '../../core/lib/errors';
import { lit } from '../../core/lib/private/literal-string';
import type { AssetManifestArtifact } from '../../cx-api';
import { Asset } from '../lib';

test('use custom synthesizer', () => {
  // GIVEN
  const app = new App();
  const stack = new Stack(app, 'Stack', {
    synthesizer: new CustomSynthesizer(),
  });

  // WHEN
  const asset = new Asset(stack, 'MyAsset', {
    path: path.join(__dirname, 'file-asset.txt'),
  });
  new CfnResource(stack, 'TestResource', {
    type: 'CDK::TestResource',
    properties: {
      Bucket: asset.s3BucketName,
      ObjectKey: asset.s3ObjectKey,
      S3Url: asset.s3ObjectUrl,
      HttpUrl: asset.httpUrl,
    },
  });

  // THEN
  const assembly = app.synth();
  const stackArtifact = assembly.getStackArtifact(stack.artifactId);
  const assetArtifact = stackArtifact.dependencies[0] as AssetManifestArtifact;

  const stackTemplate = Template.fromJSON(stackArtifact.template);
  stackTemplate.hasResourceProperties('CDK::TestResource', {
    Bucket: { 'Fn::Sub': '${BucketName}' },
    ObjectKey: '78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197.txt',
    S3Url: { 'Fn::Sub': 's3://${BucketName}/78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197.txt' },
    HttpUrl: { 'Fn::Sub': 'https://s3.${AWS::Region}.${AWS::URLSuffix}/${BucketName}/78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197.txt' },
  });

  expect(assetArtifact.contents).toEqual(expect.objectContaining({
    files: expect.objectContaining({
      '78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197': {
        destinations: {
          'current_account-current_region-6191c755': {
            bucketName: 'write-bucket',
            objectKey: '78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197.txt',
          },
        },
        source: {
          packaging: 'file',
          path: 'asset.78add9eaf468dfa2191da44a7da92a21baba4c686cf6053d772556768ef21197.txt',
        },
      },
    }),
  }));
});

test.each([
  [undefined, 'MyAsset'],
  ['Some name', 'Some name'],
])('when input display name is %p, passes display name %p to synthesizer', (given, expected) => {
  // GIVEN
  const app = new App();
  const stack = new Stack(app, 'Stack', {
    synthesizer: new CustomSynthesizer(),
  });
  const addFileAsset = jest.spyOn(CustomSynthesizer.prototype, 'addFileAsset');

  // WHEN
  new Asset(stack, 'MyAsset', {
    path: path.join(__dirname, 'file-asset.txt'),
    displayName: given,
  });

  // THEN
  expect(addFileAsset).toHaveBeenCalledWith(expect.objectContaining({
    displayName: expected,
  }));

  addFileAsset.mockRestore();
});

test('fails when the synthesizer returns a non-string bucketName', () => {
  // GIVEN
  const app = new App();
  const stack = new Stack(app, 'Stack', {
    synthesizer: new StubSynthesizer(),
  });

  // THEN
  expect(() => new Asset(stack, 'MyAsset', {
    path: path.join(__dirname, 'file-asset.txt'),
  })).toThrow('StubSynthesizer.addFileAsset(): bucketName should be a string');
});

class StubSynthesizer extends StackSynthesizer {
  addFileAsset(asset: FileAssetSource): FileAssetLocation {
    void(asset);
    return {
      bucketName: { 'Fn::Join': ['', ['bucket']] },
      objectKey: 'object-key',
      s3ObjectUrl: 's3://bucket/object-key',
      httpUrl: 'https://bucket.s3.amazonaws.com/object-key',
    } as unknown as FileAssetLocation;
  }

  addDockerImageAsset(asset: DockerImageAssetSource): DockerImageAssetLocation {
    void(asset);
    throw new UnscopedValidationError(lit`DockerImagesSupportedHere`, 'Docker images are not supported here');
  }

  synthesize(session: ISynthesisSession): void {
    this.synthesizeTemplate(session);
  }
}

class CustomSynthesizer extends StackSynthesizer {
  private readonly manifest = new AssetManifestBuilder();
  private parameter?: CfnParameter;

  override bind(stack: Stack) {
    super.bind(stack);

    this.parameter = new CfnParameter(stack, 'BucketName');
  }

  addFileAsset(asset: FileAssetSource): FileAssetLocation {
    const dest = this.manifest.defaultAddFileAsset(this.boundStack, asset, {
      bucketName: 'write-bucket',
    });
    return this.cloudFormationLocationFromFileAsset({
      ...dest,
      bucketName: ['${', this.parameter!.logicalId, '}'].join(''),
    });
  }

  addDockerImageAsset(asset: DockerImageAssetSource): DockerImageAssetLocation {
    void(asset);
    throw new UnscopedValidationError(lit`DockerImagesSupportedHere`, 'Docker images are not supported here');
  }

  synthesize(session: ISynthesisSession): void {
    const templateAsset = this.addFileAsset(this.synthesizeTemplate(session));
    const assetManifestId = this.manifest.emitManifest(this.boundStack, session);

    this.emitArtifact(session, {
      stackTemplateAssetObjectUrl: templateAsset.s3ObjectUrlWithPlaceholders,
      additionalDependencies: [assetManifestId],
    });
  }
}
