import { Construct } from 'constructs';
import type { AlertNotificationRule } from './alert-target';
import type { AlertReference, IAccessProfileRef, IAlertRef, ISpaceRef } from './cloudwatch.generated';
import { CfnAlert } from './cloudwatch.generated';
import type { AlertRule } from './omni-alert-rule';
import { tracksAlertGrants } from './private/access-profile-grants';
import { spaceIdFromRef } from './private/omni-ids';
import * as cdk from '../../core';
import type { IArrayBox } from '../../core/lib/helpers-internal';
import { Box, lit, noBoxStackTraces } from '../../core/lib/helpers-internal';
import { addConstructMetadata, MethodMetadata } from '../../core/lib/metadata-resource';
import { propertyInjectable } from '../../core/lib/prop-injectable';

/**
 * A CloudWatch Omni alert.
 */
export interface IAlert extends cdk.IResource, IAlertRef {
  /**
   * The ARN of the alert.
   *
   * @attribute
   */
  readonly alertArn: string;

  /**
   * The ID of the alert, 32 lowercase hexadecimal characters.
   *
   * @attribute
   */
  readonly alertId: string;

  /**
   * The ID of the account that owns the alert.
   *
   * @attribute
   */
  readonly alertAccountId: string;

  /**
   * The time the alert was created.
   *
   * Throws for a referenced alert.
   *
   * @attribute
   */
  readonly alertCreatedAt: string;

  /**
   * The time the alert was last updated.
   *
   * Throws for a referenced alert.
   *
   * @attribute
   */
  readonly alertUpdatedAt: string;

  /**
   * The space that the alert belongs to.
   *
   * Undefined for an alert referenced by ARN.
   */
  readonly space?: ISpaceRef;
}

/**
 * Options for a CloudWatch Omni alert in a space.
 */
export interface AlertOptions {
  /**
   * The name of the alert, 1 to 256 letters, digits and the characters `_.@~()-`.
   *
   * Not unique within a space. Updatable in place.
   */
  readonly alertName: string;

  /**
   * The access profile that the alert runs as, in the same space.
   *
   * Alerts and the identity that deploys the alert must be allowed to assume the profile. The
   * profile needs read access to the data that the query references when the alert is evaluated;
   * the service does not check this when it creates or updates the alert. The alert depends on the
   * profile and on the access grants in the profile's stack that name the profile; see the `Alert`
   * class for the exceptions.
   *
   * Updatable in place.
   */
  readonly profile: IAccessProfileRef;

  /**
   * What the alert evaluates.
   */
  readonly rule: AlertRule;

  /**
   * A description of the alert, up to 1,024 characters.
   *
   * @default - no description
   */
  readonly description?: string;

  /**
   * Up to 5 notification rules in total, with those added by `addNotification()`.
   *
   * @default - no notification rules, so the alert sends no notifications
   */
  readonly notificationRules?: AlertNotificationRule[];

  /**
   * Whether the alert sends notifications. The alert evaluates and records its state either way.
   *
   * @default true
   */
  readonly notificationsEnabled?: boolean;

  /**
   * Tags for the alert. Updatable in place.
   *
   * @default - no tags
   */
  readonly tags?: { [key: string]: string };
}

/**
 * Properties for a CloudWatch Omni alert.
 */
export interface AlertProps extends AlertOptions {
  /**
   * The space that the alert belongs to.
   *
   * Create-only. A change to it replaces the alert.
   */
  readonly space: ISpaceRef;
}

/**
 * Attributes for referencing an existing alert.
 */
export interface AlertAttributes {
  /**
   * The space that the alert belongs to.
   */
  readonly space: ISpaceRef;

  /**
   * The ID of the alert, 32 lowercase hexadecimal characters.
   */
  readonly alertId: string;
}

/**
 * A CloudWatch Omni alert: a query that a space evaluates on a schedule, as an access profile.
 *
 * When it creates or updates an alert, the service checks that alerts can assume the profile, that
 * the identity deploying the alert can assume the profile, and that the profile can invoke the
 * integrations the alert notifies. It does not check that the profile can read the data that the
 * query references: without that access the alert is created, then fails or reports `NODATA` when it
 * is evaluated. The alert depends on the profile and, for an `AccessProfile` or a profile referenced with
 * `AccessProfile.fromAccessProfileAttributes()` in the alert's stack, on the access grants in the profile's
 * stack that name the profile, as its principal or through `AccessGrantPermission.assumeAccessProfile()`,
 * except grants on alert resources. Add any other dependency with `alert.node.addDependency()`.
 *
 * @resource AWS::CloudWatch::Alert
 */
@propertyInjectable
@noBoxStackTraces
export class Alert extends cdk.Resource implements IAlert {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-cloudwatch.Alert';

  /**
   * Reference an existing alert by its ARN.
   *
   * The ARN does not carry the ID of the alert's space, so the space of an alert referenced this
   * way is not known, and reading its `alertRef` throws.
   *
   * @param scope - The parent creating construct (usually `this`)
   * @param id - The construct's name
   * @param alertArn - The ARN of the alert
   */
  public static fromAlertArn(scope: Construct, id: string, alertArn: string): IAlert {
    const arn = cdk.Arn.split(alertArn, cdk.ArnFormat.SLASH_RESOURCE_NAME);
    if (!cdk.Token.isUnresolved(alertArn) && (arn.service !== 'cloudwatch' || arn.resource !== 'alert' || !arn.resourceName)) {
      throw new cdk.ValidationError(
        lit`InvalidAlertArn`,
        `expected an alert ARN in the format "arn:<partition>:cloudwatch:<region>:<account>:alert/<alert-id>", got ${JSON.stringify(alertArn)}`,
        scope,
      );
    }
    class Import extends cdk.Resource implements IAlert {
      public readonly alertArn = alertArn;
      public readonly alertId = arn.resourceName!;
      public readonly alertAccountId = arn.account!;
      public readonly space = undefined;

      public get alertRef(): AlertReference {
        throw new cdk.ValidationError(lit`AlertSpaceUnknown`,
          `the space of alert ${JSON.stringify(alertArn)} is not known; reference it with Alert.fromAlertAttributes() instead`,
          this);
      }

      public get alertCreatedAt(): string {
        return unknownAttribute(this, 'alertCreatedAt');
      }

      public get alertUpdatedAt(): string {
        return unknownAttribute(this, 'alertUpdatedAt');
      }
    }
    return new Import(scope, id, { environmentFromArn: alertArn });
  }

  /**
   * Reference an existing alert by its space and ID.
   *
   * @param scope - The parent creating construct (usually `this`)
   * @param id - The construct's name
   * @param attrs - The attributes of the alert
   */
  public static fromAlertAttributes(scope: Construct, id: string, attrs: AlertAttributes): IAlert {
    const spaceEnv = attrs.space.env;
    const alertArn = cdk.Arn.format({
      service: 'cloudwatch',
      account: spaceEnv.account,
      region: spaceEnv.region,
      resource: 'alert',
      resourceName: attrs.alertId,
      arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME,
    }, cdk.Stack.of(scope));
    class Import extends cdk.Resource implements IAlert {
      public readonly alertArn = alertArn;
      public readonly alertId = attrs.alertId;
      public readonly alertAccountId = spaceEnv.account;
      public readonly space = attrs.space;
      public readonly alertRef = {
        spaceId: spaceIdFromRef(attrs.space),
        alertId: attrs.alertId,
        alertArn,
      };

      public get alertCreatedAt(): string {
        return unknownAttribute(this, 'alertCreatedAt');
      }

      public get alertUpdatedAt(): string {
        return unknownAttribute(this, 'alertUpdatedAt');
      }
    }
    return new Import(scope, id, { account: spaceEnv.account, region: spaceEnv.region });
  }

  /**
   * The ARN of the alert.
   *
   * @attribute
   */
  public readonly alertArn: string;

  /**
   * The ID of the alert.
   *
   * @attribute
   */
  public readonly alertId: string;

  /**
   * The ID of the account that owns the alert.
   *
   * @attribute
   */
  public readonly alertAccountId: string;

  /**
   * The time the alert was created.
   *
   * @attribute
   */
  public readonly alertCreatedAt: string;

  /**
   * The time the alert was last updated.
   *
   * @attribute
   */
  public readonly alertUpdatedAt: string;

  /**
   * The space that the alert belongs to.
   *
   * Always set on an alert defined in the app.
   */
  public readonly space?: ISpaceRef;

  /**
   * The access profile that the alert runs as.
   */
  public readonly profile: IAccessProfileRef;

  private readonly spaceId: string;
  private readonly resource: CfnAlert;
  private readonly notificationRules: IArrayBox<CfnAlert.NotificationRuleProperty> = Box.fromArray([]);

  constructor(scope: Construct, id: string, props: AlertProps) {
    super(scope, id, { physicalName: props.alertName });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    this.space = props.space;
    this.profile = props.profile;
    this.spaceId = spaceIdFromRef(props.space);
    this.resource = new CfnAlert(this, 'Resource', {
      spaceId: this.spaceId,
      name: props.alertName,
      profileId: props.profile.accessProfileRef.profileId,
      rule: props.rule._render(this),
      description: props.description,
      notificationRules: this.notificationRules,
      notificationsEnabled: props.notificationsEnabled,
      tags: props.tags ? Object.entries(props.tags).map(([key, value]) => ({ key, value })) : undefined,
    });

    // The rules from the prop take the same path as rules added later, so each target is bound once.
    for (const rule of props.notificationRules ?? []) {
      this.addNotification(rule);
    }

    // The profile's resource only: a dependency on the construct would also cover the grants under it.
    const profileResource = !Construct.isConstruct(props.profile) ? undefined
      : cdk.CfnResource.isCfnResource(props.profile) ? props.profile : props.profile.node.defaultChild;
    if (profileResource) {
      this.node.addDependency(profileResource);
    }
    // The service checks at create time that the alert may use its profile, so the alert waits for the profile's
    // grants. The group is read at synthesis, so grants defined after the alert count too. A referenced profile in
    // another stack is left out: the alert's stack does not depend on that stack, which may depend on the alert's.
    if (tracksAlertGrants(props.profile) && (profileResource || cdk.Stack.of(props.profile) === cdk.Stack.of(this))) {
      this.node.addDependency(props.profile._alertGrants);
    }

    this.alertArn = this.resource.attrArn;
    this.alertId = this.resource.attrAlertId;
    this.alertAccountId = this.resource.attrAccountId;
    this.alertCreatedAt = this.resource.attrCreatedAt;
    this.alertUpdatedAt = this.resource.attrUpdatedAt;
  }

  public get alertRef(): AlertReference {
    return {
      spaceId: this.spaceId,
      alertId: this.alertId,
      alertArn: this.alertArn,
    };
  }

  /**
   * Add a notification rule.
   *
   * An alert has at most 5 notification rules in total, with those in `notificationRules`.
   *
   * @param rule - when and where the notification goes
   */
  @MethodMetadata()
  public addNotification(rule: AlertNotificationRule): void {
    const config = rule.target.bind(this, this);
    const states = rule.states ?? [];
    this.notificationRules.push({
      trigger: { stateValues: states.length > 0 ? states.map(state => state.value) : undefined },
      target: { type: config.type.value, arn: config.arn, metadata: config.metadata },
    });
  }
}

function unknownAttribute(scope: Construct, attribute: string): never {
  throw new cdk.ValidationError(lit`AlertAttributeUnknown`,
    `${attribute} is not known for a referenced alert`, scope);
}
