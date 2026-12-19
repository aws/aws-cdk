import type { Construct } from 'constructs';
import type { Architecture } from './architecture';
import type { AssetImageCodeProps, EcrImageCodeProps, Code } from './code';
import { AssetImageCode, EcrImageCode } from './code';
import type { FunctionOptions } from './function';
import { Function } from './function';
import { Handler } from './handler';
import { Runtime } from './runtime';
import type * as ecr from '../../aws-ecr';
import { Platform } from '../../aws-ecr-assets';
import { addConstructMetadata } from '../../core/lib/metadata-resource';
import { propertyInjectable } from '../../core/lib/prop-injectable';

/**
 * Properties to configure a new DockerImageFunction construct.
 */
export interface DockerImageFunctionProps extends FunctionOptions {
  /**
   * The source code of your Lambda function. You can point to a file in an
   * Amazon Simple Storage Service (Amazon S3) bucket or specify your source
   * code as inline text.
   */
  readonly code: DockerImageCode;
}

/**
 * Code property for the DockerImageFunction construct
 */
export abstract class DockerImageCode {
  /**
   * Use an existing ECR image as the Lambda code.
   * @param repository - the ECR repository that the image is in
   * @param props - properties to further configure the selected image
   */
  public static fromEcr(repository: ecr.IRepository, props?: EcrImageCodeProps): DockerImageCode {
    return {
      _bind() {
        return new EcrImageCode(repository, props);
      },
    };
  }

  /**
   * Create an ECR image from the specified asset and bind it as the Lambda code.
   * @param directory - the directory from which the asset must be created
   * @param props - properties to further configure the selected image
   */
  public static fromImageAsset(directory: string, props: AssetImageCodeProps = {}): DockerImageCode {
    return {
      _bind(architecture?: Architecture) {
        return new AssetImageCode(directory, {
          // determine the platform from `architecture`.
          ...architecture?.dockerPlatform ? { platform: Platform.custom(architecture.dockerPlatform) } : {},
          ...props,
        });
      },
    };
  }

  /**
   * Produce a `Code` instance from this `DockerImageCode`.
   * @internal
   */
  public abstract _bind(architecture?: Architecture): Code;
}

/**
 * Create a lambda function where the handler is a docker image
 */
@propertyInjectable
export class DockerImageFunction extends Function {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-lambda.DockerImageFunction';

  constructor(scope: Construct, id: string, props: DockerImageFunctionProps) {
    super(scope, id, {
      ...props,
      handler: Handler.FROM_IMAGE,
      runtime: Runtime.FROM_IMAGE,
      code: props.code._bind(props.architecture),
    });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);
  }
}
