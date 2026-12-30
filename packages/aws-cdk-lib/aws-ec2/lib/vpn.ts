import * as net from 'net';
import type { Construct } from 'constructs';
import type {
  IVPNConnectionRef,
  IVPNGatewayRef, VPNConnectionReference, VPNGatewayReference,
} from './ec2.generated';
import {
  CfnCustomerGateway,
  CfnVPNConnection,
  CfnVPNConnectionRoute,
  CfnVPNGateway,
} from './ec2.generated';
import type { IVpc, SubnetSelection } from './vpc';
import * as cloudwatch from '../../aws-cloudwatch';
import type { IResource, SecretValue } from '../../core';
import { Annotations, FeatureFlags, Resource, Token, ValidationError } from '../../core';
import { addConstructMetadata } from '../../core/lib/metadata-resource';
import { lit } from '../../core/lib/private/literal-string';
import { propertyInjectable } from '../../core/lib/prop-injectable';
import * as cxapi from '../../cx-api';

export interface IVpnConnection extends IResource, IVPNConnectionRef {
  /**
   * The id of the VPN connection.
   * @attribute VpnConnectionId
   */
  readonly vpnId: string;

  /**
   * The id of the customer gateway.
   */
  readonly customerGatewayId: string;

  /**
   * The ip address of the customer gateway.
   */
  readonly customerGatewayIp: string;

  /**
   * The ASN of the customer gateway.
   */
  readonly customerGatewayAsn: number;
}

/**
 * The virtual private gateway interface
 */
export interface IVpnGateway extends IResource, IVPNGatewayRef {

  /**
   * The virtual private gateway Id
   */
  readonly gatewayId: string;
}

export interface VpnTunnelOption {
  /**
   * The pre-shared key (PSK) to establish initial authentication between the
   * virtual private gateway and customer gateway. Allowed characters are
   * alphanumeric characters period `.` and underscores `_`. Must be between 8
   * and 64 characters in length and cannot start with zero (0).
   *
   * @default an Amazon generated pre-shared key
   * @deprecated Use `preSharedKeySecret` instead
   */
  readonly preSharedKey?: string;

  /**
   * The pre-shared key (PSK) to establish initial authentication between the
   * virtual private gateway and customer gateway. Allowed characters are
   * alphanumeric characters period `.` and underscores `_`. Must be between 8
   * and 64 characters in length and cannot start with zero (0).
   *
   * @default an Amazon generated pre-shared key
   */
  readonly preSharedKeySecret?: SecretValue;

  /**
   * The range of inside IP addresses for the tunnel. Any specified CIDR blocks must be
   * unique across all VPN connections that use the same virtual private gateway.
   * A size /30 CIDR block from the 169.254.0.0/16 range.
   *
   * @default an Amazon generated inside IP CIDR
   */
  readonly tunnelInsideCidr?: string;
}

export interface VpnConnectionOptions {
  /**
   * The ip address of the customer gateway.
   */
  readonly ip: string;

  /**
   * The ASN of the customer gateway.
   *
   * When the connection creates the VPN gateway of the VPC and the feature flag
   * `@aws-cdk/aws-ec2:vpnConnectionAsnOnlyForCustomerGateway` is not enabled, this
   * value is also used as the Amazon side ASN of that VPN gateway, and creating the
   * VPN connection fails because both sides have the same ASN.
   *
   * @default 65000
   */
  readonly asn?: number;

  /**
   * The static routes to be routed from the VPN gateway to the customer gateway.
   *
   * @default Dynamic routing (BGP)
   */
  readonly staticRoutes?: string[];

  /**
   * The tunnel options for the VPN connection. At most two elements (one per tunnel).
   * Duplicates not allowed.
   *
   * @default Amazon generated tunnel options
   */
  readonly tunnelOptions?: VpnTunnelOption[];
}

/**
 * The VpnGateway Properties
 */
export interface VpnGatewayProps {

  /**
   * Default type ipsec.1
   */
  readonly type: string;

  /**
   * Explicitly specify an Asn or let aws pick an Asn for you.
   * @default - the default Amazon side ASN of a VPN gateway (64512)
   */
  readonly amazonSideAsn?: number;
}

/**
 * Options for the Vpc.enableVpnGateway() method
 */
export interface EnableVpnGatewayOptions extends VpnGatewayProps {
  /**
   * Provide an array of subnets where the route propagation should be added.
   * @default noPropagation
   */
  readonly vpnRoutePropagation?: SubnetSelection[];
}

export interface VpnConnectionProps extends VpnConnectionOptions {
  /**
   * The VPC to connect to.
   */
  readonly vpc: IVpc;

  /**
   * The private Autonomous System Number (ASN) for the Amazon side of the VPN gateway
   * that this connection creates when the VPC does not have a VPN gateway yet.
   *
   * It must be different from the ASN of the customer gateway (`asn`). It cannot be
   * specified when the VPC already has a VPN gateway: set the Amazon side ASN where that
   * VPN gateway is created instead, for example with `vpnGatewayAsn` of the `Vpc`.
   *
   * The Amazon side ASN of a VPN gateway cannot be changed, so changing this value
   * replaces the VPN gateway and the VPN connections attached to it.
   *
   * @default - the default Amazon side ASN of a VPN gateway (64512). When the feature flag
   * `@aws-cdk/aws-ec2:vpnConnectionAsnOnlyForCustomerGateway` is not enabled and `asn` is
   * specified, the value of `asn` is used instead
   */
  readonly amazonSideAsn?: number;
}

/**
 * The VPN connection type.
 */
export enum VpnConnectionType {
  /**
   * The IPsec 1 VPN connection type.
   */
  IPSEC_1 = 'ipsec.1',

  /**
   * Dummy member
   * TODO: remove once https://github.com/aws/jsii/issues/231 is fixed
   */
  DUMMY = 'dummy',
}

/**
 * The VPN Gateway that shall be added to the VPC
 *
 * @resource AWS::EC2::VPNGateway
 */
@propertyInjectable
export class VpnGateway extends Resource implements IVpnGateway {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-ec2.VpnGateway';
  /**
   * The virtual private gateway Id
   */
  public readonly gatewayId: string;

  public readonly vpnGatewayRef: VPNGatewayReference;

  constructor(scope: Construct, id: string, props: VpnGatewayProps) {
    super(scope, id);
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    // This is 'Default' instead of 'Resource', because using 'Default' will generate
    // a logical ID for a VpnGateway which is exactly the same as the logical ID that used
    // to be created for the CfnVPNGateway (and 'Resource' would not do that).
    const vpnGW = new CfnVPNGateway(this, 'Default', props);
    this.gatewayId = vpnGW.ref;
    this.vpnGatewayRef = vpnGW.vpnGatewayRef;
  }
}

/**
 * Attributes of an imported VpnConnection.
 */
export interface VpnConnectionAttributes {

  /**
   * The id of the VPN connection.
   */
  readonly vpnId: string;

  /**
   * The id of the customer gateway.
   */
  readonly customerGatewayId: string;

  /**
   * The ip address of the customer gateway.
   */
  readonly customerGatewayIp: string;

  /**
   * The ASN of the customer gateway.
   */
  readonly customerGatewayAsn: number;

}

/**
 * Base class for Vpn connections.
 */
export abstract class VpnConnectionBase extends Resource implements IVpnConnection {
  public abstract readonly vpnId: string;
  public abstract readonly customerGatewayId: string;
  public abstract readonly customerGatewayIp: string;
  public abstract readonly customerGatewayAsn: number;

  public get vpnConnectionRef(): VPNConnectionReference {
    return {
      vpnConnectionId: this.customerGatewayId,
    };
  }
}

/**
 * Define a VPN Connection
 *
 * @resource AWS::EC2::VPNConnection
 */
@propertyInjectable
export class VpnConnection extends VpnConnectionBase {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-ec2.VpnConnection';

  /**
   * Import a VPN connection by supplying all attributes directly
   */
  public static fromVpnConnectionAttributes(scope: Construct, id: string, attrs: VpnConnectionAttributes): IVpnConnection {
    class Import extends VpnConnectionBase {
      public readonly vpnId: string = attrs.vpnId;
      public readonly customerGatewayId: string = attrs.customerGatewayId;
      public readonly customerGatewayIp: string = attrs.customerGatewayIp;
      public readonly customerGatewayAsn: number = attrs.customerGatewayAsn;
    }

    return new Import(scope, id);
  }

  /**
   * Return the given named metric for all VPN connections in the account/region.
   */
  public static metricAll(metricName: string, props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return new cloudwatch.Metric({
      namespace: 'AWS/VPN',
      metricName,
      ...props,
    });
  }

  /**
   * Metric for the tunnel state of all VPN connections in the account/region.
   *
   * @default average over 5 minutes
   */
  public static metricAllTunnelState(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metricAll('TunnelState', { statistic: 'avg', ...props });
  }

  /**
   * Metric for the tunnel data in of all VPN connections in the account/region.
   *
   * @default sum over 5 minutes
   */
  public static metricAllTunnelDataIn(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metricAll('TunnelDataIn', { statistic: 'sum', ...props });
  }

  /**
   * Metric for the tunnel data out of all VPN connections.
   *
   * @default sum over 5 minutes
   */
  public static metricAllTunnelDataOut(props?: cloudwatch.MetricOptions): cloudwatch.Metric {
    return this.metricAll('TunnelDataOut', { statistic: 'sum', ...props });
  }

  public readonly vpnId: string;
  public readonly customerGatewayId: string;
  public readonly customerGatewayIp: string;
  public readonly customerGatewayAsn: number;

  constructor(scope: Construct, id: string, props: VpnConnectionProps) {
    super(scope, id);
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    const bgpAsn = props.asn || 65000;

    if (props.amazonSideAsn !== undefined) {
      if (props.vpc.vpnGatewayId) {
        throw new ValidationError(lit`AmazonSideAsnWithExistingVpnGateway`, '`amazonSideAsn` cannot be specified because the VPC already has a VPN gateway, set the Amazon side ASN where the VPN gateway is created instead', this);
      }
      if (!Token.isUnresolved(props.amazonSideAsn) && !Token.isUnresolved(bgpAsn) && props.amazonSideAsn === bgpAsn) {
        throw new ValidationError(lit`AmazonSideAsnSameAsCustomerGatewayAsn`, `\`amazonSideAsn\` (${props.amazonSideAsn}) must be different from the ASN of the customer gateway (${bgpAsn})`, this);
      }
    }

    if (!props.vpc.vpnGatewayId) {
      props.vpc.enableVpnGateway({
        type: 'ipsec.1',
        amazonSideAsn: props.amazonSideAsn ?? this.legacyAmazonSideAsn(props.asn),
      });
    }

    if (!Token.isUnresolved(props.ip) && !net.isIPv4(props.ip)) {
      throw new ValidationError(lit`InvalidIpv4Address`, `The \`ip\` ${props.ip} is not a valid IPv4 address.`, this);
    }

    const type = VpnConnectionType.IPSEC_1;

    const customerGateway = new CfnCustomerGateway(this, 'CustomerGateway', {
      bgpAsn,
      ipAddress: props.ip,
      type,
    });

    this.customerGatewayId = customerGateway.ref;
    this.customerGatewayAsn = bgpAsn;
    this.customerGatewayIp = props.ip;

    // Validate tunnel options
    if (props.tunnelOptions) {
      if (props.tunnelOptions.length > 2) {
        throw new ValidationError(lit`TooManyTunnelOptions`, 'Cannot specify more than two `tunnelOptions`', this);
      }

      if (props.tunnelOptions.length === 2 &&
        props.tunnelOptions[0].tunnelInsideCidr === props.tunnelOptions[1].tunnelInsideCidr &&
        props.tunnelOptions[0].tunnelInsideCidr !== undefined) {
        throw new ValidationError(lit`DuplicateTunnelInsideCidr`, `Same ${props.tunnelOptions[0].tunnelInsideCidr} \`tunnelInsideCidr\` cannot be used for both tunnels.`, this);
      }

      props.tunnelOptions.forEach((options, index) => {
        if (options.preSharedKey && options.preSharedKeySecret) {
          throw new ValidationError(lit`ConflictingPreSharedKeyOptions`, "Specify at most one of 'preSharedKey' and 'preSharedKeySecret'.", this);
        }

        if (options.preSharedKey && !Token.isUnresolved(options.preSharedKey) && !/^[a-zA-Z1-9._][a-zA-Z\d._]{7,63}$/.test(options.preSharedKey)) {
          throw new ValidationError(lit`InvalidPreSharedKeyFormat`, `The \`preSharedKey\` ${options.preSharedKey} for tunnel ${index + 1} is invalid. Allowed characters are alphanumeric characters and ._. Must be between 8 and 64 characters in length and cannot start with zero (0).`, this);
        }

        if (options.tunnelInsideCidr) {
          if (RESERVED_TUNNEL_INSIDE_CIDR.includes(options.tunnelInsideCidr)) {
            throw new ValidationError(lit`ReservedTunnelInsideCidr`, `The \`tunnelInsideCidr\` ${options.tunnelInsideCidr} for tunnel ${index + 1} is a reserved inside CIDR.`, this);
          }

          if (!/^169\.254\.\d{1,3}\.\d{1,3}\/30$/.test(options.tunnelInsideCidr)) {
            throw new ValidationError(lit`InvalidTunnelInsideCidrFormat`, `The \`tunnelInsideCidr\` ${options.tunnelInsideCidr} for tunnel ${index + 1} is not a size /30 CIDR block from the 169.254.0.0/16 range.`, this);
          }
        }
      });
    }

    const vpnConnection = new CfnVPNConnection(this, 'Resource', {
      type,
      customerGatewayId: customerGateway.ref,
      staticRoutesOnly: props.staticRoutes ? true : false,
      vpnGatewayId: props.vpc.vpnGatewayId,
      vpnTunnelOptionsSpecifications: props.tunnelOptions?.map(t => ({
        preSharedKey: t.preSharedKeySecret?.unsafeUnwrap() ?? t.preSharedKey,
        tunnelInsideCidr: t.tunnelInsideCidr,
      })),
    });

    this.vpnId = vpnConnection.ref;

    if (props.staticRoutes) {
      props.staticRoutes.forEach(route => {
        new CfnVPNConnectionRoute(this, `Route${route.replace(/[^\d]/g, '')}`, {
          destinationCidrBlock: route,
          vpnConnectionId: this.vpnId,
        });
      });
    }
  }

  /**
   * The Amazon side ASN of the VPN gateway created by this connection when `amazonSideAsn` is not specified.
   *
   * Without the feature flag, the ASN of the customer gateway is also used for the VPN gateway, which makes
   * creating the VPN connection fail because both sides have the same ASN.
   */
  private legacyAmazonSideAsn(asn: number | undefined): number | undefined {
    if (FeatureFlags.of(this).isEnabled(cxapi.EC2_VPN_CONNECTION_ASN_ONLY_FOR_CUSTOMER_GATEWAY)) {
      return undefined;
    }
    if (asn !== undefined) {
      Annotations.of(this).addWarningV2('@aws-cdk/aws-ec2:vpnConnectionAsnUsedForVpnGateway',
        `The \`asn\` (${asn}) is used as the ASN of both the customer gateway and the VPN gateway, so creating the VPN connection fails. ` +
        `Set the feature flag '${cxapi.EC2_VPN_CONNECTION_ASN_ONLY_FOR_CUSTOMER_GATEWAY}' to true or specify \`amazonSideAsn\`.`);
    }
    return asn;
  }
}

export const RESERVED_TUNNEL_INSIDE_CIDR = [
  '169.254.0.0/30',
  '169.254.1.0/30',
  '169.254.2.0/30',
  '169.254.3.0/30',
  '169.254.4.0/30',
  '169.254.5.0/30',
  '169.254.169.252/30',
];
