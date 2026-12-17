import type * as kms from 'aws-cdk-lib/aws-kms';
import type * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as cdk from 'aws-cdk-lib/core';
import { lit } from 'aws-cdk-lib/core/lib/helpers-internal';
import type { IConstruct } from 'constructs';
import { Construct } from 'constructs';
import type { ICluster } from './cluster';
import type { DatabaseOptions } from './database-options';
import { DatabaseSecret } from './database-secret';
import { DatabaseQuery } from './private/database-query';
import { HandlerName } from './private/database-query-provider/handler-name';
import { isPublicGrantee } from './private/database-query-provider/validate';
import type { UserHandlerProps } from './private/handler-props';
import { UserTablePrivileges } from './private/privileges';
import type { ITable, TableAction } from './table';

/** Characters the Redshift documentation excludes from clear-text passwords, except the backslash, which Redshift was observed to accept once `quoteLiteral` escapes it. */
const DISALLOWED_PASSWORD_CHARACTERS = ["'", '"', '/', '@'];

/**
 * Properties for configuring a Redshift user.
 */
export interface UserProps extends DatabaseOptions {
  /**
   * The name of the user.
   *
   * For valid values, see: https://docs.aws.amazon.com/redshift/latest/dg/r_names.html
   *
   * @default - a name is generated
   */
  readonly username?: string;

  /**
   * KMS key to encrypt the generated secret.
   *
   * @default - the default AWS managed key is used
   */
  readonly encryptionKey?: kms.IKey;

  /**
   * Characters to not include in the generated password.
   *
   * @default '"`@/\\\` \''
   */
  readonly excludeCharacters?: string;

  /**
   * The policy to apply when this resource is removed from the application.
   *
   * @default cdk.RemovalPolicy.Destroy
   */
  readonly removalPolicy?: cdk.RemovalPolicy;
}

/**
 * Represents a user in a Redshift database.
 */
export interface IUser extends IConstruct {
  /**
   * The name of the user.
   */
  readonly username: string;

  /**
   * The password of the user.
   */
  readonly password: cdk.SecretValue;

  /**
   * The cluster where the table is located.
   */
  readonly cluster: ICluster;

  /**
   * The name of the database where the table is located.
   */
  readonly databaseName: string;

  /**
   * Grant this user privilege to access a table.
   */
  addTablePrivileges(table: ITable, ...actions: TableAction[]): void;
}

/**
 * A full specification of a Redshift user that can be used to import it fluently into the CDK application.
 */
export interface UserAttributes extends DatabaseOptions {
  /**
   * The name of the user.
   */
  readonly username: string;

  /**
   * The password of the user.
   *
   * Do not put passwords in CDK code directly.
   */
  readonly password: cdk.SecretValue;
}

function validateUsername(username: string, scope: IConstruct): void {
  if (isPublicGrantee(username)) {
    throw new cdk.ValidationError(
      lit`PublicUserNameNotAllowed`,
      `user name cannot be PUBLIC: it names a pseudo-role rather than a user; found ${JSON.stringify(username)}`,
      scope,
    );
  }
}

abstract class UserBase extends Construct implements IUser {
  abstract readonly username: string;
  abstract readonly password: cdk.SecretValue;
  abstract readonly cluster: ICluster;
  abstract readonly databaseName: string;

  /**
   * The tables that user will have access to
   */
  private privileges?: UserTablePrivileges;

  protected abstract readonly databaseProps: DatabaseOptions;

  addTablePrivileges(table: ITable, ...actions: TableAction[]): void {
    if (!this.privileges) {
      validateUsername(this.username, this);
      this.privileges = new UserTablePrivileges(this, 'TablePrivileges', {
        ...this.databaseProps,
        user: this,
      });

      // The privilege should be granted or revoked when the table exists.
      this.privileges.node.addDependency(table);
    }

    this.privileges.addPrivileges(table, ...actions);
  }
}

/**
 * A user in a Redshift cluster.
 */
export class User extends UserBase {
  /**
   * Specify a Redshift user using credentials that already exist.
   */
  static fromUserAttributes(scope: Construct, id: string, attrs: UserAttributes): IUser {
    return new class extends UserBase {
      readonly username = attrs.username;
      readonly password = attrs.password;
      readonly cluster = attrs.cluster;
      readonly databaseName = attrs.databaseName;
      protected readonly databaseProps = attrs;
    }(scope, id);
  }

  readonly username: string;
  readonly password: cdk.SecretValue;
  readonly cluster: ICluster;
  readonly databaseName: string;
  protected databaseProps: DatabaseOptions;

  /**
   * The Secrets Manager secret of the user.
   * @attribute
   */
  public readonly secret: secretsmanager.ISecret;

  private resource: DatabaseQuery<UserHandlerProps>;

  constructor(scope: Construct, id: string, props: UserProps) {
    super(scope, id);

    if (props.excludeCharacters !== undefined && !cdk.Token.isUnresolved(props.excludeCharacters)) {
      const missing = DISALLOWED_PASSWORD_CHARACTERS.filter(character => !props.excludeCharacters!.includes(character));
      if (missing.length > 0) {
        cdk.Annotations.of(this).addWarningV2('@aws-cdk/aws-redshift-alpha:excludeCharactersIncomplete',
          `The Redshift documentation does not allow ${JSON.stringify(DISALLOWED_PASSWORD_CHARACTERS.join(''))} in a clear-text password, and excludeCharacters does not include ${JSON.stringify(missing.join(''))}. ` +
          'For a new user, add the missing characters to excludeCharacters. On an existing user, changing excludeCharacters gives the secret a new password, ' +
          'which must then also be set on the database user.');
      }
    }

    this.databaseProps = props;
    this.cluster = props.cluster;
    this.databaseName = props.databaseName;

    const username = props.username ?? cdk.Names.uniqueId(this).toLowerCase();
    validateUsername(username, this);

    const secret = new DatabaseSecret(this, 'Secret', {
      username,
      encryptionKey: props.encryptionKey,
      excludeCharacters: props.excludeCharacters,
    });
    const attachedSecret = secret.attach(props.cluster);
    this.password = attachedSecret.secretValueFromJson('password');

    this.resource = new DatabaseQuery<UserHandlerProps>(this, 'Resource', {
      ...this.databaseProps,
      handler: HandlerName.User,
      properties: {
        username,
        passwordSecretArn: attachedSecret.secretArn,
      },
    });
    attachedSecret.grantRead(this.resource);

    this.username = this.resource.getAttString('username');
    this.secret = secret;
  }

  /**
   * Apply the given removal policy to this resource
   *
   * The Removal Policy controls what happens to this resource when it stops
   * being managed by CloudFormation, either because you've removed it from the
   * CDK application or because you've made a change that requires the resource
   * to be replaced.
   *
   * The resource can be destroyed (`RemovalPolicy.DESTROY`), or left in your AWS
   * account for data recovery and cleanup later (`RemovalPolicy.RETAIN`).
   *
   * This resource is destroyed by default.
   */
  public applyRemovalPolicy(policy: cdk.RemovalPolicy): void {
    this.resource.applyRemovalPolicy(policy);
  }
}
