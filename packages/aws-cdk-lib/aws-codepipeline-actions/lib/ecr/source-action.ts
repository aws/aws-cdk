import type { Construct } from 'constructs';
import * as codepipeline from '../../../aws-codepipeline';
import { Rule } from '../../../aws-events';
import * as targets from '../../../aws-events-targets';
import * as iam from '../../../aws-iam';
import { Names } from '../../../core';
import type { IRepositoryRef } from '../../../interfaces/generated/aws-ecr-interfaces.generated';
import { Action } from '../action';
import { sourceArtifactBounds } from '../common';

/**
 * The CodePipeline variables emitted by the ECR source Action.
 */
export interface EcrSourceVariables {
  /** The identifier of the registry. In ECR, this is usually the ID of the AWS account owning it. */
  readonly registryId: string;

  /** The physical name of the repository that this action tracks. */
  readonly repositoryName: string;

  /** The digest of the current image, in the form '`<digest type>`:`<digest value>`'. */
  readonly imageDigest: string;

  /** The Docker tag of the current image. */
  readonly imageTag: string;

  /** The full ECR Docker URI of the current image. */
  readonly imageUri: string;
}

/**
 * Construction properties of `EcrSourceAction`.
 */
export interface EcrSourceActionProps extends codepipeline.CommonAwsActionProps {
  /**
   * The AWS account ID of the registry whose image push events trigger the pipeline.
   *
   * Filters the account field of native ECR Image Action events. This does not
   * configure cross-account event forwarding or change the source repository.
   *
   * @default - events are not filtered by registry account ID
   */
  readonly registryId?: string;

  /**
   * The image tag that will be checked for changes.
   *
   * It is not possible to trigger on changes to more than one tag.
   *
   * @default 'latest'
   */
  readonly imageTag?: string;

  /**
   *
   */
  readonly output: codepipeline.Artifact;

  /**
   * The repository that will be watched for changes.
   */
  readonly repository: IRepositoryRef;
}

/**
 * The ECR Repository source CodePipeline Action.
 *
 * Will trigger the pipeline as soon as the target tag in the repository
 * changes, using native ECR Image Action events from Amazon EventBridge.
 */
export class EcrSourceAction extends Action {
  private readonly props: EcrSourceActionProps;

  constructor(props: EcrSourceActionProps) {
    super({
      ...props,
      category: codepipeline.ActionCategory.SOURCE,
      provider: 'ECR',
      artifactBounds: sourceArtifactBounds(),
      outputs: [props.output],
    });

    this.props = props;
  }

  /** The variables emitted by this action. */
  public get variables(): EcrSourceVariables {
    return {
      registryId: this.variableExpression('RegistryId'),
      repositoryName: this.variableExpression('RepositoryName'),
      imageDigest: this.variableExpression('ImageDigest'),
      imageTag: this.variableExpression('ImageTag'),
      imageUri: this.variableExpression('ImageURI'),
    };
  }

  protected bound(scope: Construct, stage: codepipeline.IStage, options: codepipeline.ActionBindOptions):
  codepipeline.ActionConfig {
    options.role.addToPrincipalPolicy(new iam.PolicyStatement({
      actions: ['ecr:DescribeImages'],
      resources: [this.props.repository.repositoryRef.repositoryArn],
    }));

    new Rule(scope, Names.nodeUniqueId(stage.pipeline.node) + 'SourceEventRule', {
      targets: [
        new targets.CodePipeline(stage.pipeline),
      ],
      eventPattern: {
        account: this.props.registryId !== undefined ? [this.props.registryId] : undefined,
        detailType: ['ECR Image Action'],
        source: ['aws.ecr'],
        detail: {
          'result': ['SUCCESS'],
          'repository-name': [this.props.repository.repositoryRef.repositoryName],
          'image-tag': this.props.imageTag === '' ? undefined : [this.props.imageTag ?? 'latest'],
          'action-type': ['PUSH'],
        },
      },
    });

    // the Action Role also needs to write to the Pipeline's bucket
    options.bucket.grantWrite(options.role);

    return {
      configuration: {
        RepositoryName: this.props.repository.repositoryRef.repositoryName,
        ImageTag: this.props.imageTag ? this.props.imageTag : undefined, // `''` is falsy in JS/TS
      },
    };
  }
}
