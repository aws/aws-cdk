import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as cdk from 'aws-cdk-lib';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as integ from '@aws-cdk/integ-tests-alpha';

const app = new cdk.App({
  postCliContext: {
    '@aws-cdk/aws-ecs:removeDefaultDeploymentAlarm': true,
  },
});
const stack = new cdk.Stack(app, 'integ-managedinstances-capacity-provider-default-sg');

const vpc = new ec2.Vpc(stack, 'Vpc', { maxAzs: 2, restrictDefaultSecurityGroup: false });
const cluster = new ecs.Cluster(stack, 'ManagedInstancesCluster', {
  vpc,
  enableFargateCapacityProviders: true,
});

// Create MI Capacity Provider with only vpc: subnets are selected from vpc and a default SG is auto-created
const miCapacityProvider = new ecs.ManagedInstancesCapacityProvider(stack, 'ManagedInstancesCapacityProvider', {
  vpc,
  propagateTags: ecs.PropagateManagedInstancesTags.CAPACITY_PROVIDER,
  instanceRequirements: {
    vCpuCountMin: 1,
    memoryMin: cdk.Size.gibibytes(2),
  },
});

// Configure rules via IConnectable using the auto-created SG
miCapacityProvider.connections.allowFrom(ec2.Peer.ipv4(vpc.vpcCidrBlock), ec2.Port.tcp(80));
// Suppress Security Guardian: the ingress is scoped to the VPC CIDR, but the unresolved
// template check cannot compare the Fn::GetAtt CidrIp with a string and reports it as open
miCapacityProvider.connections.securityGroups.forEach(sg => {
  (sg.node.defaultChild as cdk.CfnResource).addMetadata('guard', {
    SuppressedRules: ['EC2_NO_OPEN_SECURITY_GROUPS'],
  });
});

// Create MI Capacity Provider with explicit subnets and vpc: subnets are used for placement
// and vpc only hosts the auto-created default SG
const miCapacityProviderWithSubnets = new ecs.ManagedInstancesCapacityProvider(stack, 'ManagedInstancesCapacityProviderWithSubnets', {
  vpc,
  subnets: vpc.privateSubnets,
  instanceRequirements: {
    vCpuCountMin: 1,
    memoryMin: cdk.Size.gibibytes(2),
  },
});

// Add capacity providers to cluster
cluster.addManagedInstancesCapacityProvider(miCapacityProvider);
cluster.addManagedInstancesCapacityProvider(miCapacityProviderWithSubnets);
cluster.addDefaultCapacityProviderStrategy([
  {
    capacityProvider: miCapacityProvider.capacityProviderName,
    weight: 1,
  },
]);

// Task definition compatible with Managed Instances
const taskDefinition = new ecs.TaskDefinition(stack, 'TaskDef', {
  compatibility: ecs.Compatibility.FARGATE_AND_MANAGED_INSTANCES,
  cpu: '256',
  memoryMiB: '512',
  networkMode: ecs.NetworkMode.AWS_VPC,
});

taskDefinition.addContainer('web', {
  image: ecs.ContainerImage.fromRegistry('public.ecr.aws/docker/library/httpd:2.4'),
  memoryLimitMiB: 512,
  portMappings: [
    {
      containerPort: 80,
      protocol: ecs.Protocol.TCP,
    },
  ],
});

new ecs.FargateService(stack, 'ManagedInstancesService', {
  cluster,
  taskDefinition,
  capacityProviderStrategies: [
    {
      capacityProvider: miCapacityProvider.capacityProviderName,
      weight: 1,
    },
  ],
  desiredCount: 1,
  circuitBreaker: { rollback: true },
});

const integTest = new integ.IntegTest(app, 'ManagedInstancesCapacityProviderDefaultSg', {
  testCases: [stack],
  cdkCommandOptions: {
    destroy: {
      // https://github.com/aws/aws-cdk/issues/36071
      expectError: true,
    },
  },
});

const [defaultSg] = miCapacityProvider.connections.securityGroups;

const describeSg = integTest.assertions.awsApiCall('EC2', 'describeSecurityGroups', {
  GroupIds: [defaultSg.securityGroupId],
});

describeSg.expect(integ.ExpectedResult.objectLike({
  SecurityGroups: [
    {
      GroupId: defaultSg.securityGroupId,
      IpPermissions: [
        {
          IpProtocol: 'tcp',
          FromPort: 80,
          ToPort: 80,
          IpRanges: [{ CidrIp: vpc.vpcCidrBlock }],
        },
      ],
    },
  ],
}));

const [subnetsProviderSg] = miCapacityProviderWithSubnets.connections.securityGroups;

integTest.assertions.awsApiCall('EC2', 'describeSecurityGroups', {
  GroupIds: [subnetsProviderSg.securityGroupId],
}).expect(integ.ExpectedResult.objectLike({
  SecurityGroups: [
    {
      GroupId: subnetsProviderSg.securityGroupId,
      VpcId: vpc.vpcId,
    },
  ],
}));

app.synth();
