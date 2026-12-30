import { acknowledgeTestValidationRules } from './util';
import { Match, Template } from '../../assertions';
import { EbsDeviceVolumeType } from '../../aws-ec2';
import * as ecr from '../../aws-ecr';
import * as iam from '../../aws-iam';
import * as cdk from '../../core';
import * as ecs from '../lib';
import { ServiceManagedVolume } from '../lib/base/service-managed-volume';

describe('task definition', () => {
  describe('When creating a new TaskDefinition', () => {
    test('A task definition with EC2 and Fargate compatibilities defaults to networkmode AwsVpc', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      new ecs.TaskDefinition(stack, 'TD', {
        cpu: '256',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.EC2_AND_FARGATE,
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        NetworkMode: 'awsvpc',
      });
    });

    test('A task definition with External compatibility defaults to networkmode Bridge', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.EXTERNAL,
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        NetworkMode: 'bridge',
      });
    });

    test('A task definition creates the correct policy for grantRun', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      const role = new iam.Role(stack, 'Role', {
        assumedBy: new iam.AccountRootPrincipal(),
      });
      const taskDef = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '256',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.EC2_AND_FARGATE,
      });
      taskDef.grantRun(role);

      // THEN
      const template = Template.fromStack(stack);
      template.hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: [
            {
              Action: 'iam:PassRole',
              Effect: 'Allow',
              Resource: {
                'Fn::GetAtt': [
                  'TDTaskRoleC497AFFC',
                  'Arn',
                ],
              },
            },
            {
              Action: 'ecs:RunTask',
              Effect: 'Allow',
              Resource: {
                Ref: 'TD49C78F36',
              },
            },
          ],
          Version: '2012-10-17',
        },
      });
    });

    test('A task definition with executionRole creates the correct policy for grantRun', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      const role = new iam.Role(stack, 'Role', {
        assumedBy: new iam.AccountRootPrincipal(),
      });
      const executionRole = new iam.Role(stack, 'ExecutionRole', {
        assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      });
      const taskDef = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '256',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.EC2_AND_FARGATE,
        executionRole: executionRole,
      });
      taskDef.grantRun(role);

      // THEN
      const template = Template.fromStack(stack);
      template.hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: [
            {
              Action: 'iam:PassRole',
              Effect: 'Allow',
              Resource: [
                {
                  'Fn::GetAtt': [
                    'TDTaskRoleC497AFFC',
                    'Arn',
                  ],
                },
                {
                  'Fn::GetAtt': [
                    'ExecutionRole605A040B',
                    'Arn',
                  ],
                },
              ],
            },
            {
              Action: 'ecs:RunTask',
              Effect: 'Allow',
              Resource: {
                Ref: 'TD49C78F36',
              },
            },
          ],
          Version: '2012-10-17',
        },
      });
    });

    test('A task definition creates the correct policy for grantRun with ContainerDefinition added late', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      const role = new iam.Role(stack, 'Role', {
        assumedBy: new iam.AccountRootPrincipal(),
      });
      const repo = ecr.Repository.fromRepositoryAttributes(
        stack, 'Repo', {
          repositoryArn: 'arn:aws:ecr:us-east-1:012345678901:repository/repo',
          repositoryName: 'repo',
        },
      );
      const taskDef = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '256',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.EC2_AND_FARGATE,
      });
      // Creates policy statement before executionRole is defined
      taskDef.grantRun(role);
      // Defines executionRole
      taskDef.addContainer('ECRContainer', {
        image: ecs.ContainerImage.fromEcrRepository(repo),
        memoryLimitMiB: 2048,
      });

      // THEN
      const template = Template.fromStack(stack);
      template.hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: [
            {
              Action: 'iam:PassRole',
              Effect: 'Allow',
              Resource: [
                {
                  'Fn::GetAtt': [
                    'TDTaskRoleC497AFFC',
                    'Arn',
                  ],
                },
                {
                  'Fn::GetAtt': [
                    'TDExecutionRole88C96BCD',
                    'Arn',
                  ],
                },
              ],
            },
            {
              Action: 'ecs:RunTask',
              Effect: 'Allow',
              Resource: {
                Ref: 'TD49C78F36',
              },
            },
          ],
          Version: '2012-10-17',
        },
      });
    });

    test('A task definition where multiple containers have a port mapping with the same name throws an error', () =>{
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition = new ecs.FargateTaskDefinition(stack, 'TaskDef');

      new ecs.ContainerDefinition(stack, 'Container', {
        image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
        taskDefinition,
        memoryLimitMiB: 2048,
        portMappings: [{
          containerPort: 80,
          name: 'api',
        }],
      });
      new ecs.ContainerDefinition(stack, 'Container2', {
        taskDefinition,
        image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
        memoryLimitMiB: 2048,
        portMappings: [{
          containerPort: 8080,
          name: 'api',
        }],
      });

      // THEN
      expect(() => {
        Template.fromStack(stack);
      }).toThrow("Port mapping name 'api' cannot appear in both 'Container2' and 'Container'");
    });

    test('throws when multiple runtime volumes are set', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition =new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');
      const container = taskDefinition.addContainer('web', {
        image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      });
      container.addMountPoints({
        containerPath: '/var/lib',
        readOnly: false,
        sourceVolume: 'nginx-vol',
      });
      const container1 = taskDefinition.addContainer('front', {
        image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      });
      container1.addMountPoints({
        containerPath: '/var/lib',
        readOnly: false,
        sourceVolume: 'nginx-vol1',
      });
      taskDefinition.addVolume({
        name: 'nginx-vol',
        configuredAtLaunch: true,
      });
      taskDefinition.addVolume({
        name: 'nginx-vol1',
        configuredAtLaunch: true,
      });

      // THEN
      expect(() => {
        Template.fromStack(stack);
      }).toThrow('More than one volume is configured at launch: [nginx-vol,nginx-vol1]');
    });

    test('throws when none of the container mounts the volume', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition =new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');
      taskDefinition.addVolume({
        name: 'nginx-vol',
        configuredAtLaunch: true,
      });

      // THEN
      expect(() => {
        Template.fromStack(stack);
      }).toThrow(/Volume 'nginx-vol' should be mounted by at least one container when 'configuredAtLaunch' is true/);
    });

    test('throws when none of the container mount the volume using ServiceManagedVolume', () => {
    // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const ebsRole = new iam.Role(stack, 'Role', {
        assumedBy: new iam.ServicePrincipal('ecs.amazonaws.com'),
      });
      const taskDefinition = new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');
      taskDefinition.addContainer('db', {
        image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      });
      const serviceManagedVolume = new ServiceManagedVolume(stack, 'EBS Volume', {
        name: 'nginx-vol',
        managedEBSVolume: {
          role: ebsRole,
          size: cdk.Size.gibibytes(3),
          volumeType: EbsDeviceVolumeType.GP3,
          fileSystemType: ecs.FileSystemType.XFS,
          tagSpecifications: [{
            tags: {
              purpose: 'production',
            },
            propagateTags: ecs.EbsPropagatedTagSource.SERVICE,
          }],
        },
      });
      taskDefinition.addVolume(serviceManagedVolume);

      // THEN
      expect(() => {
        Template.fromStack(stack);
      }).toThrow(/Volume 'nginx-vol' should be mounted by at least one container when 'configuredAtLaunch' is true/);
    });

    test('throws when multiple runtime volumes are set using ServiceManagedVolume', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const ebsRole = new iam.Role(stack, 'Role', {
        assumedBy: new iam.ServicePrincipal('ecs.amazonaws.com'),
      });
      const taskDefinition = new ecs.FargateTaskDefinition(stack, 'FargateTaskDef');
      const containerDef = taskDefinition.addContainer('db', {
        image: ecs.ContainerImage.fromRegistry('amazon/amazon-ecs-sample'),
      });
      const volume1 = new ServiceManagedVolume(stack, 'EBS Volume1', {
        name: 'nginx-vol',
        managedEBSVolume: {
          role: ebsRole,
          size: cdk.Size.gibibytes(3),
          volumeType: EbsDeviceVolumeType.GP3,
          fileSystemType: ecs.FileSystemType.XFS,
          tagSpecifications: [{
            tags: {
              purpose: 'production',
            },
            propagateTags: ecs.EbsPropagatedTagSource.SERVICE,
          }],
        },
      });
      volume1.mountIn(containerDef, {
        readOnly: false,
        containerPath: 'var/lib',
      });
      taskDefinition.addVolume(volume1);
      const volume2 = new ServiceManagedVolume(stack, 'EBS Volume2', {
        name: 'nginx-vol1',
        managedEBSVolume: {
          role: ebsRole,
          size: cdk.Size.gibibytes(3),
          volumeType: EbsDeviceVolumeType.GP3,
          fileSystemType: ecs.FileSystemType.XFS,
          tagSpecifications: [{
            tags: {
              purpose: 'production',
            },
            propagateTags: ecs.EbsPropagatedTagSource.SERVICE,
          }],
        },
      });
      volume2.mountIn(containerDef, {
        readOnly: false,
        containerPath: 'var/lib',
      });
      taskDefinition.addVolume(volume2);

      // THEN
      expect(() => {
        Template.fromStack(stack);
      }).toThrow('More than one volume is configured at launch: [nginx-vol,nginx-vol1]');
    });

    test('You can specify a container ulimits using the dedicated property in ContainerDefinitionOptions', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      const role = new iam.Role(stack, 'Role', {
        assumedBy: new iam.AccountRootPrincipal(),
      });
      const repo = ecr.Repository.fromRepositoryAttributes(
        stack, 'Repo', {
          repositoryArn: 'arn:aws:ecr:us-east-1:012345678901:repository/repo',
          repositoryName: 'repo',
        },
      );
      const taskDef = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '256',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.EC2_AND_FARGATE,
      });
      // Creates policy statement before executionRole is defined
      taskDef.grantRun(role);
      // Defines executionRole
      taskDef.addContainer('ECRContainer', {
        image: ecs.ContainerImage.fromEcrRepository(repo),
        memoryLimitMiB: 2048,
        ulimits: [{
          hardLimit: 128,
          name: ecs.UlimitName.RSS,
          softLimit: 128,
        }],
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        ContainerDefinitions: [{
          Ulimits: [
            {
              HardLimit: 128,
              Name: 'rss',
              SoftLimit: 128,
            },
          ],
        }],
      });
    });

    test('You can omit container-level memory and memoryReservation parameters with EC2 compatibilities if task-level memory parameter is defined', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      const taskDef = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.EC2,
      });
      taskDef.addContainer('Container', {
        image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        Memory: '512',
      });
    });

    test('A task definition where task-level memory, container-level memory and memoryReservation are not defined throws an error', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      const taskDef = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        compatibility: ecs.Compatibility.EC2,
      });
      taskDef.addContainer('Container', {
        image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
      });

      // THEN
      expect(() => {
        Template.fromStack(stack);
      }).toThrow("ECS Container Container must have at least one of 'memoryLimitMiB' or 'memoryReservationMiB' specified");
    });

    test.each([true, false])('set enableFaultInjection to %s.', (enableFaultInjection) => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        compatibility: ecs.Compatibility.EC2,
        enableFaultInjection,
        networkMode: ecs.NetworkMode.HOST,
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        EnableFaultInjection: enableFaultInjection,
      });
    });

    test('throws when enableFaultInjection is true with non AWSVPC or HOST Network Mode', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // THEN
      expect(() => {
        new ecs.TaskDefinition(stack, 'TD', {
          cpu: '512',
          compatibility: ecs.Compatibility.EC2,
          enableFaultInjection: true,
          networkMode: ecs.NetworkMode.BRIDGE,
        });
      }).toThrow('Only AWS_VPC and HOST Network Modes are supported for enabling Fault Injection, got bridge mode.');
    });

    test('An EC2 task definition renders the runtime platform', () => {
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      new ecs.TaskDefinition(stack, 'TD', {
        compatibility: ecs.Compatibility.EC2,
        runtimePlatform: {
          cpuArchitecture: ecs.CpuArchitecture.X86_64,
          operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
        },
      });

      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        RequiresCompatibilities: ['EC2'],
        RuntimePlatform: {
          CpuArchitecture: 'X86_64',
          OperatingSystemFamily: 'LINUX',
        },
      });
    });

    test('Ec2TaskDefinition does not render a runtime platform by default', () => {
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      new ecs.Ec2TaskDefinition(stack, 'TD');

      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        NetworkMode: 'bridge',
        RequiresCompatibilities: ['EC2'],
        RuntimePlatform: Match.absent(),
      });
    });

    test('An EC2 task definition with a Windows runtime platform needs no task size and uses the default Docker network mode', () => {
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      new ecs.TaskDefinition(stack, 'TD', {
        compatibility: ecs.Compatibility.EC2,
        runtimePlatform: {
          operatingSystemFamily: ecs.OperatingSystemFamily.WINDOWS_SERVER_2022_CORE,
        },
      });

      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        Cpu: Match.absent(),
        Memory: Match.absent(),
        NetworkMode: Match.absent(),
        RuntimePlatform: {
          OperatingSystemFamily: 'WINDOWS_SERVER_2022_CORE',
        },
      });
    });

    test.each([
      ['FARGATE', ecs.Compatibility.FARGATE],
      ['EC2_AND_FARGATE', ecs.Compatibility.EC2_AND_FARGATE],
    ])('fails for an invalid Windows task size with %s compatibility', (_name, compatibility) => {
      const stack = new cdk.Stack();

      expect(() => {
        new ecs.TaskDefinition(stack, 'TD', {
          cpu: '256',
          memoryMiB: '1024',
          compatibility,
          runtimePlatform: {
            operatingSystemFamily: ecs.OperatingSystemFamily.WINDOWS_SERVER_2022_CORE,
          },
        });
      }).toThrow('If operatingSystemFamily is WINDOWS_SERVER_2022_CORE, then cpu must be in 1024 (1 vCPU), 2048 (2 vCPU), or 4096 (4 vCPU). Provided value was: 256');
    });

    test('fails when a runtime platform is set on an External task definition', () => {
      const stack = new cdk.Stack();

      expect(() => {
        new ecs.TaskDefinition(stack, 'TD', {
          compatibility: ecs.Compatibility.EXTERNAL,
          runtimePlatform: {
            operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
          },
        });
      }).toThrow('Cannot specify runtimePlatform on tasks that run on External service');
    });
  });

  describe('When importing from an existing Task definition', () => {
    test('can import using a task definition arn', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinitionArn = 'TDArn';

      // WHEN
      const taskDefinition = ecs.TaskDefinition.fromTaskDefinitionArn(stack, 'TD_ID', taskDefinitionArn);

      // THEN
      expect(taskDefinition.taskDefinitionArn).toEqual(taskDefinitionArn);
      expect(taskDefinition.compatibility).toEqual(ecs.Compatibility.EC2_AND_FARGATE);
      expect(taskDefinition.executionRole).toEqual(undefined);
    });

    test('can import a Task Definition using attributes', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const expectTaskDefinitionArn = 'TD_ARN';
      const expectCompatibility = ecs.Compatibility.EC2;
      const expectNetworkMode = ecs.NetworkMode.AWS_VPC;
      const expectTaskRole = new iam.Role(stack, 'TaskRole', {
        assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      });
      const expectExecutionRole = new iam.Role(stack, 'ExecutionRole', {
        assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      });

      // WHEN
      const taskDefinition = ecs.TaskDefinition.fromTaskDefinitionAttributes(stack, 'TD_ID', {
        taskDefinitionArn: expectTaskDefinitionArn,
        compatibility: expectCompatibility,
        networkMode: expectNetworkMode,
        taskRole: expectTaskRole,
        executionRole: expectExecutionRole,
      });

      // THEN
      expect(taskDefinition.taskDefinitionArn).toEqual(expectTaskDefinitionArn);
      expect(taskDefinition.compatibility).toEqual(expectCompatibility);
      expect(taskDefinition.executionRole).toEqual(expectExecutionRole);
      expect(taskDefinition.networkMode).toEqual(expectNetworkMode);
      expect(taskDefinition.taskRole).toEqual(expectTaskRole);
    });

    test('returns an imported TaskDefinition that will throw an error when trying to access its yet to defined networkMode', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const expectTaskDefinitionArn = 'TD_ARN';
      const expectCompatibility = ecs.Compatibility.EC2;
      const expectTaskRole = new iam.Role(stack, 'TaskRole', {
        assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      });

      // WHEN
      const taskDefinition = ecs.TaskDefinition.fromTaskDefinitionAttributes(stack, 'TD_ID', {
        taskDefinitionArn: expectTaskDefinitionArn,
        compatibility: expectCompatibility,
        taskRole: expectTaskRole,
      });

      // THEN
      expect(() => {
        taskDefinition.networkMode;
      }).toThrow('This operation requires the networkMode in ImportedTaskDefinition to be defined. ' +
        'Add the \'networkMode\' in ImportedTaskDefinitionProps to instantiate ImportedTaskDefinition');
    });

    test('returns an imported TaskDefinition that will throw an error when trying to access its yet to defined taskRole', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const expectTaskDefinitionArn = 'TD_ARN';
      const expectCompatibility = ecs.Compatibility.EC2;
      const expectNetworkMode = ecs.NetworkMode.AWS_VPC;

      // WHEN
      const taskDefinition = ecs.TaskDefinition.fromTaskDefinitionAttributes(stack, 'TD_ID', {
        taskDefinitionArn: expectTaskDefinitionArn,
        compatibility: expectCompatibility,
        networkMode: expectNetworkMode,
      });

      // THEN
      expect(() => {
        taskDefinition.taskRole;
      }).toThrow('This operation requires the taskRole in ImportedTaskDefinition to be defined. ' +
        'Add the \'taskRole\' in ImportedTaskDefinitionProps to instantiate ImportedTaskDefinition');
    });
  });

  describe('Validate container cpu value', () => {
    describe('when using addContainer', () => {
      test('created successfully if the total CPU allocated to the task and the CPU allocated to the container are the same', () => {
        // GIVEN
        const stack = new cdk.Stack();
        acknowledgeTestValidationRules(stack);
        const taskDefinition = new ecs.TaskDefinition(stack, 'TaskDef', {
          cpu: '512',
          memoryMiB: '512',
          compatibility: ecs.Compatibility.FARGATE,
        });

        // WHEN
        const container1 = taskDefinition.addContainer('Container', {
          image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
          cpu: 256,
        });
        const container2 = taskDefinition.addContainer('Container2', {
          image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
          cpu: 256,
        });

        // THEN
        expect(container1.cpu).toBe(256);
        expect(container2.cpu).toBe(256);
      });

      test('throws an error if the total CPU allocated to the container exceeds the task CPU', () => {
        // GIVEN
        const stack = new cdk.Stack();
        acknowledgeTestValidationRules(stack);
        const taskDefinition = new ecs.TaskDefinition(stack, 'TaskDef', {
          cpu: '256',
          memoryMiB: '512',
          compatibility: ecs.Compatibility.FARGATE,
        });

        // WHEN
        taskDefinition.addContainer('Container', {
          image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
          cpu: 256,
        });

        // THEN
        expect(() => {
          taskDefinition.addContainer('Container2', {
            image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
            cpu: 256,
          });
        }).toThrow('The sum of all container cpu values cannot be greater than the value of the task cpu');
      });
    });

    describe('when using ContainerDefinition constructor', () => {
      test('created successfully if the total CPU allocated to the task and the CPU allocated to the container are the same', () => {
        // GIVEN
        const stack = new cdk.Stack();
        acknowledgeTestValidationRules(stack);
        const taskDefinition = new ecs.TaskDefinition(stack, 'TaskDef', {
          cpu: '512',
          memoryMiB: '512',
          compatibility: ecs.Compatibility.FARGATE,
        });

        // WHEN
        const container1 = new ecs.ContainerDefinition(stack, 'Container', {
          taskDefinition,
          image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
          cpu: 256,
        });
        const container2 = new ecs.ContainerDefinition(stack, 'Container2', {
          taskDefinition,
          image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
          cpu: 256,
        });

        // THEN
        expect(container1.cpu).toBe(256);
        expect(container2.cpu).toBe(256);
      });

      test('throws an error if the total CPU allocated to the container exceeds the task CPU', () => {
        // GIVEN
        const stack = new cdk.Stack();
        acknowledgeTestValidationRules(stack);
        const taskDefinition = new ecs.TaskDefinition(stack, 'TaskDef', {
          cpu: '256',
          memoryMiB: '512',
          compatibility: ecs.Compatibility.FARGATE,
        });

        // WHEN
        new ecs.ContainerDefinition(stack, 'Container', {
          taskDefinition,
          image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
          cpu: 256,
        });

        // THEN
        expect(() => {
          new ecs.ContainerDefinition(stack, 'Container2', {
            taskDefinition,
            image: ecs.ContainerImage.fromRegistry('/aws/aws-example-app'),
            cpu: 256,
          });
        }).toThrow('The sum of all container cpu values cannot be greater than the value of the task cpu');
      });
    });
  });
});

describe('task definition revision', () => {
  describe('validate revision number', () => {
    test('should throw if zero', () => {
      expect(() => {
        ecs.TaskDefinitionRevision.of(0);
      }).toThrow(/must be 'latest' or a positive number, got 0/);
    });
    test('should throw if negative', () => {
      expect(() => {
        ecs.TaskDefinitionRevision.of(-5);
      }).toThrow(/must be 'latest' or a positive number, got -5/);
    });
    test('should succeed if positive', () => {
      expect(() => {
        ecs.TaskDefinitionRevision.of(21);
      }).not.toThrow();
    });
  });
});

describe('Managed Instances compatibility', () => {
  describe('When creating a task definition with Managed Instances compatibility', () => {
    test('A task definition with Managed Instances compatibility defaults to networkmode AwsVpc', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.MANAGED_INSTANCES,
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        NetworkMode: 'awsvpc',
        RequiresCompatibilities: ['MANAGED_INSTANCES'],
      });
    });

    test('allows Host network mode for Managed Instances', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.MANAGED_INSTANCES,
        networkMode: ecs.NetworkMode.HOST,
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        NetworkMode: 'host',
      });
    });

    test('throws when using Bridge network mode with Managed Instances', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // THEN
      expect(() => {
        new ecs.TaskDefinition(stack, 'TD', {
          cpu: '512',
          memoryMiB: '512',
          compatibility: ecs.Compatibility.MANAGED_INSTANCES,
          networkMode: ecs.NetworkMode.BRIDGE,
        });
      }).toThrow('Managed Instances tasks can only have AwsVpc or Host network mode, got: bridge');
    });

    test('throws when using None network mode with Managed Instances', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // THEN
      expect(() => {
        new ecs.TaskDefinition(stack, 'TD', {
          cpu: '512',
          memoryMiB: '512',
          compatibility: ecs.Compatibility.MANAGED_INSTANCES,
          networkMode: ecs.NetworkMode.NONE,
        });
      }).toThrow('Managed Instances tasks can only have AwsVpc or Host network mode, got: none');
    });

    test('throws when using inference accelerators with Managed Instances', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // THEN
      expect(() => {
        new ecs.TaskDefinition(stack, 'TD', {
          cpu: '512',
          memoryMiB: '512',
          compatibility: ecs.Compatibility.MANAGED_INSTANCES,
          inferenceAccelerators: [{
            deviceName: 'device1',
            deviceType: 'eia2.medium',
          }],
        });
      }).toThrow('Cannot use inference accelerators on tasks that run on Managed Instances');
    });

    test('throws when using ephemeral storage with Managed Instances', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // THEN
      expect(() => {
        new ecs.TaskDefinition(stack, 'TD', {
          cpu: '512',
          memoryMiB: '512',
          compatibility: ecs.Compatibility.MANAGED_INSTANCES,
          ephemeralStorageGiB: 30,
        });
      }).toThrow('Ephemeral storage is not supported for tasks running on Managed Instances');
    });

    test('throws when using IPC mode with Managed Instances', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // THEN
      expect(() => {
        new ecs.TaskDefinition(stack, 'TD', {
          cpu: '512',
          memoryMiB: '512',
          compatibility: ecs.Compatibility.MANAGED_INSTANCES,
          ipcMode: ecs.IpcMode.HOST,
        });
      }).toThrow('IPC mode is not supported for tasks running on Managed Instances');
    });

    test('throws when using proxy configuration with Managed Instances', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const proxyConfig = new ecs.AppMeshProxyConfiguration({
        containerName: 'envoy',
        properties: {
          appPorts: [8080],
          proxyEgressPort: 15001,
          proxyIngressPort: 15000,
          ignoredUID: 1337,
          egressIgnoredIPs: ['169.254.170.2', '169.254.169.254'],
        },
      });

      // THEN
      expect(() => {
        new ecs.TaskDefinition(stack, 'TD', {
          cpu: '512',
          memoryMiB: '512',
          compatibility: ecs.Compatibility.MANAGED_INSTANCES,
          proxyConfiguration: proxyConfig,
        });
      }).toThrow('Proxy configuration is not supported for tasks running on Managed Instances');
    });

    test('throws when using non-Linux operating system family with Managed Instances', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // THEN
      expect(() => {
        new ecs.TaskDefinition(stack, 'TD', {
          cpu: '512',
          memoryMiB: '512',
          compatibility: ecs.Compatibility.MANAGED_INSTANCES,
          runtimePlatform: {
            operatingSystemFamily: ecs.OperatingSystemFamily.WINDOWS_SERVER_2019_CORE,
          },
        });
      }).toThrow('Managed Instances tasks only support LINUX operating system family, got: WINDOWS_SERVER_2019_CORE');
    });

    test('allows Linux operating system family with Managed Instances', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.MANAGED_INSTANCES,
        runtimePlatform: {
          operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
        },
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        RuntimePlatform: {
          OperatingSystemFamily: 'LINUX',
        },
      });
    });

    test('allows runtime platform with Managed Instances', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);

      // WHEN
      new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.MANAGED_INSTANCES,
        runtimePlatform: {
          cpuArchitecture: ecs.CpuArchitecture.ARM64,
          operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
        },
      });

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        RuntimePlatform: {
          CpuArchitecture: 'ARM64',
          OperatingSystemFamily: 'LINUX',
        },
      });
    });

    test('throws when using DockerVolumeConfiguration with Managed Instances', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.MANAGED_INSTANCES,
      });

      // THEN
      expect(() => {
        taskDefinition.addVolume({
          name: 'my-volume',
          dockerVolumeConfiguration: {
            driver: 'local',
            scope: ecs.Scope.TASK,
          },
        });
      }).toThrow("DockerVolumeConfiguration is not supported for tasks running on Managed Instances. Volume 'my-volume' cannot use dockerVolumeConfiguration");
    });

    test('isManagedInstancesCompatible returns true for MANAGED_INSTANCES compatibility', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.MANAGED_INSTANCES,
      });

      // THEN
      expect(taskDefinition.isManagedInstancesCompatible).toBe(true);
      expect(taskDefinition.isEc2Compatible).toBe(false);
      expect(taskDefinition.isFargateCompatible).toBe(false);
      expect(taskDefinition.isExternalCompatible).toBe(false);
    });

    test('isManagedInstancesCompatible returns true for EC2_AND_MANAGED_INSTANCES compatibility', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.EC2_AND_MANAGED_INSTANCES,
      });

      // THEN
      expect(taskDefinition.isManagedInstancesCompatible).toBe(true);
      expect(taskDefinition.isEc2Compatible).toBe(true);
      expect(taskDefinition.isFargateCompatible).toBe(false);
      expect(taskDefinition.isExternalCompatible).toBe(false);
    });

    test('isManagedInstancesCompatible returns true for FARGATE_AND_MANAGED_INSTANCES compatibility', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.FARGATE_AND_MANAGED_INSTANCES,
      });

      // THEN
      expect(taskDefinition.isManagedInstancesCompatible).toBe(true);
      expect(taskDefinition.isEc2Compatible).toBe(false);
      expect(taskDefinition.isFargateCompatible).toBe(true);
      expect(taskDefinition.isExternalCompatible).toBe(false);
    });

    test('placement constraints are not rendered for Managed Instances compatible tasks', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.MANAGED_INSTANCES,
      });

      // WHEN
      taskDefinition.addPlacementConstraint(ecs.PlacementConstraint.memberOf('attribute:ecs.instance-type =~ t2.*'));

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ECS::TaskDefinition', {
        PlacementConstraints: Match.absent(),
      });
    });
  });

  describe('Volume validation with configuredAtLaunch', () => {
    test('throws when volume with configuredAtLaunch has other configurations', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.FARGATE,
      });

      // THEN
      expect(() => {
        taskDefinition.addVolume({
          name: 'my-volume',
          configuredAtLaunch: true,
          host: {
            sourcePath: '/path/to/source',
          },
        });
      }).toThrow("Volume Configurations must not be specified for 'my-volume' when 'configuredAtLaunch' is set to true");
    });

    test('throws when volume with configuredAtLaunch has dockerVolumeConfiguration', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.EC2,
      });

      // THEN
      expect(() => {
        taskDefinition.addVolume({
          name: 'my-volume',
          configuredAtLaunch: true,
          dockerVolumeConfiguration: {
            driver: 'local',
            scope: ecs.Scope.TASK,
          },
        });
      }).toThrow("Volume Configurations must not be specified for 'my-volume' when 'configuredAtLaunch' is set to true");
    });

    test('throws when volume with configuredAtLaunch has efsVolumeConfiguration', () => {
      // GIVEN
      const stack = new cdk.Stack();
      acknowledgeTestValidationRules(stack);
      const taskDefinition = new ecs.TaskDefinition(stack, 'TD', {
        cpu: '512',
        memoryMiB: '512',
        compatibility: ecs.Compatibility.FARGATE,
      });

      // THEN
      expect(() => {
        taskDefinition.addVolume({
          name: 'my-volume',
          configuredAtLaunch: true,
          efsVolumeConfiguration: {
            fileSystemId: 'fs-12345678',
          },
        });
      }).toThrow("Volume Configurations must not be specified for 'my-volume' when 'configuredAtLaunch' is set to true");
    });
  });
});
