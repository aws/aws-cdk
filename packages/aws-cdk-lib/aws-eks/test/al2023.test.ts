import { KubectlV31Layer } from '@aws-cdk/lambda-layer-kubectl-v31';
import { Annotations, Match, Template } from '../../assertions';
import * as autoscaling from '../../aws-autoscaling';
import * as ec2 from '../../aws-ec2';
import { App, Fn, Stack, Token } from '../../core';
import * as eks from '../lib';
import { renderAmazonLinux2023UserData } from '../lib/user-data';

const SERVICE_CIDR = '172.20.0.0/16';

describe('Amazon Linux 2023 capacity', () => {
  describe('AMI selection', () => {
    test.each([
      ['m5.large', 'x86_64/standard'],
      ['m6g.large', 'arm64/standard'],
      ['g4dn.xlarge', 'x86_64/nvidia'],
      ['g5.xlarge', 'x86_64/nvidia'],
      ['g6e.xlarge', 'x86_64/nvidia'],
      ['p5.48xlarge', 'x86_64/nvidia'],
      ['g5g.xlarge', 'arm64/nvidia'],
      ['g4ad.xlarge', 'x86_64/standard'],
      ['trn2.48xlarge', 'x86_64/neuron'],
      ['inf1.xlarge', 'x86_64/neuron'],
      ['trn1.2xlarge', 'x86_64/neuron'],
    ])('%s uses the amazon-linux-2023/%s image', (instanceType, amiPath) => {
      // GIVEN
      const { stack, cluster } = newCluster({ serviceIpv4Cidr: SERVICE_CIDR });

      // WHEN
      cluster.addAutoScalingGroupCapacity('Nodes', {
        instanceType: new ec2.InstanceType(instanceType),
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
      });

      // THEN
      expect(ssmParameterDefaults(stack)).toContain(
        `/aws/service/eks/optimized-ami/1.30/amazon-linux-2023/${amiPath}/recommended/image_id`);
    });

    test('an unresolved instance type falls back to the x86_64 standard image', () => {
      // GIVEN
      const { stack, cluster } = newCluster({ serviceIpv4Cidr: SERVICE_CIDR });

      // WHEN
      cluster.addAutoScalingGroupCapacity('Nodes', {
        instanceType: new ec2.InstanceType(Token.asString({ Ref: 'InstanceTypeParam' })),
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
      });

      // THEN
      expect(ssmParameterDefaults(stack)).toContain(
        '/aws/service/eks/optimized-ami/1.30/amazon-linux-2023/x86_64/standard/recommended/image_id');
    });

    // trn2large passes the node type check (trn prefix), so it reaches the architecture check
    test.each(['m7glarge', 'trn2large'])('fails at synth for malformed instance type %s instead of defaulting to x86_64', (instanceType) => {
      // GIVEN
      const { cluster } = newCluster({ serviceIpv4Cidr: SERVICE_CIDR });

      // THEN
      expect(() => cluster.addAutoScalingGroupCapacity('Nodes', {
        instanceType: new ec2.InstanceType(instanceType),
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
      })).toThrow(/Malformed instance type identifier/);
    });

    test('Amazon Linux 2 remains the default', () => {
      // GIVEN
      const { stack, cluster } = newCluster();

      // WHEN
      cluster.addAutoScalingGroupCapacity('Nodes', { instanceType: new ec2.InstanceType('m5.large') });

      // THEN
      expect(ssmParameterDefaults(stack)).toContain('/aws/service/eks/optimized-ami/1.30/amazon-linux-2/recommended/image_id');
    });

    test('Amazon Linux 2 capacity keeps its existing AMI for newer GPU families', () => {
      // GIVEN
      const { stack, cluster } = newCluster();

      // WHEN
      cluster.addAutoScalingGroupCapacity('Nodes', { instanceType: new ec2.InstanceType('g5.xlarge') });

      // THEN
      expect(ssmParameterDefaults(stack)).toContain('/aws/service/eks/optimized-ami/1.30/amazon-linux-2/recommended/image_id');
    });

    test('Amazon Linux 2023 trn2 capacity installs the Neuron device plugin', () => {
      // GIVEN
      const { stack, cluster } = newCluster({ serviceIpv4Cidr: SERVICE_CIDR });

      // WHEN
      cluster.addAutoScalingGroupCapacity('Nodes', {
        instanceType: new ec2.InstanceType('trn2.48xlarge'),
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
      });

      // THEN
      expect(JSON.stringify(Template.fromStack(stack).toJSON())).toContain('neuron-device-plugin');
    });

    test('EksOptimizedImage resolves the arm64 NVIDIA image', () => {
      // GIVEN
      const { stack } = newCluster();

      // WHEN
      new eks.EksOptimizedImage({
        kubernetesVersion: '1.30',
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
        nodeType: eks.NodeType.GPU,
        cpuArch: eks.CpuArch.ARM_64,
      }).getImage(stack);

      // THEN
      expect(ssmParameterDefaults(stack)).toContain('/aws/service/eks/optimized-ami/1.30/amazon-linux-2023/arm64/nvidia/recommended/image_id');
    });

    test('fails when EksOptimizedImage is given Bottlerocket', () => {
      expect(() => new eks.EksOptimizedImage({ machineImageType: eks.MachineImageType.BOTTLEROCKET }))
        .toThrow(/does not support MachineImageType.BOTTLEROCKET/);
    });

    test('fails for an arm64 Neuron EksOptimizedImage', () => {
      expect(() => new eks.EksOptimizedImage({
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
        nodeType: eks.NodeType.INFERENTIA,
        cpuArch: eks.CpuArch.ARM_64,
      })).toThrow(/only published for x86_64/);
    });
  });

  describe('nodeadm user data', () => {
    test('renders a NodeConfig with the cluster coordinates and on-demand label', () => {
      // GIVEN
      const { stack, cluster, asg } = newClusterAndAsg();

      // WHEN
      const nodeConfig = stack.resolve(renderAmazonLinux2023UserData(cluster, asg, SERVICE_CIDR));

      // THEN
      expect(nodeConfig).toEqual({
        'Fn::Join': ['', [
          '---\napiVersion: node.eks.aws/v1alpha1\nkind: NodeConfig\nspec:\n  cluster:\n    name: ',
          { Ref: 'Cluster9EE0221C' },
          '\n    apiServerEndpoint: ',
          { 'Fn::GetAtt': ['Cluster9EE0221C', 'Endpoint'] },
          '\n    certificateAuthority: ',
          { 'Fn::GetAtt': ['Cluster9EE0221C', 'CertificateAuthorityData'] },
          '\n    cidr: 172.20.0.0/16\n  kubelet:\n    flags:\n    - "--node-labels=lifecycle=OnDemand"\n',
        ]],
      });
    });

    test('labels and taints spot instances like Amazon Linux 2', () => {
      // GIVEN
      const { stack, cluster, asg } = newClusterAndAsg(true);

      // WHEN
      const nodeConfig = JSON.stringify(stack.resolve(renderAmazonLinux2023UserData(cluster, asg, SERVICE_CIDR)));

      // THEN
      expect(nodeConfig).toContain('- \\"--node-labels=lifecycle=Ec2Spot\\"');
      expect(nodeConfig).toContain('- \\"--register-with-taints=spotInstance=true:PreferNoSchedule\\"');
    });

    test('passes kubeletExtraArgs as kubelet flags and dnsClusterIp as clusterDNS', () => {
      // GIVEN
      const { stack, cluster, asg } = newClusterAndAsg();

      // WHEN
      const nodeConfig = JSON.stringify(stack.resolve(renderAmazonLinux2023UserData(cluster, asg, SERVICE_CIDR, {
        kubeletExtraArgs: '--node-labels=team=platform  --max-pods=50',
        dnsClusterIp: '172.20.0.10',
      })));

      // THEN
      expect(nodeConfig).toContain('    config:\\n      clusterDNS:\\n      - 172.20.0.10\\n');
      expect(nodeConfig).toContain('    - \\"--node-labels=team=platform\\"\\n    - \\"--max-pods=50\\"\\n');
    });

    test('keeps tokens in kubeletExtraArgs intact when splitting into flags', () => {
      // GIVEN
      const { stack, cluster, asg } = newClusterAndAsg();

      // WHEN
      const nodeConfig = JSON.stringify(stack.resolve(renderAmazonLinux2023UserData(cluster, asg, SERVICE_CIDR, {
        kubeletExtraArgs: `--max-pods=50 ${Fn.importValue('KubeletArgs')}`,
      })));

      // THEN
      expect(nodeConfig).toContain('    - \\"--max-pods=50\\"\\n    - \\"",{"Fn::ImportValue":"KubeletArgs"},"\\"\\n');
    });

    test.each([
      [{ enableDockerBridge: true }, 'enableDockerBridge'],
      [{ awsApiRetryAttempts: 5 }, 'awsApiRetryAttempts'],
      [{ dockerConfigJson: '{}' }, 'dockerConfigJson'],
      [{ additionalArgs: '--foo' }, 'additionalArgs'],
      [{ useMaxPods: false }, 'useMaxPods'],
    ])('fails for the Amazon Linux 2-only bootstrap option %j', (options: eks.BootstrapOptions, name: string) => {
      // GIVEN
      const { cluster, asg } = newClusterAndAsg();

      // THEN
      expect(() => renderAmazonLinux2023UserData(cluster, asg, SERVICE_CIDR, options))
        .toThrow(new RegExp(`bootstrapOptions ${name} are not supported for Amazon Linux 2023`));
    });

    test('fails for kubeletExtraArgs values that are not attached to a flag', () => {
      // GIVEN
      const { cluster, asg } = newClusterAndAsg();

      // THEN
      expect(() => renderAmazonLinux2023UserData(cluster, asg, SERVICE_CIDR, {
        kubeletExtraArgs: '--node-labels foo=bar,goo=far',
      })).toThrow(/must be written as --flag=value. Not attached to a flag: foo=bar,goo=far/);
    });

    test.each([
      [{ useMaxPods: true }],
      [{ enableDockerBridge: false }],
    ])('accepts %j, which matches Amazon Linux 2023 behavior, and renders the same NodeConfig', (options: eks.BootstrapOptions) => {
      // GIVEN
      const { stack, cluster, asg } = newClusterAndAsg();

      // WHEN
      const withOption = stack.resolve(renderAmazonLinux2023UserData(cluster, asg, SERVICE_CIDR, options));
      const without = stack.resolve(renderAmazonLinux2023UserData(cluster, asg, SERVICE_CIDR));

      // THEN
      expect(withOption).toEqual(without);
    });

    test('fails when an imported cluster has no endpoint', () => {
      // GIVEN
      const { stack, asg } = newClusterAndAsg();
      const imported = eks.Cluster.fromClusterAttributes(stack, 'Imported', { clusterName: 'imported' });

      // THEN
      expect(() => renderAmazonLinux2023UserData(imported, asg, SERVICE_CIDR))
        .toThrow(/"clusterEndpoint" is not defined for this imported cluster/);
    });

    test('fails when an imported cluster has no certificate authority data', () => {
      // GIVEN
      const { stack, asg } = newClusterAndAsg();
      const imported = eks.Cluster.fromClusterAttributes(stack, 'Imported', {
        clusterName: 'imported',
        clusterEndpoint: 'https://imported.eks.example.com',
      });

      // THEN
      expect(() => renderAmazonLinux2023UserData(imported, asg, SERVICE_CIDR))
        .toThrow(/"clusterCertificateAuthorityData" is not defined for this imported cluster/);
    });
  });

  describe('addAutoScalingGroupCapacity', () => {
    test('adds the NodeConfig as an application/node.eks.aws part next to a shell script part', () => {
      // GIVEN
      const { stack, cluster } = newCluster({ serviceIpv4Cidr: SERVICE_CIDR });

      // WHEN
      const asg = cluster.addAutoScalingGroupCapacity('Nodes', {
        instanceType: new ec2.InstanceType('m5.large'),
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
      });
      asg.addUserData('echo custom-step');

      // THEN
      const userData = JSON.stringify(stack.resolve(asg.userData.render()));
      expect(userData).toContain('Content-Type: multipart/mixed');
      expect(userData).toContain('Content-Type: text/x-shellscript');
      expect(userData).toContain('echo custom-step');
      expect(userData).toContain('Content-Type: application/node.eks.aws');
      expect(userData).toContain('cidr: 172.20.0.0/16');
      expect(userData).not.toContain('/etc/eks/bootstrap.sh');
      expect(userData).not.toContain('cfn-signal');
    });

    test('bootstrapOptions.serviceCidr takes precedence over the cluster serviceIpv4Cidr', () => {
      // GIVEN
      const { stack, cluster } = newCluster({ serviceIpv4Cidr: SERVICE_CIDR });

      // WHEN
      const asg = cluster.addAutoScalingGroupCapacity('Nodes', {
        instanceType: new ec2.InstanceType('m5.large'),
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
        bootstrapOptions: { serviceCidr: '10.100.0.0/16' },
      });

      // THEN
      const userData = JSON.stringify(stack.resolve(asg.userData.render()));
      expect(userData).toContain('cidr: 10.100.0.0/16');
      expect(userData).not.toContain(SERVICE_CIDR);
    });

    test('fails with guidance when the service CIDR is unknown', () => {
      // GIVEN
      const { cluster } = newCluster();

      // THEN
      expect(() => cluster.addAutoScalingGroupCapacity('Nodes', {
        instanceType: new ec2.InstanceType('m5.large'),
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
      })).toThrow(/Set bootstrapOptions.serviceCidr.*Do not add serviceIpv4Cidr to an existing cluster/);
    });

    test('fails with IPv6 guidance, not serviceIpv4Cidr advice, when the service CIDR of an IPv6 cluster is unknown', () => {
      // GIVEN
      const { cluster } = newCluster({ ipFamily: eks.IpFamily.IP_V6 });

      // WHEN
      let message = '';
      try {
        cluster.addAutoScalingGroupCapacity('Nodes', {
          instanceType: new ec2.InstanceType('m5.large'),
          machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
        });
      } catch (e: any) {
        message = e.message;
      }

      // THEN
      // serviceIpv4Cidr is rejected on IPv6 clusters (CannotSpecifyServiceIpvCidr), so the error must not suggest it.
      expect(message).toMatch(/IPv6 cluster.*serviceIpv6Cidr.*bootstrapOptions\.serviceCidr/);
      expect(message).not.toMatch(/serviceIpv4Cidr/);
    });

    test('uses bootstrapOptions.serviceCidr on an IPv6 cluster', () => {
      // GIVEN
      const { stack, cluster } = newCluster({ ipFamily: eks.IpFamily.IP_V6 });

      // WHEN
      cluster.addAutoScalingGroupCapacity('Nodes', {
        instanceType: new ec2.InstanceType('m5.large'),
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
        bootstrapOptions: { serviceCidr: 'fd8e:2b3c:9a1f::/108' },
      });

      // THEN
      expect(JSON.stringify(Template.fromStack(stack).toJSON())).toContain('cidr: fd8e:2b3c:9a1f::/108');
    });

    test('does not add bootstrap user data when bootstrapEnabled is false', () => {
      // GIVEN
      const { stack, cluster } = newCluster();

      // WHEN
      const asg = cluster.addAutoScalingGroupCapacity('Nodes', {
        instanceType: new ec2.InstanceType('m5.large'),
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
        bootstrapEnabled: false,
      });

      // THEN
      expect(JSON.stringify(stack.resolve(asg.userData.render()))).not.toContain('application/node.eks.aws');
    });
  });

  describe('connectAutoScalingGroupCapacity', () => {
    test('fails without multipart user data on the auto scaling group', () => {
      // GIVEN
      const { cluster, asg } = newClusterAndAsg();

      // THEN
      expect(() => cluster.connectAutoScalingGroupCapacity(asg, {
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
        bootstrapOptions: { serviceCidr: SERVICE_CIDR },
      })).toThrow(/reads its configuration from MIME multipart user data/);
    });

    test('adds the NodeConfig to a group created with an AL2023 image', () => {
      // GIVEN
      const { stack, cluster } = newCluster();
      const asg = new autoscaling.AutoScalingGroup(stack, 'Self', {
        vpc: cluster.vpc,
        instanceType: new ec2.InstanceType('m5.large'),
        machineImage: new eks.EksOptimizedImage({
          kubernetesVersion: '1.30',
          machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
        }),
      });

      // WHEN
      cluster.connectAutoScalingGroupCapacity(asg, {
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
        bootstrapOptions: { serviceCidr: SERVICE_CIDR },
      });

      // THEN
      expect(JSON.stringify(stack.resolve(asg.userData.render()))).toContain('Content-Type: application/node.eks.aws');
      Template.fromStack(stack).resourceCountIs('AWS::AutoScaling::AutoScalingGroup', 1);
      Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('do not send a CloudFormation signal'));
    });

    test('adds the NodeConfig for an imported cluster when serviceCidr is given', () => {
      // GIVEN
      const { stack, asg } = importedClusterAndAl2023Asg();
      const imported = eks.Cluster.fromClusterAttributes(stack, 'Imported', {
        clusterName: 'imported',
        clusterEndpoint: 'https://imported.eks.example.com',
        clusterCertificateAuthorityData: 'Y2VydA==',
        clusterSecurityGroupId: 'sg-12345678',
      });

      // WHEN
      imported.connectAutoScalingGroupCapacity(asg, {
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
        bootstrapOptions: { serviceCidr: SERVICE_CIDR },
      });

      // THEN
      const userData = JSON.stringify(stack.resolve(asg.userData.render()));
      expect(userData).toContain('Content-Type: application/node.eks.aws');
      expect(userData).toContain('apiServerEndpoint: https://imported.eks.example.com');
      expect(userData).toContain('cidr: 172.20.0.0/16');
    });

    test('fails without serviceCidr for an imported cluster even if the backing cluster sets serviceIpv4Cidr', () => {
      // GIVEN
      const { stack, cluster } = newCluster({ serviceIpv4Cidr: SERVICE_CIDR });
      const { asg } = importedClusterAndAl2023Asg(stack);
      const imported = eks.Cluster.fromClusterAttributes(stack, 'Imported', {
        clusterName: cluster.clusterName,
        clusterEndpoint: cluster.clusterEndpoint,
        clusterCertificateAuthorityData: cluster.clusterCertificateAuthorityData,
        clusterSecurityGroupId: cluster.clusterSecurityGroupId,
      });

      // THEN
      expect(() => imported.connectAutoScalingGroupCapacity(asg, {
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
      })).toThrow(/Set bootstrapOptions.serviceCidr/);
    });

    test.each([
      ['signals', { signals: autoscaling.Signals.waitForAll() }],
      ['a rolling update that waits on signals', { updatePolicy: autoscaling.UpdatePolicy.rollingUpdate({ waitOnResourceSignals: true }) }],
    ])('warns when the group waits for signals (%s), which nodeadm does not send', (_name: string, signalProps: Partial<autoscaling.AutoScalingGroupProps>) => {
      // GIVEN
      const { stack, cluster } = newCluster();
      const asg = new autoscaling.AutoScalingGroup(stack, 'Self', {
        vpc: cluster.vpc,
        instanceType: new ec2.InstanceType('m5.large'),
        machineImage: new eks.EksOptimizedImage({
          kubernetesVersion: '1.30',
          machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
        }),
        ...signalProps,
      });

      // WHEN
      cluster.connectAutoScalingGroupCapacity(asg, {
        machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
        bootstrapOptions: { serviceCidr: SERVICE_CIDR },
      });

      // THEN
      Annotations.fromStack(stack).hasWarning('/Stack/Self',
        Match.stringLikeRegexp('Amazon Linux 2023 nodes do not send a CloudFormation signal'));
    });
  });
});

function newCluster(props: Partial<eks.ClusterProps> = {}) {
  const app = new App();
  const stack = new Stack(app, 'Stack');
  const cluster = new eks.Cluster(stack, 'Cluster', {
    version: eks.KubernetesVersion.V1_30,
    defaultCapacity: 0,
    kubectlLayer: new KubectlV31Layer(stack, 'KubectlLayer'),
    ...props,
  });
  return { stack, cluster };
}

function newClusterAndAsg(spot = false) {
  const { stack, cluster } = newCluster();
  const asg = new autoscaling.AutoScalingGroup(stack, 'ASG', {
    instanceType: new ec2.InstanceType('m5.large'),
    machineImage: new ec2.AmazonLinuxImage(),
    spotPrice: spot ? '0.01' : undefined,
    vpc: cluster.vpc,
  });
  return { stack, cluster, asg };
}

function importedClusterAndAl2023Asg(existing?: Stack) {
  const stack = existing ?? new Stack(new App(), 'Stack');
  const vpc = new ec2.Vpc(stack, 'NodeVpc');
  const asg = new autoscaling.AutoScalingGroup(stack, 'Al2023Asg', {
    vpc,
    instanceType: new ec2.InstanceType('m5.large'),
    machineImage: new eks.EksOptimizedImage({
      kubernetesVersion: '1.33',
      machineImageType: eks.MachineImageType.AMAZON_LINUX_2023,
    }),
  });
  return { stack, asg };
}

function ssmParameterDefaults(stack: Stack): string[] {
  return Object.values(Template.fromStack(stack).toJSON().Parameters ?? {}).map((p: any) => p.Default);
}
