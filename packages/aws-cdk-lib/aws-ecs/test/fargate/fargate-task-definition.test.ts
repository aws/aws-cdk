import { Match, Template } from '../../../assertions';
import * as iam from '../../../aws-iam';
import * as s3files from '../../../aws-s3files';
import * as cdk from '../../../core';
import * as ecs from '../../lib';
import { acknowledgeTestValidationRules } from '../util';

describe('fargate task definition', () => {
  describe('When creating a Fargate TaskDefinition', () => {
    test('with only required properties set, it correctly sets default properties', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        Family: 'FargateTaskDef',
        NetworkMode: ecs.NetworkMode.AWS_VPC,
        RequiresCompatibilities: ['FARGATE'],
        Cpu: '256',
        Memory: '512',
      });
    });

    test('support lazy cpu and memory values', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      new ecs.FargateTaskDefinition(stack, 'FargateTaskDef', {
        cpu: cdk.Lazy.number({ produce: () => 256 }),
        memoryLimitMiB: cdk.Lazy.number({ produce: () => 1024 }),
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        Cpu: '256',
        Memory: '1024',
      });
    });

    test('with all properties set', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition = new ecs.FargateTaskDefinition(stack, 'FargateTaskDef', {
        cpu: 256,
        executionRole: new iam.Role(stack, 'ExecutionRole', {
          path: '/',
          assumedBy: new iam.CompositePrincipal(
            new iam.ServicePrincipal('ecs.amazonaws.com'),
            new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
          ),
        }),
        family: 'myApp',
        memoryLimitMiB: 1024,
        taskRole: new iam.Role(stack, 'TaskRole', {
          assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
        }),
        ephemeralStorageGiB: 21,
        runtimePlatform: {
          cpuArchitecture: ecs.CpuArchitecture.X86_64,
          operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
        },
        pidMode: ecs.PidMode.TASK,
      });

      taskDefinition.addVolume({
        host: {
          sourcePath: '/tmp/cache',
        },
        name: 'scratch',
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        Cpu: '256',
        ExecutionRoleArn: {
          'Fn::GetAtt': [
            'ExecutionRole605A040B',
            'Arn',
          ],
        },
        EphemeralStorage: {
          SizeInGiB: 21,
        },
        Family: 'myApp',
        Memory: '1024',
        NetworkMode: 'awsvpc',
        PidMode: 'task',
        RequiresCompatibilities: [
          ecs.LaunchType.FARGATE,
        ],
        RuntimePlatform: {
          CpuArchitecture: 'X86_64',
          OperatingSystemFamily: 'LINUX',
        },
        TaskRoleArn: {
          'Fn::GetAtt': [
            'TaskRole30FC0FBB',
            'Arn',
          ],
        },
        Volumes: [
          {
            Host: {
              SourcePath: '/tmp/cache',
            },
            Name: 'scratch',
          },
        ],
      });
    });

    test('throws when adding placement constraint', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition = new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');

      // THEN
      expect(() => {
        taskDefinition.addPlacementConstraint(ecs.PlacementConstraint.memberOf('attribute:ecs.instance-type =~ t2.*'));
      }).toThrow(/Cannot set placement constraints on tasks that run on Fargate/);
    });

    test('throws when adding inference accelerators', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition = new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');

      const inferenceAccelerator = {
        deviceName: 'device1',
        deviceType: 'eia2.medium',
      };

      // THEN
      expect(() => {
        taskDefinition.addInferenceAccelerator(inferenceAccelerator);
      }).toThrow(/Cannot use inference accelerators on tasks that run on Fargate/);
    });

    test('throws when ephemeral storage request is too high', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      expect(() => {
        new ecs.FargateTaskDefinition(stack, 'FargateTaskDef', {
          ephemeralStorageGiB: 201,
        });
      }).toThrow(/Ephemeral storage size must be between 21GiB and 200GiB/);

      // THEN
    });

    test('throws when ephemeral storage request is too low', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      expect(() => {
        new ecs.FargateTaskDefinition(stack, 'FargateTaskDef', {
          ephemeralStorageGiB: 20,
        });
      }).toThrow(/Ephemeral storage size must be between 21GiB and 200GiB/);

      // THEN
    });

    test('throws when pidMode is specified without an operating system family', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      // THEN
      expect(() => {
        new ecs.FargateTaskDefinition(stack, 'FargateTaskDef', {
          pidMode: ecs.PidMode.TASK,
          runtimePlatform: {
            cpuArchitecture: ecs.CpuArchitecture.X86_64,
          },
          cpu: 1024,
          memoryLimitMiB: 2048,
        });
      }).toThrow(/Specifying 'pidMode' requires that operating system family also be provided./);
    });

    test('throws when pidMode is specified on Windows', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      // THEN
      expect(() => {
        new ecs.FargateTaskDefinition(stack, 'FargateTaskDef', {
          pidMode: ecs.PidMode.TASK,
          runtimePlatform: {
            operatingSystemFamily: ecs.OperatingSystemFamily.WINDOWS_SERVER_2019_CORE,
            cpuArchitecture: ecs.CpuArchitecture.X86_64,
          },
          cpu: 1024,
          memoryLimitMiB: 2048,
        });
      }).toThrow(/'pidMode' is not supported for Windows containers./);
    });

    test('throws when pidMode is not task', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      // THEN
      expect(() => {
        new ecs.FargateTaskDefinition(stack, 'FargateTaskDef', {
          pidMode: ecs.PidMode.HOST,
          runtimePlatform: {
            operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
          },
        });
      }).toThrow(/'pidMode' can only be set to 'task' for Linux Fargate containers, got: 'host'./);
    });
  });
  describe('When configuredAtLaunch in the Volume', ()=> {
    test('do not throw when configuredAtLaunch is false', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // THEN
      expect(() => {
        const taskDefinition =new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');
        taskDefinition.addVolume({
          name: 'nginx-vol',
          efsVolumeConfiguration: {
            fileSystemId: 'fs-1234',
          },
        });
        taskDefinition.addVolume({
          name: 'nginx-vol1',
          efsVolumeConfiguration: {
            fileSystemId: 'fs-456',
          },
        });
      });
    });
    test('throws when other volume configuration set with configuredAtLaunch', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // THEN
      expect(() => {
        const taskDefinition =new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');
        taskDefinition.addVolume({
          name: 'nginx-vol',
          configuredAtLaunch: true,
          efsVolumeConfiguration: {
            fileSystemId: 'fs-1234',
          },
        });
      }).toThrow(/Volume Configurations must not be specified for 'nginx-vol' when 'configuredAtLaunch' is set to true/);
    });
  });

  describe('When using an S3 Files volume', () => {
    let stack: cdk.Stack;
    let fileSystem: s3files.CfnFileSystem;
    let accessPoint: s3files.CfnAccessPoint;

    beforeEach(() => {
      stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      fileSystem = new s3files.CfnFileSystem(stack, 'FileSystem', {
        bucket: 'arn:aws:s3:::my-bucket',
        roleArn: 'arn:aws:iam::123456789012:role/S3FilesRole',
      });
      accessPoint = new s3files.CfnAccessPoint(stack, 'AccessPoint', {
        fileSystemId: fileSystem.attrFileSystemId,
      });
    });

    test('renders the file system ARN', () => {
      // WHEN
      const taskDefinition = new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');
      taskDefinition.addVolume({
        name: 'data',
        s3FilesVolumeConfiguration: {
          fileSystem,
        },
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        Volumes: [{
          Name: 'data',
          S3FilesVolumeConfiguration: {
            FileSystemArn: { Ref: 'FileSystem' },
            AccessPointArn: Match.absent(),
            RootDirectory: Match.absent(),
            TransitEncryptionPort: Match.absent(),
          },
        }],
      });
    });

    test('renders the access point ARN and transit encryption port', () => {
      // WHEN
      const taskDefinition = new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');
      taskDefinition.addVolume({
        name: 'data',
        s3FilesVolumeConfiguration: {
          fileSystem,
          accessPoint,
          transitEncryptionPort: 2049,
        },
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        Volumes: [{
          Name: 'data',
          S3FilesVolumeConfiguration: {
            FileSystemArn: { Ref: 'FileSystem' },
            AccessPointArn: { 'Fn::GetAtt': ['AccessPoint', 'AccessPointArn'] },
            TransitEncryptionPort: 2049,
          },
        }],
      });
    });

    test('renders the root directory', () => {
      // WHEN
      new ecs.FargateTaskDefinition(stack, 'FargateTaskDef', {
        volumes: [{
          name: 'data',
          s3FilesVolumeConfiguration: {
            fileSystem,
            rootDirectory: '/data',
          },
        }],
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        Volumes: [{
          Name: 'data',
          S3FilesVolumeConfiguration: {
            FileSystemArn: { Ref: 'FileSystem' },
            RootDirectory: '/data',
          },
        }],
      });
    });

    test.each([undefined, '/'])('allows rootDirectory %s with an access point', (rootDirectory) => {
      // WHEN
      const taskDefinition = new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');

      // THEN
      expect(() => taskDefinition.addVolume({
        name: 'data',
        s3FilesVolumeConfiguration: {
          fileSystem,
          accessPoint,
          rootDirectory,
        },
      })).not.toThrow();
    });

    test('allows a token rootDirectory with an access point', () => {
      // WHEN
      const taskDefinition = new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');
      const rootDirectory = new cdk.CfnParameter(stack, 'RootDirectory').valueAsString;

      // THEN
      expect(() => taskDefinition.addVolume({
        name: 'data',
        s3FilesVolumeConfiguration: {
          fileSystem,
          accessPoint,
          rootDirectory,
        },
      })).not.toThrow();
    });

    test('fails when rootDirectory is not "/" with an access point', () => {
      // WHEN
      const taskDefinition = new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');

      // THEN
      expect(() => taskDefinition.addVolume({
        name: 'data',
        s3FilesVolumeConfiguration: {
          fileSystem,
          accessPoint,
          rootDirectory: '/data',
        },
      })).toThrow("'rootDirectory' must be omitted or set to '/' when 'accessPoint' is specified for S3 Files volume 'data', got \"/data\"");
    });
  });

  describe('When importing from an existing Fargate TaskDefinition', () => {
    test('can succeed using TaskDefinition Arn', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const expectTaskDefinitionArn = 'TD_ARN';

      // WHEN
      const taskDefinition = ecs.FargateTaskDefinition.fromFargateTaskDefinitionArn(stack, 'FARGATE_TD_ID', expectTaskDefinitionArn);

      // THEN
      expect(taskDefinition.taskDefinitionArn).toEqual(expectTaskDefinitionArn);
    });

    test('can succeed using attributes', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const expectTaskDefinitionArn = 'TD_ARN';
      const expectNetworkMode = ecs.NetworkMode.AWS_VPC;
      const expectTaskRole = new iam.Role(stack, 'TaskRole', {
        assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      });
      const expectExecutionRole = new iam.Role(stack, 'ExecutionRole', {
        assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      });

      // WHEN
      const taskDefinition = ecs.FargateTaskDefinition.fromFargateTaskDefinitionAttributes(stack, 'TD_ID', {
        taskDefinitionArn: expectTaskDefinitionArn,
        networkMode: expectNetworkMode,
        taskRole: expectTaskRole,
        executionRole: expectExecutionRole,
      });

      // THEN
      expect(taskDefinition.taskDefinitionArn).toEqual(expectTaskDefinitionArn);
      expect(taskDefinition.compatibility).toEqual(ecs.Compatibility.FARGATE);
      expect(taskDefinition.isFargateCompatible).toEqual(true);
      expect(taskDefinition.isEc2Compatible).toEqual(false);
      expect(taskDefinition.networkMode).toEqual(expectNetworkMode);
      expect(taskDefinition.taskRole).toEqual(expectTaskRole);
      expect(taskDefinition.executionRole).toEqual(expectExecutionRole);
    });

    test('returns a Fargate TaskDefinition that will throw an error when trying to access its networkMode but its networkMode is undefined', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const expectTaskDefinitionArn = 'TD_ARN';
      const expectTaskRole = new iam.Role(stack, 'TaskRole', {
        assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      });

      // WHEN
      const taskDefinition = ecs.FargateTaskDefinition.fromFargateTaskDefinitionAttributes(stack, 'TD_ID', {
        taskDefinitionArn: expectTaskDefinitionArn,
        taskRole: expectTaskRole,
      });

      // THEN
      expect(() => {
        taskDefinition.networkMode;
      }).toThrow('This operation requires the networkMode in ImportedTaskDefinition to be defined. ' +
        'Add the \'networkMode\' in ImportedTaskDefinitionProps to instantiate ImportedTaskDefinition');
    });

    test('returns a Fargate TaskDefinition that will throw an error when trying to access its taskRole but its taskRole is undefined', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const expectTaskDefinitionArn = 'TD_ARN';
      const expectNetworkMode = ecs.NetworkMode.AWS_VPC;

      // WHEN
      const taskDefinition = ecs.FargateTaskDefinition.fromFargateTaskDefinitionAttributes(stack, 'TD_ID', {
        taskDefinitionArn: expectTaskDefinitionArn,
        networkMode: expectNetworkMode,
      });

      // THEN
      expect(() => {
        taskDefinition.taskRole;
      }).toThrow('This operation requires the taskRole in ImportedTaskDefinition to be defined. ' +
        'Add the \'taskRole\' in ImportedTaskDefinitionProps to instantiate ImportedTaskDefinition');
    });

    test('Passing in token for ephemeral storage will not throw error', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      const param = new cdk.CfnParameter(stack, 'prammm', {
        type: 'Number',
        default: 1,
      });

      const taskDefinition = new ecs.FargateTaskDefinition(stack, 'FargateTaskDef', {
        ephemeralStorageGiB: param.valueAsNumber,
      });

      // THEN
      expect(() => {
        taskDefinition.ephemeralStorageGiB;
      }).toBeTruthy();
    });

    test('runtime testing for windows container', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      new ecs.FargateTaskDefinition(stack, 'FargateTaskDef', {
        cpu: 1024,
        memoryLimitMiB: 2048,
        runtimePlatform: {
          operatingSystemFamily: ecs.OperatingSystemFamily.WINDOWS_SERVER_2019_CORE,
          cpuArchitecture: ecs.CpuArchitecture.X86_64,
        },
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        Cpu: '1024',
        Family: 'FargateTaskDef',
        Memory: '2048',
        NetworkMode: 'awsvpc',
        RequiresCompatibilities: [
          ecs.LaunchType.FARGATE,
        ],
        RuntimePlatform: {
          CpuArchitecture: 'X86_64',
          OperatingSystemFamily: 'WINDOWS_SERVER_2019_CORE',
        },
        TaskRoleArn: {
          'Fn::GetAtt': [
            'FargateTaskDefTaskRole0B257552',
            'Arn',
          ],
        },
      });
    });

    test('runtime testing for linux container', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      new ecs.FargateTaskDefinition(stack, 'FargateTaskDef', {
        cpu: 1024,
        memoryLimitMiB: 2048,
        runtimePlatform: {
          operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
          cpuArchitecture: ecs.CpuArchitecture.ARM64,
        },
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        Cpu: '1024',
        Family: 'FargateTaskDef',
        Memory: '2048',
        NetworkMode: 'awsvpc',
        RequiresCompatibilities: [
          ecs.LaunchType.FARGATE,
        ],
        RuntimePlatform: {
          CpuArchitecture: 'ARM64',
          OperatingSystemFamily: 'LINUX',
        },
        TaskRoleArn: {
          'Fn::GetAtt': [
            'FargateTaskDefTaskRole0B257552',
            'Arn',
          ],
        },
      });
    });

    test('creating a Fargate TaskDefinition with WINDOWS_SERVER_X operatingSystemFamily and incorrect cpu throws an error', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // Not in CPU Ranage.
      expect(() => {
        new ecs.FargateTaskDefinition(stack, 'FargateTaskDefCPU', {
          cpu: 128,
          memoryLimitMiB: 1024,
          runtimePlatform: {
            cpuArchitecture: ecs.CpuArchitecture.X86_64,
            operatingSystemFamily: ecs.OperatingSystemFamily.WINDOWS_SERVER_2019_CORE,
          },
        });
      }).toThrow(`If operatingSystemFamily is ${ecs.OperatingSystemFamily.WINDOWS_SERVER_2019_CORE._operatingSystemFamily}, then cpu must be in 1024 (1 vCPU), 2048 (2 vCPU), or 4096 (4 vCPU).`);

      // Memory is not in 1 GB increments.
      expect(() => {
        new ecs.FargateTaskDefinition(stack, 'FargateTaskDefMemory', {
          cpu: 1024,
          memoryLimitMiB: 1025,
          runtimePlatform: {
            cpuArchitecture: ecs.CpuArchitecture.X86_64,
            operatingSystemFamily: ecs.OperatingSystemFamily.WINDOWS_SERVER_2019_CORE,
          },
        });
      }).toThrow('If provided cpu is 1024, then memoryMiB must have a min of 1024 and a max of 8192, in 1024 increments. Provided memoryMiB was 1025.');

      // Check runtimePlatform was been defined ,but not undefined cpu and memoryLimitMiB.
      expect(() => {
        new ecs.FargateTaskDefinition(stack, 'FargateTaskDef', {
          runtimePlatform: {
            cpuArchitecture: ecs.CpuArchitecture.X86_64,
            operatingSystemFamily: ecs.OperatingSystemFamily.WINDOWS_SERVER_2004_CORE,
          },
        });
      }).toThrow('If operatingSystemFamily is WINDOWS_SERVER_2004_CORE, then cpu must be in 1024 (1 vCPU), 2048 (2 vCPU), or 4096 (4 vCPU). Provided value was: 256');
    });
  });
});
