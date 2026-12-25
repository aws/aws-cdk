import * as apigwv2 from '../../../aws-apigatewayv2';
import * as ec2 from '../../../aws-ec2';
import * as elbv2 from '../../../aws-elasticloadbalancingv2';
import { Token, Tokenization } from '../../../core';
import { UnscopedValidationError, ValidationError } from '../../../core/lib/errors';
import { lit } from '../../../core/lib/private/literal-string';
import type { IVpcLinkRef as IVpcLinkV2Ref } from '../../../interfaces/generated/aws-apigatewayv2-interfaces.generated';
import type { IntegrationConfig, IntegrationOptions } from '../integration';
import { ConnectionType, Integration, IntegrationType } from '../integration';
import type { Method } from '../method';

/**
 * Properties for `AlbIntegration`.
 */
export interface AlbIntegrationProps {
  /**
   * The VPC link V2 to use for the integration.
   *
   * When provided, security groups are not auto-configured. The caller is
   * responsible for authorizing traffic from the VPC Link to the ALB listener.
   *
   * Required when the VPC of the load balancer is not known: for example, a
   * listener added to a load balancer imported without `vpc`, or an imported
   * listener whose `loadBalancer` was imported without `vpc`.
   *
   * @default - The VPC link V2 and security group that this `RestApi` already has
   * for the load balancer's VPC are reused, or created if none exist yet; the
   * listener is authorized to receive traffic from that security group.
   */
  readonly vpcLink?: IVpcLinkV2Ref;

  /**
   * Determines whether to use proxy integration or custom integration.
   *
   * In proxy integration, API Gateway passes the entire request and response
   * between the frontend and the backend without modification.
   *
   * @default true
   */
  readonly proxy?: boolean;

  /**
   * HTTP method to use when invoking the backend URL.
   *
   * @default - Uses the same HTTP method as the API method
   */
  readonly httpMethod?: string;

  /**
   * The Application Load Balancer that owns the listener.
   *
   * Required when the listener is imported, for example via
   * `ApplicationListener.fromApplicationListenerAttributes` or
   * `ApplicationListener.fromLookup`. Not needed for listeners created in the
   * same CDK app; if specified, it must be the listener's own load balancer.
   *
   * If the load balancer was imported with a `vpc`, a VPC link is created
   * automatically unless `vpcLink` is provided.
   *
   * @default - Derived from the listener.
   */
  readonly loadBalancer?: elbv2.IApplicationLoadBalancer;

  /**
   * The DNS name used in the integration URI to reach the load balancer.
   *
   * Becomes the `Host` header and TLS SNI value when API Gateway calls the
   * backend, so it must match a name the load balancer responds to (and, for
   * HTTPS, must match a name on the listener's certificate). Routing itself is
   * handled by the VPC Link and the load balancer ARN, so this hostname does
   * not have to be the ALB's default DNS name. For example, you may pass a
   * Route53 alias that points at the ALB and matches the certificate.
   *
   * Required when the load balancer was imported without `loadBalancerDnsName`.
   *
   * @default - The load balancer's DNS name.
   */
  readonly loadBalancerDnsName?: string;

  /**
   * The port that the listener is listening on.
   *
   * Required when the listener is imported. Not needed for listeners created in
   * the same CDK app; if specified, it must match the listener's port.
   *
   * @default - Derived from the listener.
   */
  readonly port?: number;

  /**
   * The URI scheme used to talk to the listener.
   *
   * @default - `HTTPS` when the listener is defined in this app with protocol HTTPS;
   * otherwise `HTTP`, including for every imported listener.
   */
  readonly protocol?: elbv2.ApplicationProtocol;

  /**
   * The path on the load balancer to send requests to.
   *
   * Appended to the integration URI after the port. Must start with `/`.
   * Path parameters can be used, e.g. `/{proxy}` together with a
   * `integration.request.path.proxy` request parameter mapping.
   *
   * @default - No path. Requests are sent to the root of the listener.
   */
  readonly path?: string;

  /**
   * Integration options, such as request/response mapping, content handling, etc.
   *
   * `connectionType`, `vpcLink`, `vpcLinkV2` and `integrationTarget` are configured by
   * the integration and must not be specified here.
   *
   * @default - No additional options
   */
  readonly options?: IntegrationOptions;
}

/**
 * Integrates an Application Load Balancer listener to an API Gateway REST API method.
 *
 * This integration uses VPC Link V2 to connect API Gateway directly to an internal
 * Application Load Balancer without requiring a Network Load Balancer as an intermediary.
 *
 * Unless a `vpcLink` is supplied, the VPC Link V2 and security group that the
 * `RestApi` already has for the listener's VPC are reused, or created if none
 * exist yet, and the listener is authorized to receive traffic from that
 * security group.
 *
 * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-private-integration.html
 */
export class AlbIntegration extends Integration {
  private readonly listener: elbv2.IApplicationListener;
  private readonly albProps: AlbIntegrationProps;

  /**
   * @param listener - The ALB listener to integrate with
   * @param props - Properties to configure the integration
   */
  constructor(listener: elbv2.IApplicationListener, props: AlbIntegrationProps = {}) {
    const options = props.options ?? {};
    if (options.vpcLink !== undefined || options.vpcLinkV2 !== undefined || options.integrationTarget !== undefined) {
      throw new UnscopedValidationError(
        lit`AlbIntegrationReservedOptions`,
        '\'options.vpcLink\', \'options.vpcLinkV2\' and \'options.integrationTarget\' cannot be specified for AlbIntegration; use the \'vpcLink\' prop instead',
      );
    }
    if (options.connectionType !== undefined && options.connectionType !== ConnectionType.VPC_LINK) {
      throw new UnscopedValidationError(
        lit`AlbIntegrationConnectionType`,
        `'options.connectionType' must be VPC_LINK for AlbIntegration, got: ${options.connectionType}`,
      );
    }
    if (props.path !== undefined && !Token.isUnresolved(props.path) && !props.path.startsWith('/')) {
      throw new UnscopedValidationError(lit`AlbIntegrationPathMustStartWithSlash`, `'path' must start with '/', got: ${props.path}`);
    }

    const proxy = props.proxy ?? true;

    super({
      type: proxy ? IntegrationType.HTTP_PROXY : IntegrationType.HTTP,
      // 'ANY' satisfies the parent validation; bind() falls back to the method's HTTP method when props.httpMethod is unset.
      integrationHttpMethod: props.httpMethod ?? 'ANY',
      // AlbIntegration sets connectionType to VPC_LINK in bind(), so drop it here to skip the base check that needs vpcLink/vpcLinkV2.
      options: { ...options, connectionType: undefined },
    });

    this.listener = listener;
    this.albProps = props;
  }

  public bind(method: Method): IntegrationConfig {
    const bindResult = super.bind(method);

    const concrete = asConcreteListener(this.listener);

    // For a concrete listener, the load balancer and port are derived from the listener itself.
    // Redundant values are accepted, contradictory ones are not.
    if (concrete) {
      if (this.albProps.loadBalancer !== undefined && this.albProps.loadBalancer !== concrete.loadBalancer) {
        throw new ValidationError(
          lit`LoadBalancerNotAllowed`,
          'loadBalancer does not match the load balancer of the Application Listener; omit it for listeners created in the same CDK app',
          method,
        );
      }
      if (this.albProps.port !== undefined && this.albProps.port !== concrete.port
        && !Token.isUnresolved(this.albProps.port) && !Token.isUnresolved(concrete.port)) {
        throw new ValidationError(
          lit`PortNotAllowed`,
          `port ${this.albProps.port} does not match the Application Listener port ${concrete.port}; omit it for listeners created in the same CDK app`,
          method,
        );
      }
    }

    const loadBalancer = concrete?.loadBalancer ?? this.albProps.loadBalancer;
    if (loadBalancer === undefined) {
      throw new ValidationError(
        lit`LoadBalancerRequired`,
        'loadBalancer must be specified when using an imported Application Listener',
        method,
      );
    }

    const dnsName = this.albProps.loadBalancerDnsName ?? loadBalancer.loadBalancerDnsName;

    const port = concrete?.port ?? this.albProps.port;
    if (port === undefined) {
      throw new ValidationError(
        lit`PortRequired`,
        'port must be specified when using an imported Application Listener',
        method,
      );
    }

    const scheme = (this.albProps.protocol ?? concrete?.protocol ?? elbv2.ApplicationProtocol.HTTP).toLowerCase();

    let vpcLink: IVpcLinkV2Ref;
    if (this.albProps.vpcLink) {
      vpcLink = this.albProps.vpcLink;
    } else {
      const vpc = loadBalancer.vpc;
      if (!vpc) {
        throw new ValidationError(
          lit`CannotDetermineVpc`,
          'Cannot determine the VPC of the load balancer. Provide vpcLink to AlbIntegration, or import the load balancer with a vpc.',
          method,
        );
      }
      const created = this.getOrCreateVpcLink(method, vpc);
      vpcLink = created.vpcLink;
      this.listener.connections.allowFrom(
        created.securityGroup,
        ec2.Port.tcp(port),
        'Allow API Gateway VPC Link to reach ALB listener',
      );
    }

    const loadBalancerArn = loadBalancer.loadBalancerArn;
    // loadBalancerArn is included only when resolved; vpcLinkId is always included so a VPC link swap triggers redeployment even if the ARN is a token.
    const deploymentToken = JSON.stringify({
      ...(Token.isUnresolved(loadBalancerArn)
        ? {}
        : { loadBalancerArn }),
      vpcLinkId: vpcLink.vpcLinkRef.vpcLinkId,
    });

    return {
      ...bindResult,
      uri: `${scheme}://${dnsName}:${Tokenization.stringifyNumber(port)}${this.albProps.path ?? ''}`,
      integrationHttpMethod: this.albProps.httpMethod ?? method.httpMethod,
      options: {
        ...bindResult.options,
        connectionType: ConnectionType.VPC_LINK,
        vpcLinkV2: vpcLink,
        integrationTarget: loadBalancer,
      },
      deploymentToken,
    };
  }

  /**
   * Reuses or creates a VPC Link + security group pair for the given VPC.
   *
   * Both the VPC Link and its security group live under the RestApi so they are
   * shared across every `AlbIntegration` attached to the same API and VPC.
   */
  private getOrCreateVpcLink(method: Method, vpc: ec2.IVpc): { vpcLink: apigwv2.VpcLink; securityGroup: ec2.SecurityGroup } {
    const sgId = `VpcLinkSg-${vpc.node.addr}`;
    const vpcLinkId = `VpcLink-${vpc.node.addr}`;

    const securityGroup = (method.api.node.tryFindChild(sgId) as ec2.SecurityGroup | undefined)
      ?? new ec2.SecurityGroup(method.api, sgId, {
        vpc,
        description: 'Automatic security group for API Gateway VPC Link',
      });

    const vpcLink = (method.api.node.tryFindChild(vpcLinkId) as apigwv2.VpcLink | undefined)
      ?? new apigwv2.VpcLink(method.api, vpcLinkId, {
        vpc,
        securityGroups: [securityGroup],
      });

    return { vpcLink, securityGroup };
  }
}

/**
 * Returns the listener if it was created in this app, using its shape instead of
 * `instanceof`, which fails when there are several copies of aws-cdk-lib.
 * Imported and looked-up listeners have no `loadBalancer` or `port`.
 */
function asConcreteListener(listener: elbv2.IApplicationListener): elbv2.ApplicationListener | undefined {
  const candidate = listener as Partial<elbv2.ApplicationListener>;
  return candidate.loadBalancer !== undefined && candidate.port !== undefined
    ? listener as elbv2.ApplicationListener
    : undefined;
}
