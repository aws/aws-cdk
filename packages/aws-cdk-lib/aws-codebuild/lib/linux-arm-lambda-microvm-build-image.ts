import type { BuildSpec } from './build-spec';
import { ComputeType } from './compute-type';
import { isMicrovmComputeType } from './is-microvm-compute-type';
import { runScriptLinuxBuildSpec } from './private/run-script-linux-build-spec';
import type { BuildEnvironment, IBuildImage } from './project';

/**
 * Construction properties of `LinuxArmLambdaMicrovmBuildImage`.
 * Module-private, as the constructor of `LinuxArmLambdaMicrovmBuildImage` is private.
 */
interface LinuxArmLambdaMicrovmBuildImageProps {
  readonly imageId: string;
}

/**
 * A CodeBuild image running aarch64 Lambda MicroVM.
 *
 * This class has a bunch of public constants that represent the CodeBuild aarch64 Lambda MicroVM images.
 * Unlike Lambda compute, Lambda MicroVM compute supports Docker (use the `privileged` environment property)
 * and build timeouts of up to 8 hours.
 *
 * @see https://docs.aws.amazon.com/codebuild/latest/userguide/lambda-microvm.html
 * @see https://docs.aws.amazon.com/codebuild/latest/userguide/lambda-microvm-compute-images.html
 */
export class LinuxArmLambdaMicrovmBuildImage implements IBuildImage {
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:dotnet10` build image. */
  public static readonly AMAZON_LINUX_2023_DOTNET_10 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:dotnet10');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:go1.26` build image. */
  public static readonly AMAZON_LINUX_2023_GO_1_26 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:go1.26');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:go1.27` build image. */
  public static readonly AMAZON_LINUX_2023_GO_1_27 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:go1.27');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:corretto11` build image. */
  public static readonly AMAZON_LINUX_2023_CORRETTO_11 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:corretto11');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:corretto17` build image. */
  public static readonly AMAZON_LINUX_2023_CORRETTO_17 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:corretto17');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:corretto21` build image. */
  public static readonly AMAZON_LINUX_2023_CORRETTO_21 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:corretto21');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:corretto25` build image. */
  public static readonly AMAZON_LINUX_2023_CORRETTO_25 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:corretto25');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:nodejs22` build image. */
  public static readonly AMAZON_LINUX_2023_NODE_22 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:nodejs22');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:nodejs24` build image. */
  public static readonly AMAZON_LINUX_2023_NODE_24 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:nodejs24');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:nodejs26` build image. */
  public static readonly AMAZON_LINUX_2023_NODE_26 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:nodejs26');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:python3.11` build image. */
  public static readonly AMAZON_LINUX_2023_PYTHON_3_11 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:python3.11');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:python3.12` build image. */
  public static readonly AMAZON_LINUX_2023_PYTHON_3_12 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:python3.12');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:python3.13` build image. */
  public static readonly AMAZON_LINUX_2023_PYTHON_3_13 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:python3.13');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:python3.14` build image. */
  public static readonly AMAZON_LINUX_2023_PYTHON_3_14 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:python3.14');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:python3.15` build image. */
  public static readonly AMAZON_LINUX_2023_PYTHON_3_15 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:python3.15');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:ruby3.4` build image. */
  public static readonly AMAZON_LINUX_2023_RUBY_3_4 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:ruby3.4');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:ruby4.0` build image. */
  public static readonly AMAZON_LINUX_2023_RUBY_4_0 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:ruby4.0');
  /** The `aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:rust1.99` build image. */
  public static readonly AMAZON_LINUX_2023_RUST_1_99 = LinuxArmLambdaMicrovmBuildImage.fromCodeBuildImageId('aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:rust1.99');

  /**
   * Uses a Docker image provided by CodeBuild.
   *
   * NOTE: In Lambda MicroVM compute, since only specified images can be used, this method is set to private.
   *
   * @see https://docs.aws.amazon.com/codebuild/latest/userguide/lambda-microvm-compute-images.html
   *
   * @param id - The image identifier
   * @example 'aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:nodejs26'
   * @returns A Docker image provided by CodeBuild.
   */
  private static fromCodeBuildImageId(id: string): IBuildImage {
    return new LinuxArmLambdaMicrovmBuildImage({
      imageId: id,
    });
  }

  public readonly type = 'ARM_LAMBDA_MICROVM';
  public readonly defaultComputeType = ComputeType.MICROVM_BASE_2GB;
  public readonly imageId: string;

  private constructor(props: LinuxArmLambdaMicrovmBuildImageProps) {
    this.imageId = props.imageId;
  }

  public validate(buildEnvironment: BuildEnvironment): string[] {
    const errors = [];

    if (buildEnvironment.computeType && !isMicrovmComputeType(buildEnvironment.computeType)) {
      errors.push([
        'Lambda MicroVM images only support Lambda MicroVM ComputeTypes between',
        `'${ComputeType.MICROVM_BASE_512MB}'`,
        'and',
        `'${ComputeType.MICROVM_BASE_8GB}',`,
        `got '${buildEnvironment.computeType}'`,
      ].join(' '));
    }

    if (buildEnvironment.hostKernel) {
      errors.push('Lambda MicroVM images do not support host kernel selection');
    }

    if (buildEnvironment.fleet) {
      errors.push('Lambda MicroVM images do not support fleets');
    }

    if (buildEnvironment.dockerServer) {
      errors.push('Lambda MicroVM images do not support a Docker server');
    }

    return errors;
  }

  public runScriptBuildspec(entrypoint: string): BuildSpec {
    return runScriptLinuxBuildSpec(entrypoint);
  }
}
