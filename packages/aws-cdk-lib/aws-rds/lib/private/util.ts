import type { Construct } from 'constructs';
import type * as ec2 from '../../../aws-ec2';
import * as iam from '../../../aws-iam';
import type * as s3 from '../../../aws-s3';
import { RemovalPolicy, Token } from '../../../core';
import { ValidationError } from '../../../core/lib/errors';
import { lit } from '../../../core/lib/private/literal-string';
import { DatabaseSecret } from '../database-secret';
import type { IEngine } from '../engine';
import type { CommonRotationUserOptions } from '../props';
import { Credentials, SnapshotCredentials } from '../props';

/**
 * The default set of characters we exclude from generated passwords for database users.
 * It's a combination of characters that have a tendency to cause problems in shell scripts,
 * some engine-specific characters (for example, Oracle doesn't like `'@'` in its passwords),
 * and some that trip up other services, like DMS.
 *
 * This constant is private to the RDS module.
 */
export const DEFAULT_PASSWORD_EXCLUDE_CHARS = " %+~`#$&*()|[]{}:;<>?!'/@\"\\";

/** Common base of `DatabaseInstanceProps` and `DatabaseClusterBaseProps` that has only the S3 props */
export interface DatabaseS3ImportExportProps {
  readonly s3ImportRole?: iam.IRole;
  readonly s3ImportBuckets?: s3.IBucket[];
  readonly s3ExportRole?: iam.IRole;
  readonly s3ExportBuckets?: s3.IBucket[];
}

/**
 * Validates the S3 import/export props and returns the import/export roles, if any.
 * If `combineRoles` is true, will reuse the import role for export (or vice versa) if possible.
 *
 * Notably, `combineRoles` is set to true for instances, but false for clusters.
 * This is because the `combineRoles` functionality is most applicable to instances and didn't exist
 * for the initial clusters implementation. To maintain backwards compatibility, it is set to false for clusters.
 */
export function setupS3ImportExport(
  scope: Construct,
  props: DatabaseS3ImportExportProps,
  combineRoles: boolean): { s3ImportRole?: iam.IRole; s3ExportRole?: iam.IRole } {
  let s3ImportRole = props.s3ImportRole;
  let s3ExportRole = props.s3ExportRole;

  if (props.s3ImportBuckets && props.s3ImportBuckets.length > 0) {
    if (props.s3ImportRole) {
      throw new ValidationError(lit`OneImportRoleImportBuckets`, 'Only one of s3ImportRole or s3ImportBuckets must be specified, not both.', scope);
    }

    s3ImportRole = (combineRoles && s3ExportRole) ? s3ExportRole : new iam.Role(scope, 'S3ImportRole', {
      assumedBy: new iam.ServicePrincipal('rds.amazonaws.com'),
    });
    for (const bucket of props.s3ImportBuckets) {
      bucket.grantRead(s3ImportRole);
    }
  }

  if (props.s3ExportBuckets && props.s3ExportBuckets.length > 0) {
    if (props.s3ExportRole) {
      throw new ValidationError(lit`OneExportRoleExportBuckets`, 'Only one of s3ExportRole or s3ExportBuckets must be specified, not both.', scope);
    }

    s3ExportRole = (combineRoles && s3ImportRole) ? s3ImportRole : new iam.Role(scope, 'S3ExportRole', {
      assumedBy: new iam.ServicePrincipal('rds.amazonaws.com'),
    });
    for (const bucket of props.s3ExportBuckets) {
      bucket.grantReadWrite(s3ExportRole);
    }
  }

  return { s3ImportRole, s3ExportRole };
}

export function engineDescription(engine: IEngine) {
  return engine.engineType + (engine.engineVersion?.fullVersion ? `-${engine.engineVersion.fullVersion}` : '');
}

/**
 * By default, deletion protection is disabled.
 * Enable if explicitly provided or if the RemovalPolicy has been set to RETAIN
 */
export function defaultDeletionProtection(deletionProtection?: boolean, removalPolicy?: RemovalPolicy): boolean | undefined {
  return deletionProtection ?? (removalPolicy === RemovalPolicy.RETAIN ? true : undefined);
}

/**
 * Validates that credentials used with manageMasterUserPassword don't include unsupported properties.
 * When RDS manages the master password, only 'username' and 'encryptionKey' are allowed.
 */
export function validateManagedPasswordCredentials(scope: Construct, credentials?: Credentials): void {
  const unsupportedProps = [
    credentials?.excludeCharacters && 'excludeCharacters',
    credentials?.password && 'password',
    credentials?.replicaRegions && 'replicaRegions',
    credentials?.secret && 'secret',
    credentials?.secretName && 'secretName',
    credentials?.usernameAsString && 'usernameAsString',
  ].filter(Boolean);

  if (unsupportedProps.length > 0) {
    throw new ValidationError(
      lit`ManagedPasswordUnsupportedCredentialProperties`,
      'When manageMasterUserPassword is enabled, only \'username\' and \'encryptionKey\' are allowed in credentials. ' +
      `Found unsupported properties: ${unsupportedProps.join(', ')}.`,
      scope,
    );
  }
}

/**
 * Validates that snapshot credentials used with manageMasterUserPassword don't include unsupported properties.
 * When RDS manages the master password, only 'username' and 'encryptionKey' are allowed.
 */
export function validateManagedPasswordSnapshotCredentials(scope: Construct, snapshotCredentials?: SnapshotCredentials): void {
  const unsupportedProps = [
    snapshotCredentials?.excludeCharacters && 'excludeCharacters',
    snapshotCredentials?.generatePassword && 'generatePassword',
    snapshotCredentials?.password && 'password',
    snapshotCredentials?.replaceOnPasswordCriteriaChanges && 'replaceOnPasswordCriteriaChanges',
    snapshotCredentials?.replicaRegions && 'replicaRegions',
    snapshotCredentials?.secret && 'secret',
  ].filter(Boolean);

  if (unsupportedProps.length > 0) {
    throw new ValidationError(
      lit`ManagedPasswordUnsupportedSnapshotCredentialProperties`,
      'When manageMasterUserPassword is enabled, only \'username\' and \'encryptionKey\' are allowed in snapshotCredentials. ' +
      `Found unsupported properties: ${unsupportedProps.join(', ')}.`,
      scope,
    );
  }
}

/**
 * Validates the database name (the `defaultDatabaseName`/`databaseName` create-only property)
 * at synthesis time so that a definitively-invalid name fails fast with a descriptive error,
 * instead of synthesizing successfully and then failing late at deploy time with the opaque
 * RDS API error "DatabaseName must begin with a letter and contain only alphanumeric characters".
 *
 * NOTE: RDS DatabaseName rules DIFFER BY ENGINE (for example, PostgreSQL-family engines also
 * allow underscores, and engines apply different length caps and reserved-word rules). To avoid
 * false-positive rejections of names that are valid for some engines, this validator deliberately
 * enforces ONLY the character/first-letter rule that RDS applies uniformly across engines (the
 * rule that produced the reported opaque failure): the name must begin with a letter and contain
 * only alphanumeric characters, plus underscores for PostgreSQL-family engines. It intentionally
 * does NOT enforce engine-specific length or reserved-word rules. When the engine is unknown or
 * undefined, the strict alphanumeric-only rule is applied as the safe common denominator.
 *
 * The name is never sanitized or mutated - silent mutation of a database name is dangerous, so an
 * invalid name is rejected outright rather than "fixed".
 */
export function validateDatabaseName(scope: Construct, databaseName: string | undefined, engineType?: string): void {
  if (databaseName === undefined) {
    return;
  }
  // Token-safe: the resolved value is unknown at synth time, so we cannot inspect it.
  if (Token.isUnresolved(databaseName)) {
    return;
  }

  // PostgreSQL-family engines ('postgres' and 'aurora-postgresql*') additionally allow underscores.
  const isPostgresFamily = engineType === 'postgres' || (engineType?.startsWith('aurora-postgresql') ?? false);

  const pattern = isPostgresFamily ? /^[A-Za-z][A-Za-z0-9_]*$/ : /^[A-Za-z][A-Za-z0-9]*$/;

  if (!pattern.test(databaseName)) {
    const allowedChars = isPostgresFamily ? 'alphanumeric characters, or underscores' : 'alphanumeric characters';
    throw new ValidationError(
      lit`InvalidDatabaseName`,
      `database name ${JSON.stringify(databaseName)} is invalid. the database name must begin with a letter and contain only ${allowedChars}`,
      scope,
    );
  }
}

/**
 * Renders the credentials for an instance or cluster
 */
export function renderCredentials(scope: Construct, engine: IEngine, credentials?: Credentials): Credentials {
  let renderedCredentials = credentials ?? Credentials.fromUsername(engine.defaultUsername ?? 'admin'); // For backwards compatibilty

  if (!renderedCredentials.secret && !renderedCredentials.password) {
    renderedCredentials = Credentials.fromSecret(
      new DatabaseSecret(scope, 'Secret', {
        username: renderedCredentials.username,
        secretName: renderedCredentials.secretName,
        encryptionKey: renderedCredentials.encryptionKey,
        excludeCharacters: renderedCredentials.excludeCharacters,
        // if username must be referenced as a string we can safely replace the
        // secret when customization options are changed without risking a replacement
        replaceOnPasswordCriteriaChanges: credentials?.usernameAsString,
        replicaRegions: renderedCredentials.replicaRegions,
      }),
      // pass username if it must be referenced as a string
      credentials?.usernameAsString ? renderedCredentials.username : undefined,
    );
  }

  return renderedCredentials;
}

/**
 * Renders the credentials for an instance or cluster using provided snapshot credentials
 */
export function renderSnapshotCredentials(scope: Construct, credentials?: SnapshotCredentials) {
  let renderedCredentials = credentials;

  let secret = renderedCredentials?.secret;
  if (!secret && renderedCredentials?.generatePassword) {
    if (!renderedCredentials.username) {
      throw new ValidationError(lit`MustBeSpecifiedTrue`, '`snapshotCredentials` `username` must be specified when `generatePassword` is set to true', scope);
    }

    renderedCredentials = SnapshotCredentials.fromSecret(
      new DatabaseSecret(scope, 'SnapshotSecret', {
        username: renderedCredentials.username,
        encryptionKey: renderedCredentials.encryptionKey,
        excludeCharacters: renderedCredentials.excludeCharacters,
        replaceOnPasswordCriteriaChanges: renderedCredentials.replaceOnPasswordCriteriaChanges,
        replicaRegions: renderedCredentials.replicaRegions,
      }),
    );
  }

  return renderedCredentials;
}

/**
 * The RemovalPolicy that should be applied to a "helper" resource, if the base resource has the given removal policy
 *
 * - For Clusters, this determines the RemovalPolicy for Instances/SubnetGroups.
 * - For Instances, this determines the RemovalPolicy for SubnetGroups.
 *
 * If the basePolicy is:
 *
 *  DESTROY or SNAPSHOT `->` DESTROY (snapshot is good enough to recreate)
 *  RETAIN              `->` RETAIN  (anything else will lose data or fail to deploy)
 *  (undefined)         `->` DESTROY (base policy is assumed to be SNAPSHOT)
 */
export function helperRemovalPolicy(basePolicy?: RemovalPolicy): RemovalPolicy {
  return basePolicy === RemovalPolicy.RETAIN
    ? RemovalPolicy.RETAIN
    : RemovalPolicy.DESTROY;
}

/**
 * Return a given value unless it's the same as another value
 */
export function renderUnless<A>(value: A, suppressValue: A): A | undefined {
  return value === suppressValue ? undefined : value;
}

/**
 * Applies defaults for rotation options
 */
export function applyDefaultRotationOptions(options: CommonRotationUserOptions, defaultvpcSubnets?: ec2.SubnetSelection): CommonRotationUserOptions {
  return {
    excludeCharacters: DEFAULT_PASSWORD_EXCLUDE_CHARS,
    vpcSubnets: defaultvpcSubnets,
    ...options,
  };
}
