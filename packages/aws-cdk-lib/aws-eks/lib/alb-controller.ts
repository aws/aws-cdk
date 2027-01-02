import * as fs from 'fs';
import * as path from 'path';
import { Construct } from 'constructs';
import type { Cluster } from './cluster';
import { AuthenticationMode } from './cluster';
import { HelmChart } from './helm-chart';
import { ServiceAccount } from './service-account';
import * as iam from '../../aws-iam';

// v2 - keep this import as a separate section to reduce merge conflict when forward merging with the v2 branch.

import type { RemovalPolicy } from '../../core';
import { Annotations, Aws, Duration, FeatureFlags, Names, Stack, Token, ValidationError } from '../../core';
import { lit } from '../../core/lib/private/literal-string';
import { deployTimeLookup } from '../../core/lib/private/region-lookup';
import * as cxapi from '../../cx-api';
import { Fact, FactName, RegionInfo } from '../../region-info';
import { partitionInformation } from '../../region-info/lib/aws-entities';

/**
 * The name of the controller image in the Amazon EKS add-on image registries.
 */
const IMAGE_NAME = 'amazon/aws-load-balancer-controller';

/**
 * The repository the controller image is pulled from when the
 * `@aws-cdk/aws-eks:albControllerRegionalImageRepository` feature flag is disabled.
 */
const LEGACY_REPOSITORY = `602401143452.dkr.ecr.us-west-2.amazonaws.com/${IMAGE_NAME}`;

/**
 * Returned by the region lookup when no Amazon EKS add-on image registry is known for the region.
 */
const NO_REGISTRY = '';

/**
 * Controller version.
 *
 * Corresponds to the image tag of 'amazon/aws-load-balancer-controller' image.
 */
export class AlbControllerVersion {
  /**
   * v2.0.0
   */
  public static readonly V2_0_0 = new AlbControllerVersion('v2.0.0', '1.4.1', false);

  /**
   * v2.0.1
   */
  public static readonly V2_0_1 = new AlbControllerVersion('v2.0.1', '1.4.1', false);

  /**
   * v2.1.0
   */
  public static readonly V2_1_0 = new AlbControllerVersion('v2.1.0', '1.4.1', false);

  /**
   * v2.1.1
   */
  public static readonly V2_1_1 = new AlbControllerVersion('v2.1.1', '1.4.1', false);

  /**
   * v2.1.2
   */
  public static readonly V2_1_2 = new AlbControllerVersion('v2.1.2', '1.4.1', false);

  /**
   * v2.1.3
   */
  public static readonly V2_1_3 = new AlbControllerVersion('v2.1.3', '1.4.1', false);

  /**
   * v2.0.0
   */
  public static readonly V2_2_0 = new AlbControllerVersion('v2.2.0', '1.4.1', false);

  /**
   * v2.2.1
   */
  public static readonly V2_2_1 = new AlbControllerVersion('v2.2.1', '1.4.1', false);

  /**
   * v2.2.2
   */
  public static readonly V2_2_2 = new AlbControllerVersion('v2.2.2', '1.4.1', false);

  /**
   * v2.2.3
   */
  public static readonly V2_2_3 = new AlbControllerVersion('v2.2.3', '1.4.1', false);

  /**
   * v2.2.4
   */
  public static readonly V2_2_4 = new AlbControllerVersion('v2.2.4', '1.4.1', false);

  /**
   * v2.3.0
   */
  public static readonly V2_3_0 = new AlbControllerVersion('v2.3.0', '1.4.1', false);

  /**
   * v2.3.1
   */
  public static readonly V2_3_1 = new AlbControllerVersion('v2.3.1', '1.4.1', false);

  /**
   * v2.4.1
   */
  public static readonly V2_4_1 = new AlbControllerVersion('v2.4.1', '1.4.1', false);

  /**
   * v2.4.2
   */
  public static readonly V2_4_2 = new AlbControllerVersion('v2.4.2', '1.4.3', false);

  /**
   * v2.4.3
   */
  public static readonly V2_4_3 = new AlbControllerVersion('v2.4.3', '1.4.4', false);

  /**
   * v2.4.4
   */
  public static readonly V2_4_4 = new AlbControllerVersion('v2.4.4', '1.4.5', false);

  /**
   * v2.4.5
   */
  public static readonly V2_4_5 = new AlbControllerVersion('v2.4.5', '1.4.6', false);

  /**
   * v2.4.6
   */
  public static readonly V2_4_6 = new AlbControllerVersion('v2.4.6', '1.4.7', false);

  /**
   * v2.4.7
   */
  public static readonly V2_4_7 = new AlbControllerVersion('v2.4.7', '1.4.8', false);

  /**
   * v2.5.0
   */
  public static readonly V2_5_0 = new AlbControllerVersion('v2.5.0', '1.5.0', false);

  /**
   * v2.5.1
   */
  public static readonly V2_5_1 = new AlbControllerVersion('v2.5.1', '1.5.2', false);

  /**
   * v2.5.2
   */
  public static readonly V2_5_2 = new AlbControllerVersion('v2.5.2', '1.5.3', false);

  /**
   * v2.5.3
   */
  public static readonly V2_5_3 = new AlbControllerVersion('v2.5.3', '1.5.4', false);

  /**
   * v2.5.4
   */
  public static readonly V2_5_4 = new AlbControllerVersion('v2.5.4', '1.5.5', false);

  /**
   * v2.6.0
   */
  public static readonly V2_6_0 = new AlbControllerVersion('v2.6.0', '1.6.0', false);

  /**
   * v2.6.1
   */
  public static readonly V2_6_1 = new AlbControllerVersion('v2.6.1', '1.6.1', false);

  /**
   * v2.6.2
   */
  public static readonly V2_6_2 = new AlbControllerVersion('v2.6.2', '1.6.2', false);

  /**
   * v2.7.0
   */
  public static readonly V2_7_0 = new AlbControllerVersion('v2.7.0', '1.7.0', false);

  /**
   * v2.7.1
   */
  public static readonly V2_7_1 = new AlbControllerVersion('v2.7.1', '1.7.1', false);

  /**
   * v2.7.2
   */
  public static readonly V2_7_2 = new AlbControllerVersion('v2.7.2', '1.7.2', false);

  /**
   * v2.8.0
   */
  public static readonly V2_8_0 = new AlbControllerVersion('v2.8.0', '1.8.0', false);

  /**
   * v2.8.1
   */
  public static readonly V2_8_1 = new AlbControllerVersion('v2.8.1', '1.8.1', false);

  /**
   * v2.8.2
   */
  public static readonly V2_8_2 = new AlbControllerVersion('v2.8.2', '1.8.2', false);

  /**
   * v2.8.3
   */
  public static readonly V2_8_3 = new AlbControllerVersion('v2.8.3', '1.8.4', false);

  /**
   * v2.9.0
   */
  public static readonly V2_9_0 = new AlbControllerVersion('v2.9.0', '1.9.0', false);

  /**
   * v2.9.1
   */
  public static readonly V2_9_1 = new AlbControllerVersion('v2.9.1', '1.9.1', false);

  /**
   * v2.9.2
   */
  public static readonly V2_9_2 = new AlbControllerVersion('v2.9.2', '1.9.2', false);

  /**
   * v2.10.0
   */
  public static readonly V2_10_0 = new AlbControllerVersion('v2.10.0', '1.10.0', false);

  /**
   * v2.10.1
   */
  public static readonly V2_10_1 = new AlbControllerVersion('v2.10.1', '1.10.1', false);

  /**
   * v2.11.0
   */
  public static readonly V2_11_0 = new AlbControllerVersion('v2.11.0', '1.11.0', false);

  /**
   * v2.12.0
   */
  public static readonly V2_12_0 = new AlbControllerVersion('v2.12.0', '1.12.0', false);

  /**
   * v2.13.0
   */
  public static readonly V2_13_0 = new AlbControllerVersion('v2.13.0', '1.13.0', false);

  /**
   * v2.13.1
   */
  public static readonly V2_13_1 = new AlbControllerVersion('v2.13.1', '1.13.1', false);

  /**
   * v2.13.2
   */
  public static readonly V2_13_2 = new AlbControllerVersion('v2.13.2', '1.13.2', false);

  /**
   * v2.13.3
   */
  public static readonly V2_13_3 = new AlbControllerVersion('v2.13.3', '1.13.3', false);

  /**
   * v2.13.4
   */
  public static readonly V2_13_4 = new AlbControllerVersion('v2.13.4', '1.13.4', false);

  /**
   * v2.14.0
   */
  public static readonly V2_14_0 = new AlbControllerVersion('v2.14.0', '1.14.0', false);

  /**
   * v2.14.1
   */
  public static readonly V2_14_1 = new AlbControllerVersion('v2.14.1', '1.14.1', false);

  /**
   * v2.15.0
   */
  public static readonly V2_15_0 = new AlbControllerVersion('v2.15.0', '1.15.0', false);

  /**
   * v2.16.0
   */
  public static readonly V2_16_0 = new AlbControllerVersion('v2.16.0', '1.16.0', false);

  /**
   * v2.17.0
   */
  public static readonly V2_17_0 = new AlbControllerVersion('v2.17.0', '1.17.0', false);

  /**
   * v2.17.1
   */
  public static readonly V2_17_1 = new AlbControllerVersion('v2.17.1', '1.17.1', false);

  /**
   * v3.0.0
   */
  public static readonly V3_0_0 = new AlbControllerVersion('v3.0.0', '3.0.0', false);

  /**
   * v3.1.0
   */
  public static readonly V3_1_0 = new AlbControllerVersion('v3.1.0', '3.1.0', false);

  /**
   * v3.2.0
   */
  public static readonly V3_2_0 = new AlbControllerVersion('v3.2.0', '3.2.0', false);

  /**
   * v3.2.1
   */
  public static readonly V3_2_1 = new AlbControllerVersion('v3.2.1', '3.2.1', false);

  /**
   * v3.2.2
   */
  public static readonly V3_2_2 = new AlbControllerVersion('v3.2.2', '3.2.2', false);

  /**
   * Specify a custom version and an associated helm chart version.
   * Use this if the version you need is not available in one of the predefined versions.
   * Note that in this case, you will also need to provide an IAM policy in the controller options.
   *
   * ALB controller version and helm chart version compatibility information can be found
   * here: https://github.com/aws/eks-charts/blob/v0.0.133/stable/aws-load-balancer-controller/Chart.yaml
   *
   * @param version - The version number.
   * @param helmChartVersion - The version of the helm chart. Version 1.4.1 is the default version to support legacy
   * users.
   */
  public static of(version: string, helmChartVersion: string = '1.4.1') {
    return new AlbControllerVersion(version, helmChartVersion, true);
  }

  private constructor(
    /**
     * The version string.
     */
    public readonly version: string,
    /**
     * The version of the helm chart to use.
     */
    public readonly helmChartVersion: string,
    /**
     * Whether or not its a custom version.
     */
    public readonly custom: boolean) { }
}

/**
 * ALB Scheme.
 *
 * @see https://kubernetes-sigs.github.io/aws-load-balancer-controller/v2.3/guide/ingress/annotations/#scheme
 */
export enum AlbScheme {

  /**
   * The nodes of an internal load balancer have only private IP addresses.
   * The DNS name of an internal load balancer is publicly resolvable to the private IP addresses of the nodes.
   * Therefore, internal load balancers can only route requests from clients with access to the VPC for the load balancer.
   */
  INTERNAL = 'internal',

  /**
   * An internet-facing load balancer has a publicly resolvable DNS name, so it can route requests from clients over the internet
   * to the EC2 instances that are registered with the load balancer.
   */
  INTERNET_FACING = 'internet-facing',
}

/**
 * Helm chart options that can be set for AlbControllerChart
 * To add any new supported values refer
 * https://github.com/kubernetes-sigs/aws-load-balancer-controller/blob/main/helm/aws-load-balancer-controller/values.yaml
 */
export interface AlbControllerHelmChartOptions {

  /**
   * Enable or disable AWS WAFv2 on the ALB ingress controller.
   *
   * @default - no value defined for this helm chart option, so it will not be set in the helm chart values
   */
  readonly enableWafv2?: boolean;

  /**
   * Enable or disable AWS WAF on the ALB ingress controller.
   *
   * @default - no value defined for this helm chart option, so it will not be set in the helm chart values
   */
  readonly enableWaf?: boolean;
}

/**
 * Options for `AlbController`.
 */
export interface AlbControllerOptions {

  /**
   * Version of the controller.
   */
  readonly version: AlbControllerVersion;

  /**
   * The repository to pull the controller image from.
   *
   * When the `@aws-cdk/aws-eks:albControllerRegionalImageRepository` feature flag is enabled,
   * the default repository is in the Amazon EKS add-on image registry of the stack's region
   * (see https://docs.aws.amazon.com/eks/latest/userguide/add-ons-images.html). In a region that
   * has no registry known to the CDK, the `us-west-2` repository is used. If the stack's region is
   * not known at synthesis time, the repository is looked up at deployment time in a map of the
   * regions known to the CDK, so the deployment fails in a region that the CDK does not know.
   * When the `@aws-cdk/core:target-partitions` context value is set, the map only includes regions
   * in those partitions; if none of them has a known registry, the `us-west-2` repository is used.
   * If every region in the map has a registry in the same account (for example, when the context
   * value is `['aws-eusc']`), the repository is built from that account and the deployment region
   * without a map, and the deployment does not fail in a region that the CDK does not know.
   *
   * When the feature flag is disabled, the default repository is always in `us-west-2`. It works
   * for most regions, but not all.
   *
   * If the default repository is not applicable to your region, use a custom repository
   * according to the information here: https://github.com/kubernetes-sigs/aws-load-balancer-controller/releases.
   *
   * @default - the Amazon EKS add-on image registry of the stack's region if the
   * `@aws-cdk/aws-eks:albControllerRegionalImageRepository` feature flag is enabled, otherwise
   * '602401143452.dkr.ecr.us-west-2.amazonaws.com/amazon/aws-load-balancer-controller'
   */
  readonly repository?: string;

  /**
   * The IAM policy to apply to the service account.
   *
   * If you're using one of the built-in versions, this is not required since
   * CDK ships with the appropriate policies for those versions.
   *
   * However, if you are using a custom version, this is required (and validated).
   *
   * @default - Corresponds to the predefined version.
   */
  readonly policy?: any;

  /**
   * Additional helm chart values for ALB controller
   *
   * @default - no additional helm chart values
   */
  readonly additionalHelmChartValues?: AlbControllerHelmChartOptions;

  /**
   * Overwrite any existing ALB controller service account.
   *
   * If this is set, we will use `kubectl apply` instead of `kubectl create`
   * when the ALB controller service account is created. Otherwise, if there is already a service account
   * named 'aws-load-balancer-controller' in the kube-system namespace, the operation will fail.
   *
   * @default false
   */
  readonly overwriteServiceAccount?: boolean;

  /**
   * The removal policy applied to the ALB controller resources.
   *
   * The removal policy controls what happens to the resources if they stop being managed by CloudFormation.
   * This can happen in one of three situations:
   *
   * - The resource is removed from the template, so CloudFormation stops managing it
   * - A change to the resource is made that requires it to be replaced, so CloudFormation stops managing it
   * - The stack is deleted, so CloudFormation stops managing all resources in it
   *
   * @default RemovalPolicy.DESTROY
   */
  readonly removalPolicy?: RemovalPolicy;
}

/**
 * Properties for `AlbController`.
 */
export interface AlbControllerProps extends AlbControllerOptions {

  /**
   * [disable-awslint:ref-via-interface]
   * Cluster to install the controller onto.
   */
  readonly cluster: Cluster;
}

/**
 * Construct for installing the AWS ALB Contoller on EKS clusters.
 *
 * Use the factory functions `get` and `getOrCreate` to obtain/create instances of this controller.
 *
 * @see https://kubernetes-sigs.github.io/aws-load-balancer-controller
 *
 */
export class AlbController extends Construct {
  /**
   * Create the controller construct associated with this cluster and scope.
   *
   * Singleton per stack/cluster.
   */
  public static create(scope: Construct, props: AlbControllerProps) {
    const stack = Stack.of(scope);
    const uid = AlbController.uid(props.cluster);
    return new AlbController(stack, uid, props);
  }

  private static uid(cluster: Cluster) {
    return `${Names.nodeUniqueId(cluster.node)}-AlbController`;
  }

  public constructor(scope: Construct, id: string, props: AlbControllerProps) {
    super(scope, id);

    const namespace = 'kube-system';
    const serviceAccount = new ServiceAccount(this, 'alb-sa', {
      namespace,
      name: 'aws-load-balancer-controller',
      cluster: props.cluster,
      overwriteServiceAccount: props.overwriteServiceAccount,
      removalPolicy: props.removalPolicy,
    });

    if (props.version.custom && !props.policy) {
      throw new ValidationError(lit`AlbControllerOptionsPolicyRequired`, "'albControllerOptions.policy' is required when using a custom controller version", this);
    }

    // https://kubernetes-sigs.github.io/aws-load-balancer-controller/v2.2/deploy/installation/#iam-permissions
    const policy: any = props.policy ?? JSON.parse(fs.readFileSync(path.join(__dirname, 'addons', `alb-iam_policy-${props.version.version}.json`), 'utf8'));

    for (const statement of policy.Statement) {
      const rewrittenStatement = {
        ...statement,
        Resource: this.rewritePolicyResources(statement.Resource),
      };
      serviceAccount.addToPrincipalPolicy(iam.PolicyStatement.fromJson(rewrittenStatement));
    }

    // https://kubernetes-sigs.github.io/aws-load-balancer-controller/v2.2/deploy/installation/#add-controller-to-cluster
    const chart = new HelmChart(this, 'Resource', {
      cluster: props.cluster,
      chart: 'aws-load-balancer-controller',
      repository: 'https://aws.github.io/eks-charts',
      namespace,
      release: 'aws-load-balancer-controller',
      version: props.version.helmChartVersion,
      wait: true,
      timeout: Duration.minutes(15),
      values: {
        clusterName: props.cluster.clusterName,
        serviceAccount: {
          create: false,
          name: serviceAccount.serviceAccountName,
        },
        region: Stack.of(this).region,
        vpcId: props.cluster.vpc.vpcId,
        image: {
          repository: props.repository ?? this.defaultRepository(),
          tag: props.version.version,
        },
        ...props.additionalHelmChartValues, // additional helm chart options for ALB controller chart
      },
      removalPolicy: props.removalPolicy,
    });

    // the controller relies on permissions deployed using these resources.
    chart.node.addDependency(serviceAccount);
    chart.node.addDependency(props.cluster.openIdConnectProvider);
    if (props.cluster.authenticationMode != AuthenticationMode.API) {
      // ensure the dependency only when ConfigMap is supported
      chart.node.addDependency(props.cluster.awsAuth);
    }
  }

  /**
   * The repository to pull the controller image from when `repository` is not specified.
   */
  private defaultRepository(): string {
    if (!FeatureFlags.of(this).isEnabled(cxapi.EKS_ALB_CONTROLLER_REGIONAL_IMAGE_REPOSITORY)) {
      return LEGACY_REPOSITORY;
    }

    const stack = Stack.of(this);
    if (Token.isUnresolved(stack.region)) {
      return this.lookUpDefaultRepository(stack);
    }

    const account = stack.regionalFact(FactName.EKS_ADDON_ECR_ACCOUNT, NO_REGISTRY);
    if (account === NO_REGISTRY) {
      this.warnLegacyFallback();
      return LEGACY_REPOSITORY;
    }
    return `${account}.dkr.ecr.${stack.region}.${stack.urlSuffix}/${IMAGE_NAME}`;
  }

  /**
   * Look up the default repository at deployment time, for a stack whose region is not known at synthesis time.
   *
   * The lookup map has every region known to the CDK, limited to the partitions in the
   * `@aws-cdk/core:target-partitions` context value if it is set. A region without a known registry
   * maps to the `us-west-2` repository, as it does when the region is known at synthesis time.
   */
  private lookUpDefaultRepository(stack: Stack): string {
    const partitions = stack.node.tryGetContext(cxapi.TARGET_PARTITIONS);
    const limitPartitions = partitions !== undefined && partitions !== 'undefined';
    if (limitPartitions && !Array.isArray(partitions)) {
      throw new ValidationError(lit`TargetPartitionsContextValueInvalid`, `Context value '${cxapi.TARGET_PARTITIONS}' should be a list of strings, got: ${JSON.stringify(partitions)}`, this);
    }

    const repositories: Record<string, string> = {};
    let hasRegistry = false;
    for (const region of Fact.regions) {
      const { partition, domainSuffix } = partitionInformation(region);
      if (limitPartitions && !partitions.includes(partition)) {
        continue;
      }
      const account = RegionInfo.get(region).eksAddonRepositoryAccount;
      if (account === undefined) {
        repositories[region] = LEGACY_REPOSITORY;
      } else {
        repositories[region] = `${account}.dkr.ecr.${region}.${domainSuffix}/${IMAGE_NAME}`;
        hasRegistry = true;
      }
    }

    if (!hasRegistry) {
      this.warnLegacyFallback();
      return LEGACY_REPOSITORY;
    }
    return deployTimeLookup(stack, 'albControllerRepository', repositories);
  }

  private warnLegacyFallback() {
    Annotations.of(this).addWarningV2('@aws-cdk/aws-eks:albControllerRepositoryLegacyFallback',
      'No Amazon EKS add-on image registry is known for the region of the stack, so the AWS Load Balancer Controller image is pulled from '
      + 'us-west-2. Set the repository property to use another repository');
  }

  private rewritePolicyResources(resources: string | string[] | undefined): string | string[] | undefined {
    // This is safe to disable because we're actually replacing the literal partition with a reference to
    // the stack partition (which is hardcoded into the JSON files) to prevent issues such as
    // aws/aws-cdk#22520.
    // eslint-disable-next-line @cdklabs/no-literal-partition
    const rewriteResource = (s: string) => s.replace('arn:aws:', `arn:${Aws.PARTITION}:`);

    if (!resources) {
      return resources;
    }
    if (!Array.isArray(resources)) {
      return rewriteResource(resources);
    }
    return resources.map(rewriteResource);
  }
}
