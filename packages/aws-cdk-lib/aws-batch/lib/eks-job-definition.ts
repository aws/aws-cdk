import type { Construct } from 'constructs';
import { CfnJobDefinition } from './batch.generated';
import type { ConsumableResourceRequirement } from './consumable-resource';
import type { EksContainerDefinition } from './eks-container-definition';
import { EmptyDirVolume, HostPathVolume, SecretPathVolume } from './eks-container-definition';
import type { IJobDefinition, JobDefinitionProps } from './job-definition-base';
import { baseJobDefinitionProperties, JobDefinitionBase } from './job-definition-base';
import { renderConsumableResourceProperties, validateConsumableResourceRequirements } from './private/consumable-resource-requirements';
import { ArnFormat, Stack, ValidationError } from '../../core';
import { memoizedGetter } from '../../core/lib/helpers-internal';
import { addConstructMetadata } from '../../core/lib/metadata-resource';
import { lit } from '../../core/lib/private/literal-string';
import { propertyInjectable } from '../../core/lib/prop-injectable';

/**
 * A JobDefinition that uses Eks orchestration
 */
export interface IEksJobDefinition extends IJobDefinition {
  /**
   * The container this Job Definition will run
   */
  readonly container: EksContainerDefinition;

  /**
   * The DNS Policy of the pod used by this Job Definition
   *
   * @see https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/#pod-s-dns-policy
   *
   * @default DnsPolicy.CLUSTER_FIRST
   */
  readonly dnsPolicy?: DnsPolicy;

  /**
   * If specified, the Pod used by this Job Definition will use the host's network IP address.
   * Otherwise, the Kubernetes pod networking model is enabled.
   * Most AWS Batch workloads are egress-only and don't require the overhead of IP allocation for each pod for incoming connections.
   *
   * @default true
   *
   * @see https://kubernetes.io/docs/concepts/security/pod-security-policy/#host-namespaces
   * @see https://kubernetes.io/docs/concepts/workloads/pods/#pod-networking
   */
  readonly useHostNetwork?: boolean;

  /**
   * The name of the service account that's used to run the container.
   * service accounts are Kubernetes method of identification and authentication,
   * roughly analogous to IAM users.
   *
   * @see https://docs.aws.amazon.com/eks/latest/userguide/service-accounts.html
   * @see https://kubernetes.io/docs/tasks/configure-pod-container/configure-service-account/
   * @see https://docs.aws.amazon.com/eks/latest/userguide/associate-service-account-role.html
   *
   * @default - the default service account of the container
   */
  readonly serviceAccount?: string;
}

/**
 * Props for EksJobDefinition
 */
export interface EksJobDefinitionProps extends JobDefinitionProps {
  /**
   * The container this Job Definition will run
   */
  readonly container: EksContainerDefinition;

  /**
   * The DNS Policy of the pod used by this Job Definition
   *
   * @see https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/#pod-s-dns-policy
   *
   * @default DnsPolicy.CLUSTER_FIRST
   */
  readonly dnsPolicy?: DnsPolicy;

  /**
   * If specified, the Pod used by this Job Definition will use the host's network IP address.
   * Otherwise, the Kubernetes pod networking model is enabled.
   * Most AWS Batch workloads are egress-only and don't require the overhead of IP allocation for each pod for incoming connections.
   *
   * @default true
   *
   * @see https://kubernetes.io/docs/concepts/security/pod-security-policy/#host-namespaces
   * @see https://kubernetes.io/docs/concepts/workloads/pods/#pod-networking
   */
  readonly useHostNetwork?: boolean;

  /**
   * The name of the service account that's used to run the container.
   * service accounts are Kubernetes method of identification and authentication,
   * roughly analogous to IAM users.
   *
   * @see https://docs.aws.amazon.com/eks/latest/userguide/service-accounts.html
   * @see https://kubernetes.io/docs/tasks/configure-pod-container/configure-service-account/
   * @see https://docs.aws.amazon.com/eks/latest/userguide/associate-service-account-role.html
   *
   * @default - the default service account of the container
   */
  readonly serviceAccount?: string;

  /**
   * The consumable resources that are required to run a job
   *
   * A consumable resource is a counter that you define for anything a job depends
   * on, such as database connections, license tokens or API calls. AWS Batch
   * only starts a job once the requested quantity of every consumable resource
   * is available.
   *
   * You can require up to 5 different consumable resources.
   *
   * @see https://docs.aws.amazon.com/batch/latest/userguide/resource-aware-scheduling.html
   *
   * @default - no consumable resources are required
   */
  readonly consumableResources?: ConsumableResourceRequirement[];
}

/**
 * The DNS Policy for the pod used by the Job Definition
 *
 * @see https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/#pod-s-dns-policy
 */
export enum DnsPolicy {
  /**
   * The Pod inherits the name resolution configuration from the node that the Pods run on
   */
  DEFAULT = 'Default',

  /**
   * Any DNS query that does not match the configured cluster domain suffix, such as `"www.kubernetes.io"`,
   * is forwarded to an upstream nameserver by the DNS server.
   * Cluster administrators may have extra stub-domain and upstream DNS servers configured.
   */
  CLUSTER_FIRST = 'ClusterFirst',

  /**
   * For Pods running with `hostNetwork`, you should explicitly set its DNS policy to `CLUSTER_FIRST_WITH_HOST_NET`.
   * Otherwise, Pods running with `hostNetwork` and `CLUSTER_FIRST` will fallback to the behavior of the `DEFAULT` policy.
   */
  CLUSTER_FIRST_WITH_HOST_NET = 'ClusterFirstWithHostNet',
}

/**
 * A JobDefinition that uses Eks orchestration
 *
 * @resource AWS::Batch::JobDefinition
 */
@propertyInjectable
export class EksJobDefinition extends JobDefinitionBase implements IEksJobDefinition {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-batch.EksJobDefinition';

  /**
   * Import an EksJobDefinition by its arn
   */
  public static fromEksJobDefinitionArn(scope: Construct, id: string, eksJobDefinitionArn: string): IEksJobDefinition {
    const stack = Stack.of(scope);
    const jobDefinitionName = stack.splitArn(eksJobDefinitionArn, ArnFormat.SLASH_RESOURCE_NAME).resourceName!;

    class Import extends JobDefinitionBase implements IJobDefinition {
      public readonly jobDefinitionArn = eksJobDefinitionArn;
      public readonly jobDefinitionName = jobDefinitionName;
      public readonly enabled = true;
      public readonly container = {} as any;
    }

    return new Import(scope, id);
  }

  public readonly container: EksContainerDefinition;
  public readonly dnsPolicy?: DnsPolicy;
  public readonly useHostNetwork?: boolean;
  public readonly serviceAccount?: string;

  private readonly resource: CfnJobDefinition;

  @memoizedGetter
  public get jobDefinitionArn(): string {
    return this.getResourceArnAttribute(this.resource.ref, {
      service: 'batch',
      resource: 'job-definition',
      resourceName: this.physicalName,
    });
  }

  @memoizedGetter
  public get jobDefinitionName(): string {
    return this.getResourceNameAttribute(this.resource.ref);
  }

  constructor(scope: Construct, id: string, props: EksJobDefinitionProps) {
    super(scope, id, props);
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    this.container = props.container;
    this.dnsPolicy = props.dnsPolicy;
    this.useHostNetwork = props.useHostNetwork;
    this.serviceAccount = props.serviceAccount;

    validateConsumableResourceRequirements(this, props.consumableResources);

    this.resource = new CfnJobDefinition(this, 'Resource', {
      ...baseJobDefinitionProperties(this),
      type: 'container',
      jobDefinitionName: props.jobDefinitionName,
      consumableResourceProperties: renderConsumableResourceProperties(props.consumableResources),
      eksProperties: {
        podProperties: {
          containers: [
            this.container._renderContainerDefinition(),
          ],
          dnsPolicy: this.dnsPolicy,
          hostNetwork: this.useHostNetwork,
          serviceAccountName: this.serviceAccount,
          volumes: this.container._mapVolumes((volume) => {
            if (EmptyDirVolume.isEmptyDirVolume(volume)) {
              return {
                name: volume.name,
                emptyDir: {
                  medium: volume.medium,
                  sizeLimit: volume.sizeLimit ? volume.sizeLimit.toMebibytes().toString() + 'Mi' : undefined,
                },
              };
            }
            if (HostPathVolume.isHostPathVolume(volume)) {
              return {
                name: volume.name,
                hostPath: {
                  path: volume.path,
                },
              };
            }
            if (SecretPathVolume.isSecretPathVolume(volume)) {
              return {
                name: volume.name,
                secret: {
                  optional: volume.optional,
                  secretName: volume.secretName,
                },
              };
            }

            throw new ValidationError(lit`UnknownVolumeType`, 'unknown volume type', this);
          }),
        },
      },
    });
  }
}
