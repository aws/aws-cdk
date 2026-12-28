import type { HttpPrivateIntegrationOptions } from './base-types';
import { HttpPrivateIntegration } from './private/integration';
import type { HttpRouteIntegrationBindOptions, HttpRouteIntegrationConfig } from '../../../aws-apigatewayv2';
import type * as ec2 from '../../../aws-ec2';
import * as elbv2 from '../../../aws-elasticloadbalancingv2';
import { ValidationError } from '../../../core/lib/errors';
import { lit } from '../../../core/lib/private/literal-string';

/**
 * Properties to initialize `HttpNlbIntegration`.
 */
export interface HttpNlbIntegrationProps extends HttpPrivateIntegrationOptions {
}

/**
 * The Network Load Balancer integration resource for HTTP API
 */
export class HttpNlbIntegration extends HttpPrivateIntegration {
  /**
   * @param id - id of the underlying integration construct
   * @param listener - the ELB network listener
   * @param props - properties to configure the integration
   */
  constructor(
    id: string,
    private readonly listener: elbv2.INetworkListener,
    private readonly props: HttpNlbIntegrationProps = {}) {
    super(id);
  }

  public bind(options: HttpRouteIntegrationBindOptions): HttpRouteIntegrationConfig {
    let vpc: ec2.IVpc | undefined = this.props.vpcLink?.vpc;
    if (!vpc && (this.listener instanceof elbv2.NetworkListener)) {
      vpc = this.listener.loadBalancer.vpc;
    }
    if (!vpc) {
      throw new ValidationError(lit`VpcLinkPropertySpecifiedImported`, 'The vpcLink property must be specified when using an imported Network Listener.', options.scope);
    }

    const vpcLink = this._configureVpcLink(options, {
      vpcLink: this.props.vpcLink,
      vpc,
    });

    return {
      method: this.props.method ?? this.httpMethod,
      payloadFormatVersion: this.payloadFormatVersion,
      type: this.integrationType,
      connectionType: this.connectionType,
      connectionId: vpcLink.vpcLinkId,
      uri: this.listener.listenerArn,
      secureServerName: this.props.secureServerName,
      parameterMapping: this.props.parameterMapping,
      timeout: this.props.timeout,
    };
  }
}
