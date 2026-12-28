import { KubectlV31Layer } from '@aws-cdk/lambda-layer-kubectl-v31';
import { capitalizePropertyNames } from './utils';
import { Annotations, Match, Template } from '../../assertions';
import * as ec2 from '../../aws-ec2';
import * as eks from '../../aws-eks';
import { ArnPrincipal, Role, ServicePrincipal } from '../../aws-iam';
import { Stack, Duration, Tags, CfnParameter, App, Validations } from '../../core';
import * as cxapi from '../../cx-api';
import type { CfnComputeEnvironmentProps, ManagedEc2EcsComputeEnvironmentProps, ManagedEc2EksComputeEnvironmentProps } from '../lib';
import { AllocationStrategy, ManagedEc2EcsComputeEnvironment, ManagedEc2EksComputeEnvironment, FargateComputeEnvironment, EcsMachineImageType, EksMachineImageType, DefaultInstanceClass } from '../lib';

const defaultExpectedEcsProps: CfnComputeEnvironmentProps = {
  type: 'managed',
  computeEnvironmentName: undefined,
  serviceRole: undefined,
  state: 'ENABLED',
  eksConfiguration: undefined,
  computeResources: {
    allocationStrategy: AllocationStrategy.BEST_FIT_PROGRESSIVE,
    bidPercentage: undefined,
    desiredvCpus: undefined,
    maxvCpus: 256,
    type: 'EC2',
    ec2Configuration: undefined,
    minvCpus: 0,
    subnets: [
      { Ref: 'vpcPrivateSubnet1Subnet934893E8' } as any,
      { Ref: 'vpcPrivateSubnet2Subnet7031C2BA' } as any,
    ],
    ec2KeyPair: undefined,
    imageId: undefined,
    instanceRole: { 'Fn::GetAtt': ['MyCEInstanceProfile6D69963F', 'Arn'] } as any,
    instanceTypes: ['optimal'],
    launchTemplate: undefined,
    placementGroup: undefined,
    securityGroupIds: [{
      'Fn::GetAtt': ['MyCESecurityGroup81DCAA06', 'GroupId'],
    }] as any,
    spotIamFleetRole: undefined,
    updateToLatestImageVersion: undefined,
  },
  replaceComputeEnvironment: false,
};

const defaultExpectedEksProps: CfnComputeEnvironmentProps = {
  ...defaultExpectedEcsProps,
  eksConfiguration: {
    eksClusterArn: {
      'Fn::GetAtt': ['eksTestCluster1B416C0E', 'Arn'],
    } as any,
    kubernetesNamespace: 'cdk-test-namespace',
  },
};

let stack: Stack;
let vpc: ec2.Vpc;

let pascalCaseExpectedEcsProps: any;
let pascalCaseExpectedEksProps: any;
let defaultComputeResources: any;

let defaultEcsProps: ManagedEc2EcsComputeEnvironmentProps;
let defaultEksProps: ManagedEc2EksComputeEnvironmentProps;

let expectedProps: any;
let defaultProps: any;

describe.each([ManagedEc2EcsComputeEnvironment, ManagedEc2EksComputeEnvironment])('%p type ComputeEnvironment', (ComputeEnvironment) => {
  beforeEach(() => {
    stack = new Stack();
    Validations.of(stack).acknowledge({
      id: 'CloudFormation-Validate::E3060',
      reason: 'CIDRs dont make sense',
    });
    vpc = new ec2.Vpc(stack, 'vpc');

    pascalCaseExpectedEcsProps = capitalizePropertyNames(stack, defaultExpectedEcsProps);
    pascalCaseExpectedEksProps = capitalizePropertyNames(stack, defaultExpectedEksProps);
    defaultComputeResources = pascalCaseExpectedEcsProps.ComputeResources;

    defaultEcsProps = {
      vpc,
    };
    defaultEksProps = {
      vpc,
      kubernetesNamespace: 'cdk-test-namespace',
      eksCluster: new eks.Cluster(stack, 'eksTestCluster', {
        version: eks.KubernetesVersion.V1_24,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      }),
    };
    expectedProps = ComputeEnvironment === ManagedEc2EcsComputeEnvironment
      ? pascalCaseExpectedEcsProps
      : pascalCaseExpectedEksProps;
    defaultProps = ComputeEnvironment === ManagedEc2EcsComputeEnvironment
      ? defaultEcsProps as ManagedEc2EcsComputeEnvironmentProps
      : defaultEksProps as ManagedEc2EksComputeEnvironmentProps;
  });

  test('default props', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
    });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::InstanceProfile', {
      Roles: [{ Ref: 'MyCEInstanceProfileRole895D248D' }],
    });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [{
          Action: 'sts:AssumeRole',
          Effect: 'Allow',
          Principal: { Service: 'ec2.amazonaws.com' },
        }],
        Version: '2012-10-17',
      },
    });
  });

  test('can specify maxvCpus', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      maxvCpus: 512,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        MaxvCpus: 512,
      },
    });
  });

  test('can specify parameterized maxvCpus', () => {
    // WHEN
    const maxVCpuParameter = new CfnParameter(stack, 'MaxVCpuParameter', {
      default: 512,
      minValue: 1,
      type: 'Number',
    });

    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      maxvCpus: maxVCpuParameter.valueAsNumber,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        MaxvCpus: {
          Ref: 'MaxVCpuParameter',
        },
      },
    });
  });

  test('can specify minvCpus', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      minvCpus: 8,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        MinvCpus: 8,
      },
    });
  });

  test('can specify parameterized minvCpus', () => {
    // WHEN
    const minVCpuParameter = new CfnParameter(stack, 'MinVCpuParameter', {
      default: 512,
      minValue: 1,
      type: 'Number',
    });

    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      minvCpus: minVCpuParameter.valueAsNumber,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        MinvCpus: {
          Ref: 'MinVCpuParameter',
        },
      },
    });
  });

  test('can specify spotBidPercentage as a parameter', () => {
    // WHEN
    const spotBidPercentageParameter = new CfnParameter(stack, 'SpotBidPercentageParameter', {
      default: 100,
      minValue: 1,
      type: 'Number',
    });

    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      spot: true,
      spotBidPercentage: spotBidPercentageParameter.valueAsNumber,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        Type: 'SPOT',
        AllocationStrategy: AllocationStrategy.SPOT_PRICE_CAPACITY_OPTIMIZED,
        BidPercentage: {
          Ref: 'SpotBidPercentageParameter',
        },
      },
    });
  });

  test('can be disabled', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      enabled: false,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      State: 'DISABLED',
    });
  });

  test('spot => AllocationStrategy.SPOT_PRICE_CAPACITY_OPTIMIZED', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      spot: true,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        Type: 'SPOT',
        AllocationStrategy: 'SPOT_PRICE_CAPACITY_OPTIMIZED',
      },
    });
  });

  test('images are correctly rendered as EC2ConfigurationObjects', () => {
    const expectedImageType = ComputeEnvironment === ManagedEc2EcsComputeEnvironment
      ? EcsMachineImageType.ECS_AL2
      : EksMachineImageType.EKS_AL2;

    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      images: [
        {
          image: ec2.MachineImage.latestAmazonLinux2(),
        },
      ],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        Ec2Configuration: [
          {
            ImageIdOverride: { Ref: 'SsmParameterValueawsserviceamiamazonlinuxlatestamzn2amikernel510hvmx8664gp2C96584B6F00A464EAD1953AFF4B05118Parameter' },
            ImageType: expectedImageType,
          },
        ],
      },
    });
  });

  test('instance classes are correctly rendered', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      instanceClasses: [ec2.InstanceClass.R4],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        InstanceTypes: [
          'r4',
          'optimal',
        ],
      },
    });
  });

  test('instance types are correctly rendered', () => {
    // WHEN
    const ce = new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      instanceTypes: [ec2.InstanceType.of(ec2.InstanceClass.R4, ec2.InstanceSize.LARGE)],
    });

    ce.addInstanceClass(ec2.InstanceClass.M4);
    ce.addInstanceType(ec2.InstanceType.of(ec2.InstanceClass.C4, ec2.InstanceSize.LARGE));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        InstanceTypes: [
          'r4.large',
          'c4.large',
          'm4',
          'optimal',
        ],
      },
    });
  });

  test('respects useOptimalInstanceClasses: false', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      useOptimalInstanceClasses: false,
      instanceClasses: [ec2.InstanceClass.R4],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        InstanceTypes: [
          'r4',
        ],
      },
    });
  });

  test('does not throw with useOptimalInstanceClasses: false and a call to addInstanceClass()', () => {
    // WHEN
    const myCE = new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      useOptimalInstanceClasses: false,
    });

    myCE.addInstanceClass(ec2.InstanceClass.C4);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        InstanceTypes: [
          'c4',
        ],
      },
    });
  });

  test('does not throw with useOptimalInstanceClasses: false and a call to addInstanceType()', () => {
    // WHEN
    const myCE = new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      useOptimalInstanceClasses: false,
    });

    myCE.addInstanceType(ec2.InstanceType.of(ec2.InstanceClass.C4, ec2.InstanceSize.XLARGE112));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        InstanceTypes: [
          'c4.112xlarge',
        ],
      },
    });
  });

  test('creates and uses instanceProfile, even when instanceRole is specified', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      instanceRole: new Role(stack, 'myRole', {
        assumedBy: new ServicePrincipal('foo.amazonaws.com', {
          region: 'bermuda-triangle-1337',
        }),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        // instanceRole is unchanged from default
      },
    });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::InstanceProfile', {
      Roles: [{ Ref: 'myRoleE60D68E8' }],
    });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [{
          Action: 'sts:AssumeRole',
          Effect: 'Allow',
          Principal: { Service: 'foo.amazonaws.com' },
        }],
        Version: '2012-10-17',
      },
    });
  });

  test('respects launch template', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      launchTemplate: new ec2.LaunchTemplate(stack, 'launchTemplate'),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        LaunchTemplate: {
          LaunchTemplateId: { Ref: 'launchTemplateDEE5742D' },
        },
      },
    });
  });

  test('respects name', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      computeEnvironmentName: 'NamedCE',
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeEnvironmentName: 'NamedCE',
      ComputeResources: {
        ...defaultComputeResources,
      },
    });
  });

  test('respects placement group', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      placementGroup: new ec2.PlacementGroup(stack, 'myPlacementGroup'),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        PlacementGroup: {
          'Fn::GetAtt': ['myPlacementGroup2E94D14E', 'GroupName'],
        },
      },
    });
  });

  test('respects replaceComputeEnvironment', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      replaceComputeEnvironment: true,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
      },
      ReplaceComputeEnvironment: true,
    });
  });

  test('respects security groups', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      securityGroups: [new ec2.SecurityGroup(stack, 'TestSG', {
        vpc,
        allowAllOutbound: false,
      })],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        SecurityGroupIds: [{
          'Fn::GetAtt': ['TestSG581D3391', 'GroupId'],
        }],
      },
    });
  });

  test('respects service role', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      serviceRole: new Role(stack, 'TestSLR', {
        assumedBy: new ServicePrincipal('cdk.amazonaws.com'),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ServiceRole: {
        'Fn::GetAtt': ['TestSLR05974C22', 'Arn'],
      },
      ComputeResources: {
        ...defaultComputeResources,
      },
    });
  });

  test('respects vpcSubnets', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpcSubnets: {
        subnets: [new ec2.Subnet(stack, 'testSubnet', {
          availabilityZone: 'az-3',
          cidrBlock: '10.0.0.0/32',
          vpcId: new ec2.Vpc(stack, 'subnetVpc').vpcId,
        })],
      },
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        Subnets: [
          { Ref: 'testSubnet42F0FA0C' },
        ],
      },
    });
  });

  test('respects updateTimeout', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      updateTimeout: Duration.minutes(1),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
      },
      UpdatePolicy: {
        JobExecutionTimeoutMinutes: 1,
      },
    });
  });

  test('respects terminateOnUpdate', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      terminateOnUpdate: false,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
      },
      UpdatePolicy: {
        TerminateJobsOnUpdate: false,
      },
    });
  });

  test('respects updateToLatestImageVersion', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      updateToLatestImageVersion: false,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        UpdateToLatestImageVersion: false,
      },
    });
  });

  test('respects tags', () => {
    // WHEN
    const ce = new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
    });

    Tags.of(ce).add('superfood', 'acai');
    Tags.of(ce).add('super', 'salamander');

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...expectedProps,
      ComputeResources: {
        ...defaultComputeResources,
        Tags: {
          superfood: 'acai',
          super: 'salamander',
        },
      },
    });
  });

  test('can be imported from arn', () => {
    // WHEN
    const ce = ManagedEc2EcsComputeEnvironment.fromManagedEc2EcsComputeEnvironmentArn(stack, 'import', 'arn:aws:batch:us-east-1:123456789012:compute-environment/ce-name');

    // THEN
    expect(ce.computeEnvironmentArn).toEqual('arn:aws:batch:us-east-1:123456789012:compute-environment/ce-name');
  });

  test('attach necessary managed policy to instance role', () => {
    // WHEN
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', {
      ManagedPolicyArns: [
        {
          'Fn::Join': [
            '',
            [
              'arn:',
              {
                Ref: 'AWS::Partition',
              },
              ':iam::aws:policy/service-role/AmazonEC2ContainerServiceforEC2Role',
            ],
          ],
        },
      ],
    });
  });

  test('throws when no instance types are provided', () => {
    new ComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      useOptimalInstanceClasses: false,
      vpc,
    });

    expect(() => {
      Template.fromStack(stack);
    }).toThrow(/'defaultInstanceClasses' undefined without specifying any instance types or classes/);
  });

  test('throws error when AllocationStrategy.SPOT_CAPACITY_OPTIMIZED is used without specfiying spot', () => {
    // THEN
    expect(() => {
      new ComputeEnvironment(stack, 'MyCE', {
        ...defaultProps,
        vpc,
        allocationStrategy: AllocationStrategy.SPOT_CAPACITY_OPTIMIZED,
      });
    }).toThrow(/Managed ComputeEnvironment 'MyCE' specifies 'AllocationStrategy.SPOT_CAPACITY_OPTIMIZED' without using spot instances/);
  });

  test('throws error when AllocationStrategy.SPOT_PRICE_CAPACITY_OPTIMIZED is used without specfiying spot', () => {
    // THEN
    expect(() => {
      new ComputeEnvironment(stack, 'MyCE', {
        ...defaultProps,
        vpc,
        allocationStrategy: AllocationStrategy.SPOT_PRICE_CAPACITY_OPTIMIZED,
      });
    }).toThrow(/Managed ComputeEnvironment 'MyCE' specifies 'AllocationStrategy.SPOT_PRICE_CAPACITY_OPTIMIZED' without using spot instances/);
  });

  test('throws error when spotBidPercentage is specified without spot', () => {
    // THEN
    expect(() => {
      new ComputeEnvironment(stack, 'MyCE', {
        ...defaultProps,
        vpc,
        spotBidPercentage: 80,
      });
    }).toThrow(/Managed ComputeEnvironment 'MyCE' specifies 'spotBidPercentage' without specifying 'spot'/);
  });

  test('throws error when spotBidPercentage is specified and spot is false', () => {
    // THEN
    expect(() => {
      new ComputeEnvironment(stack, 'MyCE', {
        ...defaultProps,
        vpc,
        spotBidPercentage: 80,
        spot: false,
      });
    }).toThrow(/Managed ComputeEnvironment 'MyCE' specifies 'spotBidPercentage' without specifying 'spot'/);
  });

  test('throws error when spotBidPercentage is a parameter and spot is not enabled', () => {
    // THEN
    expect(() => {
      new ComputeEnvironment(stack, 'MyCE', {
        ...defaultProps,
        vpc,
        spotBidPercentage: new CfnParameter(stack, 'SpotBidPercentageParameter', {
          type: 'Number',
        }),
        spot: false,
      });
    }).toThrow(/Managed ComputeEnvironment 'MyCE' specifies 'spotBidPercentage' without specifying 'spot'/);
  });

  test('throws error when spotBidPercentage > 100', () => {
    // THEN
    expect(() => {
      new ComputeEnvironment(stack, 'MyCE', {
        ...defaultProps,
        vpc,
        spotBidPercentage: 120,
        spot: true,
      });
    }).toThrow(/Managed ComputeEnvironment 'MyCE' specifies 'spotBidPercentage' > 100/);
  });

  test('throws error when spotBidPercentage < 0', () => {
    // THEN
    expect(() => {
      new ComputeEnvironment(stack, 'MyCE', {
        ...defaultProps,
        vpc,
        spotBidPercentage: -120,
        spot: true,
      });
    }).toThrow(/Managed ComputeEnvironment 'MyCE' specifies 'spotBidPercentage' < 0/);
  });

  test('throws error when minvCpus > maxvCpus', () => {
    // THEN
    expect(() => {
      new ComputeEnvironment(stack, 'MyCE', {
        ...defaultProps,
        vpc,
        maxvCpus: 512,
        minvCpus: 1024,
      });
    }).toThrow(/Managed ComputeEnvironment 'MyCE' has 'minvCpus' = 1024 > 'maxvCpus' = 512; 'minvCpus' cannot be greater than 'maxvCpus'/);
  });

  test('skips validation for minvCpus < maxvCpus check when either properties are tokens', () => {
    // WHEN
    const minVCpuParameter = new CfnParameter(stack, 'MinVCpuParameter', {
      default: 512,
      minValue: 0,
      type: 'Number',
    });

    const maxVCpuParameter = new CfnParameter(stack, 'MaxVCpuParameter', {
      default: 512,
      minValue: 1,
      type: 'Number',
    });

    // THEN
    expect(() => {
      new ComputeEnvironment(stack, 'MyCE', {
        ...defaultProps,
        vpc,
        maxvCpus: maxVCpuParameter.valueAsNumber,
        minvCpus: 1024,
      });

      new ComputeEnvironment(stack, 'MyOtherCE', {
        ...defaultProps,
        vpc,
        maxvCpus: 1024,
        minvCpus: minVCpuParameter.valueAsNumber,
      });
    }).not.toThrow(/Managed ComputeEnvironment 'MyCE' has 'minvCpus' = 1024 > 'maxvCpus' = 512; 'minvCpus' cannot be greater than 'maxvCpus'/);
  });

  test('throws error when minvCpus < 0', () => {
    // THEN
    expect(() => {
      new ComputeEnvironment(stack, 'MyCE', {
        ...defaultProps,
        vpc,
        minvCpus: -256,
      });
    }).toThrow(/Managed ComputeEnvironment 'MyCE' has 'minvCpus' = -256 < 0; 'minvCpus' cannot be less than zero/);
  });
});

describe('ManagedEc2EcsComputeEnvironment', () => {
  beforeEach(() => {
    stack = new Stack();
    vpc = new ec2.Vpc(stack, 'vpc');

    pascalCaseExpectedEcsProps = capitalizePropertyNames(stack, defaultExpectedEcsProps);
    pascalCaseExpectedEksProps = capitalizePropertyNames(stack, defaultExpectedEksProps);
    defaultComputeResources = pascalCaseExpectedEcsProps.ComputeResources;

    defaultEcsProps = {
      vpc,
    };
    defaultEksProps = {
      vpc,
      kubernetesNamespace: 'cdk-test-namespace',
      eksCluster: new eks.Cluster(stack, 'eksTestCluster', {
        version: eks.KubernetesVersion.V1_24,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      }),
    };
  });

  test('respects spotFleetRole', () => {
    // WHEN
    new ManagedEc2EcsComputeEnvironment(stack, 'MyCE', {
      ...defaultEcsProps,
      spot: true,
      spotFleetRole: new Role(stack, 'SpotFleetRole', {
        assumedBy: new ArnPrincipal('arn:aws:iam:123456789012:magicuser/foobar'),
      }),
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...pascalCaseExpectedEcsProps,
      ComputeResources: {
        ...defaultComputeResources,
        AllocationStrategy: AllocationStrategy.SPOT_PRICE_CAPACITY_OPTIMIZED,
        Type: 'SPOT',
        SpotIamFleetRole: {
          'Fn::GetAtt': ['SpotFleetRole6D4F7558', 'Arn'],
        },
      },
    });
  });

  test('image types are correctly rendered as EC2ConfigurationObjects', () => {
    // WHEN
    new ManagedEc2EcsComputeEnvironment(stack, 'MyCE', {
      ...defaultEcsProps,
      vpc,
      images: [
        {
          imageType: EcsMachineImageType.ECS_AL2_NVIDIA,
        },
      ],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...pascalCaseExpectedEcsProps,
      ComputeResources: {
        ...defaultComputeResources,
        Ec2Configuration: [
          {
            ImageType: 'ECS_AL2_NVIDIA',
          },
        ],
      },
    });
  });

  test('ECS_AL2023_NVIDIA image type is correctly rendered', () => {
    new ManagedEc2EcsComputeEnvironment(stack, 'MyCE', {
      ...defaultEcsProps,
      vpc,
      images: [
        {
          imageType: EcsMachineImageType.ECS_AL2023_NVIDIA,
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...pascalCaseExpectedEcsProps,
      ComputeResources: {
        ...defaultComputeResources,
        Ec2Configuration: [
          {
            ImageType: 'ECS_AL2023_NVIDIA',
          },
        ],
      },
    });
  });

  test('Amazon Linux 2023 NVIDIA does not support A1 instances.', () => {
    expect(() => new ManagedEc2EcsComputeEnvironment(stack, 'Al2023NvidiaA1InstanceClass', {
      ...defaultEcsProps,
      instanceClasses: [ec2.InstanceClass.A1],
      vpc,
      images: [
        {
          imageType: EcsMachineImageType.ECS_AL2023_NVIDIA,
        },
      ],
    })).toThrow(/Amazon Linux 2023 does not support A1 instances/);
  });

  test('Amazon Linux 2023 does not support A1 instances.', () => {
    expect(() => new ManagedEc2EcsComputeEnvironment(stack, 'Al2023A1InstanceClass', {
      ...defaultEcsProps,
      instanceClasses: [ec2.InstanceClass.A1],
      vpc,
      images: [
        {
          imageType: EcsMachineImageType.ECS_AL2023,
        },
      ],
    })).toThrow(/Amazon Linux 2023 does not support A1 instances/);

    expect(() => new ManagedEc2EcsComputeEnvironment(stack, 'Al2023A1XlargeInstance', {
      ...defaultEcsProps,
      instanceTypes: [ec2.InstanceType.of(ec2.InstanceClass.A1, ec2.InstanceSize.XLARGE2)],
      vpc,
      images: [
        {
          imageType: EcsMachineImageType.ECS_AL2023,
        },
      ],
    })).toThrow(/Amazon Linux 2023 does not support A1 instances/);

    new ManagedEc2EcsComputeEnvironment(stack, 'Al2A1InstanceClass', {
      ...defaultEcsProps,
      instanceClasses: [ec2.InstanceClass.A1],
      vpc,
      images: [
        {
          imageType: EcsMachineImageType.ECS_AL2,
        },
      ],
    });

    new ManagedEc2EcsComputeEnvironment(stack, 'Al2A1XlargeInstance', {
      ...defaultEcsProps,
      instanceTypes: [ec2.InstanceType.of(ec2.InstanceClass.A1, ec2.InstanceSize.XLARGE2)],
      vpc,
      images: [
        {
          imageType: EcsMachineImageType.ECS_AL2,
        },
      ],
    });
  });

  test('A1 validation catches undefined images when feature flag defaults to AL2023', () => {
    const app = new App({
      context: { [cxapi.BATCH_DEFAULT_AL2023]: true },
    });
    const flagStack = new Stack(app, 'FlagStack');
    const flagVpc = new ec2.Vpc(flagStack, 'vpc');

    expect(() => new ManagedEc2EcsComputeEnvironment(flagStack, 'MyCE', {
      instanceClasses: [ec2.InstanceClass.A1],
      vpc: flagVpc,
    })).toThrow(/Amazon Linux 2023 does not support A1 instances/);
  });

  test('default imageType is ECS_AL2 when feature flag is not set', () => {
    new ManagedEc2EcsComputeEnvironment(stack, 'MyCE', {
      ...defaultEcsProps,
      vpc,
      images: [
        {
          image: ec2.MachineImage.latestAmazonLinux2(),
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ComputeResources: {
        Ec2Configuration: [
          {
            ImageType: EcsMachineImageType.ECS_AL2,
          },
        ],
      },
    });
  });

  test('default imageType is ECS_AL2023 when feature flag is set', () => {
    const app = new App({
      context: { [cxapi.BATCH_DEFAULT_AL2023]: true },
    });
    const flagStack = new Stack(app, 'FlagStack');
    const flagVpc = new ec2.Vpc(flagStack, 'vpc');

    new ManagedEc2EcsComputeEnvironment(flagStack, 'MyCE', {
      vpc: flagVpc,
      images: [
        {
          image: ec2.MachineImage.latestAmazonLinux2(),
        },
      ],
    });

    Template.fromStack(flagStack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ComputeResources: {
        Ec2Configuration: [
          {
            ImageType: EcsMachineImageType.ECS_AL2023,
          },
        ],
      },
    });
  });

  test('can use non-default allocation strategy', () => {
    // WHEN
    new ManagedEc2EcsComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      allocationStrategy: AllocationStrategy.BEST_FIT,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...pascalCaseExpectedEcsProps,
      ComputeResources: {
        ...defaultComputeResources,
        AllocationStrategy: 'BEST_FIT',
      },
    });
  });

  test('spot and AllocationStrategy.BEST_FIT => a default spot fleet role is created', () => {
    // WHEN
    new ManagedEc2EcsComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      spot: true,
      allocationStrategy: AllocationStrategy.BEST_FIT,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...pascalCaseExpectedEcsProps,
      ComputeResources: {
        ...defaultComputeResources,
        Type: 'SPOT',
        AllocationStrategy: 'BEST_FIT',
        SpotIamFleetRole: { 'Fn::GetAtt': ['MyCESpotFleetRole70BE30A0', 'Arn'] },
      },
    });
  });

  test('can use default instance classes', () => {
    // WHEN
    new ManagedEc2EcsComputeEnvironment(stack, 'MyCE', {
      ...defaultProps,
      vpc,
      defaultInstanceClasses: [DefaultInstanceClass.ARM64],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...pascalCaseExpectedEcsProps,
      ComputeResources: {
        ...defaultComputeResources,
        InstanceTypes: ['default_arm64'],
      },
    });
  });

  test('throws when using defaultInstanceClasses and useOptimalInstanceClasses', () => {
    // WHEN
    expect(() => {
      new ManagedEc2EcsComputeEnvironment(stack, 'MyCE', {
        ...defaultEcsProps,
        defaultInstanceClasses: [DefaultInstanceClass.ARM64],
        useOptimalInstanceClasses: true,
      });
    }).toThrow(/cannot use `defaultInstanceClasses` with `useOptimalInstanceClasses`/);
  });

  test('throws when spotFleetRole is specified without spot', () => {
    // WHEN
    expect(() => {
      new ManagedEc2EcsComputeEnvironment(stack, 'MyCE', {
        ...defaultEcsProps,
        spotFleetRole: new Role(stack, 'SpotFleetRole', {
          assumedBy: new ArnPrincipal('arn:aws:iam:123456789012:magicuser/foobar'),
        }),
      });
    }).toThrow(/Managed ComputeEnvironment 'MyCE' specifies 'spotFleetRole' without specifying 'spot'/);
  });
});

describe('ManagedEc2EksComputeEnvironment', () => {
  beforeEach(() => {
    stack = new Stack();
    vpc = new ec2.Vpc(stack, 'vpc');

    pascalCaseExpectedEcsProps = capitalizePropertyNames(stack, defaultExpectedEcsProps);
    pascalCaseExpectedEksProps = capitalizePropertyNames(stack, defaultExpectedEksProps);
    defaultComputeResources = pascalCaseExpectedEcsProps.ComputeResources;

    defaultEcsProps = {
      vpc,
    };
    defaultEksProps = {
      vpc,
      kubernetesNamespace: 'cdk-test-namespace',
      eksCluster: new eks.Cluster(stack, 'eksTestCluster', {
        version: eks.KubernetesVersion.V1_24,
        kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
      }),
    };
  });

  test('default props', () => {
    // WHEN
    new ManagedEc2EksComputeEnvironment(stack, 'MyCE', {
      ...defaultEksProps,
      vpc,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...pascalCaseExpectedEksProps,
      ComputeResources: {
        ...defaultComputeResources,
      },
    });
  });

  test('throws error when AllocationStrategy.BEST_FIT is used', () => {
    // THEN
    expect(() => {
      new ManagedEc2EksComputeEnvironment(stack, 'MyCE', {
        ...defaultProps,
        allocationStrategy: AllocationStrategy.BEST_FIT,
      });
    }).toThrow(/ManagedEc2EksComputeEnvironment 'MyCE' uses invalid allocation strategy 'AllocationStrategy.BEST_FIT'/);
  });

  test('image types are correctly rendered as EC2ConfigurationObjects', () => {
    // WHEN
    new ManagedEc2EksComputeEnvironment(stack, 'MyCE', {
      ...defaultEksProps,
      vpc,
      images: [
        {
          imageType: EksMachineImageType.EKS_AL2_NVIDIA,
        },
      ],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...pascalCaseExpectedEksProps,
      ComputeResources: {
        ...defaultComputeResources,
        Ec2Configuration: [
          {
            ImageType: 'EKS_AL2_NVIDIA',
          },
        ],
      },
    });
  });
  test('EKS_AL2023 image type is correctly rendered', () => {
    new ManagedEc2EksComputeEnvironment(stack, 'MyCE', {
      ...defaultEksProps,
      vpc,
      images: [
        {
          imageType: EksMachineImageType.EKS_AL2023,
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...pascalCaseExpectedEksProps,
      ComputeResources: {
        ...defaultComputeResources,
        Ec2Configuration: [
          {
            ImageType: 'EKS_AL2023',
          },
        ],
      },
    });
  });

  test('EKS_AL2023_NVIDIA image type is correctly rendered', () => {
    new ManagedEc2EksComputeEnvironment(stack, 'MyCE', {
      ...defaultEksProps,
      vpc,
      images: [
        {
          imageType: EksMachineImageType.EKS_AL2023_NVIDIA,
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...pascalCaseExpectedEksProps,
      ComputeResources: {
        ...defaultComputeResources,
        Ec2Configuration: [
          {
            ImageType: 'EKS_AL2023_NVIDIA',
          },
        ],
      },
    });
  });

  test('default imageType is EKS_AL2 when feature flag is not set', () => {
    new ManagedEc2EksComputeEnvironment(stack, 'MyCE', {
      ...defaultEksProps,
      vpc,
      images: [
        {
          image: ec2.MachineImage.latestAmazonLinux2(),
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ComputeResources: {
        Ec2Configuration: [
          {
            ImageType: EksMachineImageType.EKS_AL2,
          },
        ],
      },
    });
  });

  test('default imageType is EKS_AL2023 when feature flag is set', () => {
    const app = new App({
      context: { [cxapi.BATCH_DEFAULT_AL2023]: true },
    });
    const flagStack = new Stack(app, 'FlagStack');
    const flagVpc = new ec2.Vpc(flagStack, 'vpc');

    new ManagedEc2EksComputeEnvironment(flagStack, 'MyCE', {
      eksCluster: new eks.Cluster(flagStack, 'eksCluster', { version: eks.KubernetesVersion.V1_31, kubectlLayer: new KubectlV31Layer(flagStack, 'kubectlLayer') }),
      kubernetesNamespace: 'cdk-test',
      vpc: flagVpc,
      images: [
        {
          image: ec2.MachineImage.latestAmazonLinux2(),
        },
      ],
    });

    Template.fromStack(flagStack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ComputeResources: {
        Ec2Configuration: [
          {
            ImageType: EksMachineImageType.EKS_AL2023,
          },
        ],
      },
    });
  });

  test('sets userdataType to EKS_NODEADM when launch template is used with EKS_AL2023', () => {
    new ManagedEc2EksComputeEnvironment(stack, 'MyCE', {
      ...defaultEksProps,
      vpc,
      launchTemplate: new ec2.LaunchTemplate(stack, 'lt'),
      images: [
        {
          imageType: EksMachineImageType.EKS_AL2023,
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...pascalCaseExpectedEksProps,
      ComputeResources: {
        ...defaultComputeResources,
        LaunchTemplate: {
          UserdataType: 'EKS_NODEADM',
        },
        Ec2Configuration: [
          {
            ImageType: 'EKS_AL2023',
          },
        ],
      },
    });
  });

  test('does not set userdataType when launch template is used with EKS_AL2', () => {
    new ManagedEc2EksComputeEnvironment(stack, 'MyCE', {
      ...defaultEksProps,
      vpc,
      launchTemplate: new ec2.LaunchTemplate(stack, 'lt'),
      images: [
        {
          imageType: EksMachineImageType.EKS_AL2,
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ComputeResources: {
        LaunchTemplate: {
          UserdataType: Match.absent(),
        },
      },
    });
  });

  test('sets userdataType to EKS_NODEADM when launch template is used with EKS_AL2023_NVIDIA', () => {
    new ManagedEc2EksComputeEnvironment(stack, 'MyCE', {
      ...defaultEksProps,
      vpc,
      launchTemplate: new ec2.LaunchTemplate(stack, 'lt'),
      images: [
        {
          imageType: EksMachineImageType.EKS_AL2023_NVIDIA,
        },
      ],
    });

    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ...pascalCaseExpectedEksProps,
      ComputeResources: {
        ...defaultComputeResources,
        LaunchTemplate: {
          UserdataType: 'EKS_NODEADM',
        },
        Ec2Configuration: [
          {
            ImageType: 'EKS_AL2023_NVIDIA',
          },
        ],
      },
    });
  });

  test('sets userdataType to EKS_NODEADM when feature flag defaults to AL2023 with launch template', () => {
    const app = new App({
      context: { [cxapi.BATCH_DEFAULT_AL2023]: true },
    });
    const flagStack = new Stack(app, 'FlagStack');
    const flagVpc = new ec2.Vpc(flagStack, 'vpc');

    new ManagedEc2EksComputeEnvironment(flagStack, 'MyCE', {
      eksCluster: new eks.Cluster(flagStack, 'eksCluster', { version: eks.KubernetesVersion.V1_31, kubectlLayer: new KubectlV31Layer(flagStack, 'kubectlLayer') }),
      kubernetesNamespace: 'cdk-test',
      vpc: flagVpc,
      launchTemplate: new ec2.LaunchTemplate(flagStack, 'lt'),
      images: [
        {
          image: ec2.MachineImage.latestAmazonLinux2(),
        },
      ],
    });

    Template.fromStack(flagStack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ComputeResources: {
        LaunchTemplate: {
          UserdataType: 'EKS_NODEADM',
        },
        Ec2Configuration: [
          {
            ImageType: EksMachineImageType.EKS_AL2023,
          },
        ],
      },
    });
  });
});

describe('FargateComputeEnvironment', () => {
  beforeEach(() => {
    stack = new Stack();
    vpc = new ec2.Vpc(stack, 'vpc');
  });

  test('respects name', () => {
    // WHEN
    new FargateComputeEnvironment(stack, 'maximalPropsFargate', {
      vpc,
      maxvCpus: 512,
      computeEnvironmentName: 'maxPropsFargateCE',
      replaceComputeEnvironment: true,
      spot: true,
      terminateOnUpdate: true,
      updateTimeout: Duration.minutes(30),
      updateToLatestImageVersion: false,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
      ComputeEnvironmentName: 'maxPropsFargateCE',
    });
  });

  describe('enableFargateComputeEnvironmentUpdates feature flag', () => {
    const FLAG = cxapi.BATCH_ENABLE_FARGATE_COMPUTE_ENVIRONMENT_UPDATES;
    const warning = (properties: string) =>
      `The following properties do not apply to Fargate compute environments and are ignored: ${properties}. Remove them from the 'FargateComputeEnvironment'. [ack: @aws-cdk/aws-batch:fargateComputeEnvironmentPropertiesIgnored]`;
    const anyIgnoredPropertiesWarning = Match.stringLikeRegexp('do not apply to Fargate compute environments');
    const failingUpdatesWarning = Match.stringLikeRegexp('Updates of this Fargate compute environment will fail');

    function newStack(context?: Record<string, any>) {
      stack = new Stack(new App({ context }));
      vpc = new ec2.Vpc(stack, 'vpc');
    }

    describe('enabled', () => {
      beforeEach(() => newStack({ [FLAG]: true }));

      test.each([
        [false, 'FARGATE'],
        [true, 'FARGATE_SPOT'],
      ])('does not render the update properties by default with spot: %s', (spot, type) => {
        new FargateComputeEnvironment(stack, 'MyCE', { vpc, spot });

        Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
          Type: 'managed',
          State: 'ENABLED',
          ReplaceComputeEnvironment: Match.absent(),
          UpdatePolicy: Match.absent(),
          ComputeResources: {
            Type: type,
            MaxvCpus: 256,
            UpdateToLatestImageVersion: Match.absent(),
          },
        });
        Annotations.fromStack(stack).hasNoWarning('/Default/MyCE', anyIgnoredPropertiesWarning);
        Annotations.fromStack(stack).hasNoWarning('/Default/MyCE', failingUpdatesWarning);
      });

      test.each([
        ['replaceComputeEnvironment: false', { replaceComputeEnvironment: false }],
        ['terminateOnUpdate', { terminateOnUpdate: true }],
        ['terminateOnUpdate', { terminateOnUpdate: false }],
        ['updateTimeout', { updateTimeout: Duration.minutes(30) }],
        ['updateToLatestImageVersion', { updateToLatestImageVersion: true }],
        ['updateToLatestImageVersion', { updateToLatestImageVersion: false }],
        ['replaceComputeEnvironment: false, terminateOnUpdate, updateTimeout, updateToLatestImageVersion', {
          replaceComputeEnvironment: false,
          terminateOnUpdate: true,
          updateTimeout: Duration.minutes(30),
          updateToLatestImageVersion: true,
        }],
      ])('ignores %s with a warning', (properties, props) => {
        new FargateComputeEnvironment(stack, 'MyCE', { vpc, ...props });

        Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
          ReplaceComputeEnvironment: Match.absent(),
          UpdatePolicy: Match.absent(),
          ComputeResources: { UpdateToLatestImageVersion: Match.absent() },
        });
        Annotations.fromStack(stack).hasWarning('/Default/MyCE', warning(properties));
      });

      test('respects replaceComputeEnvironment: true without a warning', () => {
        new FargateComputeEnvironment(stack, 'MyCE', { vpc, replaceComputeEnvironment: true });

        Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
          ReplaceComputeEnvironment: true,
        });
        Annotations.fromStack(stack).hasNoWarning('/Default/MyCE', anyIgnoredPropertiesWarning);
      });

      test.each([
        ManagedEc2EcsComputeEnvironment,
        ManagedEc2EksComputeEnvironment,
      ])('does not affect %p', (ComputeEnvironment) => {
        new ComputeEnvironment(stack, 'MyCE', {
          vpc,
          eksCluster: eks.Cluster.fromClusterAttributes(stack, 'Cluster', { clusterName: 'cluster' }),
          kubernetesNamespace: 'cdk-test-namespace',
          terminateOnUpdate: true,
          updateTimeout: Duration.minutes(30),
          updateToLatestImageVersion: true,
        } as any);

        Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
          ReplaceComputeEnvironment: false,
          UpdatePolicy: { TerminateJobsOnUpdate: true, JobExecutionTimeoutMinutes: 30 },
          ComputeResources: { UpdateToLatestImageVersion: true },
        });
        Annotations.fromStack(stack).hasNoWarning('/Default/MyCE', anyIgnoredPropertiesWarning);
      });
    });

    describe.each([
      ['disabled', { [FLAG]: false }],
      ['not set', undefined],
    ])('%s', (_, context) => {
      beforeEach(() => newStack(context));

      test('sets only replaceComputeEnvironment to false by default', () => {
        new FargateComputeEnvironment(stack, 'MyCE', { vpc });

        Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
          ReplaceComputeEnvironment: false,
          UpdatePolicy: Match.objectEquals({}),
          ComputeResources: { UpdateToLatestImageVersion: Match.absent() },
        });
      });

      test.each([
        ["set 'replaceComputeEnvironment' to true", {}],
        ["set 'replaceComputeEnvironment' to true", { replaceComputeEnvironment: false }],
        ["set 'replaceComputeEnvironment' to true and remove 'terminateOnUpdate'", { terminateOnUpdate: false }],
        ["set 'replaceComputeEnvironment' to true and remove 'terminateOnUpdate' and 'updateTimeout'", {
          terminateOnUpdate: true,
          updateTimeout: Duration.minutes(30),
        }],
        ["remove 'updateTimeout'", { replaceComputeEnvironment: true, updateTimeout: Duration.minutes(30) }],
      ])('warns about failing updates and suggests to %s', (alternative, props) => {
        new FargateComputeEnvironment(stack, 'MyCE', { vpc, ...props });

        Annotations.fromStack(stack).hasWarning('/Default/MyCE',
          'Updates of this Fargate compute environment will fail, because its template contains properties that AWS Batch does not accept for Fargate. ' +
          `To make updates work, enable the '${FLAG}' feature flag, or ${alternative}. ` +
          'In an existing stack, deploy this change on its own: if another resource fails in the same deployment, the rollback fails as well. ' +
          '[ack: @aws-cdk/aws-batch:fargateComputeEnvironmentUpdatesFail]',
        );
      });

      test('does not warn if Batch accepts updates', () => {
        new FargateComputeEnvironment(stack, 'MyCE', { vpc, replaceComputeEnvironment: true });

        Annotations.fromStack(stack).hasNoWarning('/Default/MyCE', failingUpdatesWarning);
      });

      test('does not warn about EC2 compute environments', () => {
        new ManagedEc2EcsComputeEnvironment(stack, 'MyCE', { vpc, terminateOnUpdate: true });

        Annotations.fromStack(stack).hasNoWarning('/Default/MyCE', failingUpdatesWarning);
      });

      test('renders the update properties as configured', () => {
        new FargateComputeEnvironment(stack, 'MyCE', {
          vpc,
          replaceComputeEnvironment: true,
          terminateOnUpdate: true,
          updateTimeout: Duration.minutes(30),
          updateToLatestImageVersion: true,
        });

        Template.fromStack(stack).hasResourceProperties('AWS::Batch::ComputeEnvironment', {
          ReplaceComputeEnvironment: true,
          UpdatePolicy: { TerminateJobsOnUpdate: true, JobExecutionTimeoutMinutes: 30 },
          ComputeResources: { UpdateToLatestImageVersion: true },
        });
        Annotations.fromStack(stack).hasNoWarning('/Default/MyCE', anyIgnoredPropertiesWarning);
      });
    });
  });

  test('can be imported from arn', () => {
    // WHEN
    const ce = FargateComputeEnvironment.fromFargateComputeEnvironmentArn(stack, 'import', 'arn:aws:batch:us-east-1:123456789012:compute-environment/ce-name');

    // THEN
    expect(ce.computeEnvironmentArn).toEqual('arn:aws:batch:us-east-1:123456789012:compute-environment/ce-name');
  });
});
