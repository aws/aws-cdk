import { Match, Template } from '../../assertions';
import * as codecommit from '../../aws-codecommit';
import * as ec2 from '../../aws-ec2';
import * as s3 from '../../aws-s3';
import * as cdk from '../../core';
import * as codebuild from '../lib';

// The bundled CloudFormation validator does not know the Lambda MicroVM environment and compute types yet.
function newMicrovmStack(): cdk.Stack {
  const stack = new cdk.Stack();
  cdk.Validations.of(stack).acknowledge({
    id: 'CloudFormation-Validate::W3030',
    reason: 'Lambda MicroVM values are not in the validator schema yet',
  });
  return stack;
}

describe('Linux ARM Lambda MicroVM build image', () => {
  test('has type ARM_LAMBDA_MICROVM and default ComputeType MICROVM_BASE_2GB', () => {
    const stack = newMicrovmStack();
    new codebuild.PipelineProject(stack, 'Project', {
      environment: {
        buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CodeBuild::Project', {
      Environment: {
        Type: 'ARM_LAMBDA_MICROVM',
        ComputeType: 'BUILD_MICROVM_BASE_2GB',
        Image: 'aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:nodejs26',
        PrivilegedMode: false,
        ImagePullCredentialsType: Match.absent(),
      },
    });
  });

  test.each([
    [codebuild.ComputeType.MICROVM_BASE_512MB, 'BUILD_MICROVM_BASE_512MB'],
    [codebuild.ComputeType.MICROVM_BASE_1GB, 'BUILD_MICROVM_BASE_1GB'],
    [codebuild.ComputeType.MICROVM_BASE_2GB, 'BUILD_MICROVM_BASE_2GB'],
    [codebuild.ComputeType.MICROVM_BASE_4GB, 'BUILD_MICROVM_BASE_4GB'],
    [codebuild.ComputeType.MICROVM_BASE_8GB, 'BUILD_MICROVM_BASE_8GB'],
  ])('can be used with ComputeType %s', (computeType, expected) => {
    const stack = newMicrovmStack();
    new codebuild.PipelineProject(stack, 'Project', {
      environment: {
        computeType,
        buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_PYTHON_3_15,
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CodeBuild::Project', {
      Environment: {
        Type: 'ARM_LAMBDA_MICROVM',
        ComputeType: expected,
      },
    });
  });

  const images: Array<[keyof typeof codebuild.LinuxArmLambdaMicrovmBuildImage, string]> = [
    ['AMAZON_LINUX_2023_DOTNET_10', 'dotnet10'],
    ['AMAZON_LINUX_2023_GO_1_26', 'go1.26'],
    ['AMAZON_LINUX_2023_GO_1_27', 'go1.27'],
    ['AMAZON_LINUX_2023_CORRETTO_11', 'corretto11'],
    ['AMAZON_LINUX_2023_CORRETTO_17', 'corretto17'],
    ['AMAZON_LINUX_2023_CORRETTO_21', 'corretto21'],
    ['AMAZON_LINUX_2023_CORRETTO_25', 'corretto25'],
    ['AMAZON_LINUX_2023_NODE_22', 'nodejs22'],
    ['AMAZON_LINUX_2023_NODE_24', 'nodejs24'],
    ['AMAZON_LINUX_2023_NODE_26', 'nodejs26'],
    ['AMAZON_LINUX_2023_PYTHON_3_11', 'python3.11'],
    ['AMAZON_LINUX_2023_PYTHON_3_12', 'python3.12'],
    ['AMAZON_LINUX_2023_PYTHON_3_13', 'python3.13'],
    ['AMAZON_LINUX_2023_PYTHON_3_14', 'python3.14'],
    ['AMAZON_LINUX_2023_PYTHON_3_15', 'python3.15'],
    ['AMAZON_LINUX_2023_RUBY_3_4', 'ruby3.4'],
    ['AMAZON_LINUX_2023_RUBY_4_0', 'ruby4.0'],
    ['AMAZON_LINUX_2023_RUST_1_99', 'rust1.99'],
  ];

  test.each(images)('%s has the correct image id', (constant, tag) => {
    expect(codebuild.LinuxArmLambdaMicrovmBuildImage[constant].imageId)
      .toEqual(`aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:${tag}`);
  });

  test('can be used in conjunction with privileged, a long timeout, a queued timeout and an S3 cache', () => {
    const stack = newMicrovmStack();
    new codebuild.PipelineProject(stack, 'Project', {
      timeout: cdk.Duration.hours(8),
      queuedTimeout: cdk.Duration.minutes(30),
      cache: codebuild.Cache.bucket(new s3.Bucket(stack, 'Bucket')),
      environment: {
        privileged: true,
        buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CodeBuild::Project', {
      TimeoutInMinutes: 480,
      QueuedTimeoutInMinutes: 30,
      Cache: Match.objectLike({ Type: 'S3' }),
      Environment: {
        Type: 'ARM_LAMBDA_MICROVM',
        PrivilegedMode: true,
      },
    });
  });

  test('can be used in conjunction with the badge property', () => {
    const stack = newMicrovmStack();
    new codebuild.Project(stack, 'Project', {
      badge: true,
      source: codebuild.Source.codeCommit({
        repository: codecommit.Repository.fromRepositoryName(stack, 'Repo', 'repo-name'),
      }),
      environment: {
        buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CodeBuild::Project', {
      BadgeEnabled: true,
      Environment: {
        Type: 'ARM_LAMBDA_MICROVM',
      },
    });
  });

  describe('timeout', () => {
    test.each([5, 60, 480])('can be set to %d minutes', (minutes) => {
      const stack = newMicrovmStack();
      new codebuild.PipelineProject(stack, 'Project', {
        timeout: cdk.Duration.minutes(minutes),
        environment: {
          buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
        },
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CodeBuild::Project', {
        TimeoutInMinutes: minutes,
      });
    });

    test.each([4, 481])('fails when set to %d minutes', (minutes) => {
      const stack = new cdk.Stack();

      expect(() => {
        new codebuild.PipelineProject(stack, 'Project', {
          timeout: cdk.Duration.minutes(minutes),
          environment: {
            buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
          },
        });
      }).toThrow(new RegExp(`Invalid CodeBuild environment: timeout must be between 5 and 480 minutes for Lambda MicroVM compute, got ${minutes} minutes`));
    });

    test('is not validated when it is a token', () => {
      const stack = newMicrovmStack();
      const timeoutParameter = new cdk.CfnParameter(stack, 'Timeout', { type: 'Number' });

      new codebuild.PipelineProject(stack, 'Project', {
        timeout: cdk.Duration.minutes(timeoutParameter.valueAsNumber),
        environment: {
          buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
        },
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CodeBuild::Project', {
        TimeoutInMinutes: { Ref: 'Timeout' },
      });
    });
  });

  describe('fails', () => {
    test.each([
      [codebuild.ComputeType.SMALL, 'BUILD_GENERAL1_SMALL'],
      [codebuild.ComputeType.LAMBDA_1GB, 'BUILD_LAMBDA_1GB'],
      [codebuild.ComputeType.ATTRIBUTE_BASED, 'ATTRIBUTE_BASED_COMPUTE'],
    ])('in conjunction with ComputeType %s', (computeType, given) => {
      const stack = new cdk.Stack();

      expect(() => {
        new codebuild.PipelineProject(stack, 'Project', {
          environment: {
            computeType,
            buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
          },
        });
      }).toThrow(new RegExp(`Invalid CodeBuild environment: Lambda MicroVM images only support Lambda MicroVM ComputeTypes between 'BUILD_MICROVM_BASE_512MB' and 'BUILD_MICROVM_BASE_8GB', got '${given}'`));
    });

    test('in conjunction with hostKernel property', () => {
      const stack = new cdk.Stack();

      expect(() => {
        new codebuild.PipelineProject(stack, 'Project', {
          environment: {
            hostKernel: codebuild.HostKernel.LINUX_KERNEL_6,
            buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
          },
        });
      }).toThrow(/Invalid CodeBuild environment: Lambda MicroVM images do not support host kernel selection/);
    });

    test('in conjunction with fleet property', () => {
      const stack = new cdk.Stack();
      const fleet = new codebuild.Fleet(stack, 'Fleet', {
        baseCapacity: 1,
        computeType: codebuild.FleetComputeType.MEDIUM,
        environmentType: codebuild.EnvironmentType.ARM_CONTAINER,
      });

      expect(() => {
        new codebuild.PipelineProject(stack, 'Project', {
          environment: {
            fleet,
            buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
          },
        });
      }).toThrow(/Invalid CodeBuild environment: Lambda MicroVM images do not support fleets/);
    });

    test('in conjunction with dockerServer property', () => {
      const stack = new cdk.Stack();

      expect(() => {
        new codebuild.PipelineProject(stack, 'Project', {
          environment: {
            dockerServer: {
              computeType: codebuild.DockerServerComputeType.SMALL,
            },
            buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
          },
        });
      }).toThrow(/Invalid CodeBuild environment: Lambda MicroVM images do not support a Docker server/);
    });

    test('in conjunction with vpc property', () => {
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');

      expect(() => {
        new codebuild.PipelineProject(stack, 'Project', {
          vpc,
          environment: {
            buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
          },
        });
      }).toThrow(/Invalid CodeBuild environment: Cannot specify vpc for Lambda MicroVM compute/);
    });

    test('in conjunction with a local cache', () => {
      const stack = new cdk.Stack();

      expect(() => {
        new codebuild.PipelineProject(stack, 'Project', {
          cache: codebuild.Cache.local(codebuild.LocalCacheMode.DOCKER_LAYER),
          environment: {
            buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
          },
        });
      }).toThrow(/Invalid CodeBuild environment: Cannot specify local cache for Lambda MicroVM compute/);
    });

    test('in conjunction with fileSystemLocations property', () => {
      const stack = new cdk.Stack();
      new codebuild.PipelineProject(stack, 'Project', {
        fileSystemLocations: [codebuild.FileSystemLocation.efs({
          identifier: 'myidentifier',
          location: 'myclodation.mydnsroot.com:/loc',
          mountPoint: '/media',
        })],
        environment: {
          buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
        },
      });

      expect(() => Template.fromStack(stack)).toThrow(/Cannot specify fileSystemLocations for Lambda MicroVM compute/);
    });

    test('when a file system location is added with addFileSystemLocation', () => {
      const stack = new cdk.Stack();
      const project = new codebuild.PipelineProject(stack, 'Project', {
        environment: {
          buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
        },
      });
      project.addFileSystemLocation(codebuild.FileSystemLocation.efs({
        identifier: 'myidentifier',
        location: 'myclodation.mydnsroot.com:/loc',
        mountPoint: '/media',
      }));

      expect(() => Template.fromStack(stack)).toThrow(/Cannot specify fileSystemLocations for Lambda MicroVM compute/);
    });

    test('when batch builds are enabled', () => {
      const stack = new cdk.Stack();
      const project = new codebuild.PipelineProject(stack, 'Project', {
        environment: {
          buildImage: codebuild.LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
        },
      });
      project.enableBatchBuilds();

      expect(() => Template.fromStack(stack)).toThrow(/Cannot enable batch builds for Lambda MicroVM compute/);
    });
  });

  describe('limitations', () => {
    test('do not apply to other images: batch builds, file systems and local caches stay allowed', () => {
      const stack = new cdk.Stack();
      const project = new codebuild.PipelineProject(stack, 'Project', {
        cache: codebuild.Cache.local(codebuild.LocalCacheMode.DOCKER_LAYER),
        environment: {
          buildImage: codebuild.LinuxBuildImage.STANDARD_7_0,
        },
      });
      project.enableBatchBuilds();
      project.addFileSystemLocation(codebuild.FileSystemLocation.efs({
        identifier: 'myidentifier',
        location: 'myclodation.mydnsroot.com:/loc',
        mountPoint: '/media',
      }));

      Template.fromStack(stack).hasResourceProperties('AWS::CodeBuild::Project', {
        Environment: { Type: 'LINUX_CONTAINER' },
        Cache: Match.objectLike({ Type: 'LOCAL' }),
        BuildBatchConfig: {
          ServiceRole: { 'Fn::GetAtt': [Match.stringLikeRegexp('BatchServiceRole'), 'Arn'] },
        },
        FileSystemLocations: [Match.objectLike({ Identifier: 'myidentifier' })],
      });
    });
  });

  describe('custom build image with the environment type ARM_LAMBDA_MICROVM', () => {
    const customImage: codebuild.IBuildImage = {
      type: 'ARM_LAMBDA_MICROVM',
      imageId: 'aws/codebuild/amazonlinux-aarch64-lambda-microvm-standard:nodejs26',
      defaultComputeType: codebuild.ComputeType.MICROVM_BASE_2GB,
      validate: () => [],
      runScriptBuildspec: () => codebuild.BuildSpec.fromObject({ version: '0.2' }),
    };

    test('is rendered without ImagePullCredentialsType', () => {
      const stack = newMicrovmStack();
      new codebuild.PipelineProject(stack, 'Project', {
        environment: {
          buildImage: customImage,
        },
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CodeBuild::Project', {
        Environment: {
          Type: 'ARM_LAMBDA_MICROVM',
          ComputeType: 'BUILD_MICROVM_BASE_2GB',
          ImagePullCredentialsType: Match.absent(),
        },
      });
    });

    test('is checked for the Lambda MicroVM limitations', () => {
      const stack = new cdk.Stack();
      const vpc = new ec2.Vpc(stack, 'Vpc');

      expect(() => {
        new codebuild.PipelineProject(stack, 'Project', {
          vpc,
          environment: {
            buildImage: customImage,
          },
        });
      }).toThrow(/Invalid CodeBuild environment: Cannot specify vpc for Lambda MicroVM compute/);
    });
  });
});

describe('other build images', () => {
  test('Lambda images do not support Lambda MicroVM compute types', () => {
    const stack = new cdk.Stack();

    expect(() => {
      new codebuild.PipelineProject(stack, 'Project', {
        environment: {
          computeType: codebuild.ComputeType.MICROVM_BASE_2GB,
          buildImage: codebuild.LinuxArmLambdaBuildImage.AMAZON_LINUX_2023_NODE_24,
        },
      });
    }).toThrow(/Invalid CodeBuild environment: Lambda images only support Lambda ComputeTypes between 'BUILD_LAMBDA_1GB' and 'BUILD_LAMBDA_10GB', got 'BUILD_MICROVM_BASE_2GB'/);

    expect(() => {
      new codebuild.PipelineProject(stack, 'Project2', {
        environment: {
          computeType: codebuild.ComputeType.MICROVM_BASE_2GB,
          buildImage: codebuild.LinuxLambdaBuildImage.AMAZON_LINUX_2023_NODE_24,
        },
      });
    }).toThrow(/Invalid CodeBuild environment: Lambda images only support Lambda ComputeTypes between 'BUILD_LAMBDA_1GB' and 'BUILD_LAMBDA_10GB', got 'BUILD_MICROVM_BASE_2GB'/);
  });

  test('x86-64 images do not support Lambda MicroVM compute types', () => {
    const stack = new cdk.Stack();

    expect(() => {
      new codebuild.PipelineProject(stack, 'Project', {
        environment: {
          computeType: codebuild.ComputeType.MICROVM_BASE_2GB,
          buildImage: codebuild.LinuxBuildImage.STANDARD_7_0,
        },
      });
    }).toThrow(/Invalid CodeBuild environment: x86-64 images do not support Lambda MicroVM compute types/);
  });

  test('ARM images do not support Lambda MicroVM compute types', () => {
    const stack = new cdk.Stack();

    expect(() => {
      new codebuild.PipelineProject(stack, 'Project', {
        environment: {
          computeType: codebuild.ComputeType.MICROVM_BASE_2GB,
          buildImage: codebuild.LinuxArmBuildImage.AMAZON_LINUX_2023_STANDARD_3_0,
        },
      });
    }).toThrow(/Invalid CodeBuild environment: ARM images do not support Lambda MicroVM ComputeTypes, got BUILD_MICROVM_BASE_2GB/);
  });

  test('GPU images do not support Lambda MicroVM compute types', () => {
    const stack = new cdk.Stack();

    expect(() => {
      new codebuild.PipelineProject(stack, 'Project', {
        environment: {
          computeType: codebuild.ComputeType.MICROVM_BASE_2GB,
          buildImage: codebuild.LinuxGpuBuildImage.awsDeepLearningContainersImage(
            'my-repo', 'my-tag', '123456789012'),
        },
      });
    }).toThrow(/Invalid CodeBuild environment: GPU images only support ComputeType 'BUILD_GENERAL1_LARGE' and 'BUILD_GENERAL1_SMALL' - 'BUILD_MICROVM_BASE_2GB' was given/);
  });

  test('Windows images do not support Lambda MicroVM compute types', () => {
    const stack = new cdk.Stack();

    expect(() => {
      new codebuild.PipelineProject(stack, 'Project', {
        environment: {
          computeType: codebuild.ComputeType.MICROVM_BASE_2GB,
          buildImage: codebuild.WindowsBuildImage.WIN_SERVER_CORE_2019_BASE_3_0,
        },
      });
    }).toThrow(/Invalid CodeBuild environment: Windows images do not support Lambda MicroVM compute types/);
  });

  test('Mac images do not support Lambda MicroVM compute types', () => {
    const stack = new cdk.Stack();
    const fleet = new codebuild.Fleet(stack, 'Fleet', {
      baseCapacity: 1,
      computeType: codebuild.FleetComputeType.MEDIUM,
      environmentType: codebuild.EnvironmentType.MAC_ARM,
    });

    expect(() => {
      new codebuild.PipelineProject(stack, 'Project', {
        environment: {
          computeType: codebuild.ComputeType.MICROVM_BASE_2GB,
          buildImage: codebuild.MacBuildImage.BASE_14,
          fleet,
        },
      });
    }).toThrow(/Invalid CodeBuild environment: Mac images do not support Lambda MicroVM compute types/);
  });
});
