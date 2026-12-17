import type { Construct } from 'constructs';
import type { IOmniDashboardRef, ISpaceRef, OmniDashboardReference } from './cloudwatch.generated';
import { CfnOmniDashboard } from './cloudwatch.generated';
import type { OmniDashboardBody } from './omni-dashboard-body';
import { spaceIdFromRef } from './private/omni-ids';
import * as cdk from '../../core';
import { lit } from '../../core/lib/helpers-internal';
import { addConstructMetadata } from '../../core/lib/metadata-resource';
import { propertyInjectable } from '../../core/lib/prop-injectable';

/**
 * A CloudWatch Omni dashboard.
 */
export interface IOmniDashboard extends cdk.IResource, IOmniDashboardRef {
  /**
   * The ARN of the dashboard.
   *
   * @attribute
   */
  readonly omniDashboardArn: string;

  /**
   * The ID of the dashboard.
   *
   * @attribute
   */
  readonly omniDashboardId: string;

  /**
   * The time the dashboard was created.
   *
   * Throws for a referenced dashboard.
   *
   * @attribute
   */
  readonly omniDashboardCreatedAt: string;

  /**
   * The principal that created the dashboard.
   *
   * Throws for a referenced dashboard.
   *
   * @attribute
   */
  readonly omniDashboardCreatedBy: string;

  /**
   * The time the dashboard was last updated.
   *
   * Throws for a referenced dashboard.
   *
   * @attribute
   */
  readonly omniDashboardUpdatedAt: string;

  /**
   * The space that contains the dashboard.
   *
   * Undefined for a dashboard referenced by ARN.
   */
  readonly space?: ISpaceRef;
}

/**
 * Options for a CloudWatch Omni dashboard in a given space.
 */
export interface OmniDashboardOptions {
  /**
   * The name of the dashboard, 1 to 256 letters, digits and the characters `_.@~()-`.
   *
   * Updatable in place.
   */
  readonly omniDashboardName: string;

  /**
   * The body of the dashboard.
   *
   * Updatable in place.
   */
  readonly body: OmniDashboardBody;

  /**
   * A description of the dashboard, 1 to 1,024 characters.
   *
   * Updatable in place. Removing it leaves the previous description on the dashboard.
   *
   * @default - no description
   */
  readonly description?: string;

  /**
   * Tags for the dashboard. Updatable in place.
   *
   * @default - no tags
   */
  readonly tags?: { [key: string]: string };
}

/**
 * Properties for a CloudWatch Omni dashboard.
 */
export interface OmniDashboardProps extends OmniDashboardOptions {
  /**
   * The space that contains the dashboard.
   *
   * Create-only. A change to it replaces the dashboard.
   */
  readonly space: ISpaceRef;
}

/**
 * Attributes for referencing an existing dashboard.
 */
export interface OmniDashboardAttributes {
  /**
   * The space that contains the dashboard.
   */
  readonly space: ISpaceRef;

  /**
   * The ID of the dashboard.
   */
  readonly omniDashboardId: string;
}

/**
 * A CloudWatch Omni dashboard: a saved arrangement of panels in a space.
 *
 * @resource AWS::CloudWatch::OmniDashboard
 * @stateless
 */
@propertyInjectable
export class OmniDashboard extends cdk.Resource implements IOmniDashboard {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-cloudwatch.OmniDashboard';

  /**
   * Reference an existing dashboard by its ARN.
   *
   * The ARN does not carry the ID of the dashboard's space, so the space of a dashboard
   * referenced this way is not known, and reading its `omniDashboardRef` throws.
   *
   * @param scope The parent creating construct (usually `this`)
   * @param id The construct's name
   * @param omniDashboardArn The ARN of the dashboard
   */
  public static fromOmniDashboardArn(scope: Construct, id: string, omniDashboardArn: string): IOmniDashboard {
    const omniDashboardId = parseOmniDashboardId(scope, omniDashboardArn);
    class Import extends OmniDashboardImport {
      public readonly omniDashboardArn = omniDashboardArn;
      public readonly omniDashboardId = omniDashboardId;
      public readonly space = undefined;

      public get omniDashboardRef(): OmniDashboardReference {
        throw new cdk.ValidationError(lit`OmniDashboardSpaceUnknown`,
          `the space of dashboard ${JSON.stringify(omniDashboardArn)} is not known; reference it with OmniDashboard.fromOmniDashboardAttributes() instead`,
          this);
      }
    }
    return new Import(scope, id, { environmentFromArn: omniDashboardArn });
  }

  /**
   * Reference an existing dashboard by its space and ID.
   *
   * @param scope The parent creating construct (usually `this`)
   * @param id The construct's name
   * @param attrs The attributes of the dashboard
   */
  public static fromOmniDashboardAttributes(scope: Construct, id: string, attrs: OmniDashboardAttributes): IOmniDashboard {
    const spaceEnv = attrs.space.env;
    const omniDashboardArn = cdk.Arn.format({
      service: 'cloudwatch',
      account: spaceEnv.account,
      region: spaceEnv.region,
      resource: 'omni-dashboard',
      resourceName: attrs.omniDashboardId,
      arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME,
    }, cdk.Stack.of(scope));
    class Import extends OmniDashboardImport {
      public readonly omniDashboardArn = omniDashboardArn;
      public readonly omniDashboardId = attrs.omniDashboardId;
      public readonly space = attrs.space;
      public readonly omniDashboardRef = {
        spaceId: spaceIdFromRef(attrs.space),
        dashboardId: attrs.omniDashboardId,
        omniDashboardArn,
      };
    }
    return new Import(scope, id, { account: spaceEnv.account, region: spaceEnv.region });
  }

  /**
   * The ARN of the dashboard.
   *
   * @attribute
   */
  public readonly omniDashboardArn: string;

  /**
   * The ID of the dashboard.
   *
   * @attribute
   */
  public readonly omniDashboardId: string;

  /**
   * The time the dashboard was created.
   *
   * @attribute
   */
  public readonly omniDashboardCreatedAt: string;

  /**
   * The principal that created the dashboard.
   *
   * @attribute
   */
  public readonly omniDashboardCreatedBy: string;

  /**
   * The time the dashboard was last updated.
   *
   * @attribute
   */
  public readonly omniDashboardUpdatedAt: string;

  /**
   * The space that contains the dashboard.
   *
   * Always set on a dashboard defined in the app.
   */
  public readonly space?: ISpaceRef;

  private readonly spaceId: string;
  private readonly resource: CfnOmniDashboard;

  constructor(scope: Construct, id: string, props: OmniDashboardProps) {
    super(scope, id, { physicalName: props.omniDashboardName });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    this.space = props.space;
    this.spaceId = spaceIdFromRef(props.space);

    this.resource = new CfnOmniDashboard(this, 'Resource', {
      spaceId: this.spaceId,
      name: props.omniDashboardName,
      body: props.body.bind(this).json,
      description: props.description,
      tags: props.tags ? Object.entries(props.tags).map(([key, value]) => ({ key, value })) : undefined,
    });

    this.omniDashboardArn = this.resource.attrArn;
    this.omniDashboardId = this.resource.attrDashboardId;
    this.omniDashboardCreatedAt = this.resource.attrCreatedAt;
    this.omniDashboardCreatedBy = this.resource.attrCreatedBy;
    this.omniDashboardUpdatedAt = this.resource.attrUpdatedAt;
  }

  public get omniDashboardRef(): OmniDashboardReference {
    return {
      spaceId: this.spaceId,
      dashboardId: this.omniDashboardId,
      omniDashboardArn: this.omniDashboardArn,
    };
  }
}

/**
 * A dashboard defined outside the app, whose timestamps and creator are not known.
 */
abstract class OmniDashboardImport extends cdk.Resource implements IOmniDashboard {
  public abstract readonly omniDashboardArn: string;
  public abstract readonly omniDashboardId: string;
  public abstract readonly space?: ISpaceRef;
  public abstract readonly omniDashboardRef: OmniDashboardReference;

  public get omniDashboardCreatedAt(): string {
    return unknownAttribute(this, 'omniDashboardCreatedAt');
  }

  public get omniDashboardCreatedBy(): string {
    return unknownAttribute(this, 'omniDashboardCreatedBy');
  }

  public get omniDashboardUpdatedAt(): string {
    return unknownAttribute(this, 'omniDashboardUpdatedAt');
  }
}

function unknownAttribute(scope: Construct, attribute: string): never {
  throw new cdk.ValidationError(lit`OmniDashboardAttributeUnknown`,
    `${attribute} is not known for a referenced dashboard`, scope);
}

function parseOmniDashboardId(scope: Construct, omniDashboardArn: string): string {
  const arn = cdk.Arn.split(omniDashboardArn, cdk.ArnFormat.SLASH_RESOURCE_NAME);
  if (cdk.Token.isUnresolved(omniDashboardArn)) {
    return arn.resourceName!;
  }
  if (arn.service !== 'cloudwatch' || arn.resource !== 'omni-dashboard' || !arn.resourceName) {
    throw new cdk.ValidationError(
      lit`InvalidOmniDashboardArn`,
      `expected a dashboard ARN in the format "arn:<partition>:cloudwatch:<region>:<account>:omni-dashboard/<dashboard-id>", got ${JSON.stringify(omniDashboardArn)}`,
      scope,
    );
  }
  return arn.resourceName;
}
