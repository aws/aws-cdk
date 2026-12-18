import * as apigwv2 from '../../../aws-apigatewayv2';
import * as ec2 from '../../../aws-ec2';
import * as elbv2 from '../../../aws-elasticloadbalancingv2';
import { Token } from '../../../core';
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
   * Required when the VPC of the listener's load balancer is not known: a listener
   * imported via `ApplicationListener.fromApplicationListenerAttributes`, or a
   * listener added to a load balancer imported without `vpc`.
   *
   * @default - The VPC link V2 and security group that this `RestApi` already has
   * for the listener's VPC are reused, or created if none exist yet; the listener
   * is authorized to receive traffic from that security group.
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
   * The ARN of the Application Load Balancer that owns the listener.
   *
   * Only allowed when the listener was imported via
   * `ApplicationListener.fromApplicationListenerAttributes`; required in that
   * case. Must NOT be specified for listeners created in the same CDK app —
   * the ARN is read from the listener's load balancer.
   *
   * @default - Derived from the listener's load balancer.
   */
  readonly loadBalancerArn?: string;

  /**
   * The DNS name used in the integration URI to reach the load balancer.
   *
   * Becomes the `Host` header and TLS SNI value when API Gateway calls the
   * backend, so it must match a name the load balancer responds to (and, for
   * HTTPS, must match a name on the listener's certificate). Routing itself is
   * handled by the VPC Link / `loadBalancerArn`, so this hostname does not
   * have to be the ALB's default DNS name — for example, you may pass a
   * Route53 alias that points at the ALB and matches the certificate.
   *
   * Required when the listener was imported via
   * `ApplicationListener.fromApplicationListenerAttributes`, or when the
   * listener's load balancer was imported without `loadBalancerDnsName`.
   *
   * @default - The load balancer's default DNS name, derived from the listener.
   */
  readonly loadBalancerDnsName?: string;

  /**
   * The port that the listener is listening on.
   *
   * Only allowed when the listener was imported; required in that case. Must
   * NOT be specified for listeners created in the same CDK app — the port is
   * read from the listener.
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
   * @param listener The ALB listener to integrate with
   * @param props Properties to configure the integration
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

    const concrete = this.listener instanceof elbv2.ApplicationListener ? this.listener : undefined;

    // For a concrete listener, loadBalancerArn and port are derived from the listener itself;
    // they are only needed for imported listeners. Reject them here when redundant.
    if (concrete) {
      if (this.albProps.loadBalancerArn !== undefined) {
        throw new ValidationError(
          lit`LoadBalancerArnNotAllowed`,
          'loadBalancerArn must not be specified when the Application Listener is created in the same CDK app; the value is derived from the listener',
          method,
        );
      }
      if (this.albProps.port !== undefined) {
        throw new ValidationError(
          lit`PortNotAllowed`,
          'port must not be specified when the Application Listener is created in the same CDK app; the value is derived from the listener',
          method,
        );
      }
    }

    const loadBalancerArn = this.albProps.loadBalancerArn ?? concrete?.loadBalancer.loadBalancerArn;
    if (loadBalancerArn === undefined) {
      throw new ValidationError(
        lit`LoadBalancerArnRequired`,
        'loadBalancerArn must be specified when using an imported Application Listener',
        method,
      );
    }

    const dnsName = this.albProps.loadBalancerDnsName ?? concrete?.loadBalancer.loadBalancerDnsName;
    if (dnsName === undefined) {
      throw new ValidationError(
        lit`LoadBalancerDnsNameRequired`,
        'loadBalancerDnsName must be specified when using an imported Application Listener',
        method,
      );
    }

    const port = this.albProps.port ?? concrete?.port;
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
      const vpc = concrete?.loadBalancer.vpc;
      if (!vpc) {
        throw new ValidationError(
          lit`CannotDetermineVpc`,
          'Cannot determine the VPC of the Application Listener\'s load balancer. Provide vpcLink to AlbIntegration.',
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

    // loadBalancerArn is included only when resolved; vpcLinkId is always included so a VPC link swap triggers redeployment even if the ARN is a token.
    const deploymentToken = JSON.stringify({
      ...(Token.isUnresolved(loadBalancerArn)
        ? {}
        : { loadBalancerArn }),
      vpcLinkId: vpcLink.vpcLinkRef.vpcLinkId,
    });

    return {
      ...bindResult,
      uri: `${scheme}://${dnsName}:${port}${this.albProps.path ?? ''}`,
      integrationHttpMethod: this.albProps.httpMethod ?? method.httpMethod,
      options: {
        ...bindResult.options,
        connectionType: ConnectionType.VPC_LINK,
        vpcLinkV2: vpcLink,
        integrationTarget: loadBalancerArn,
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
