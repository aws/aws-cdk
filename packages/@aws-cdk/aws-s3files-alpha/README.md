# Amazon S3 Files Construct Library

<!--BEGIN STABILITY BANNER-->

---

![cdk-constructs: Experimental](https://img.shields.io/badge/cdk--constructs-experimental-important.svg?style=for-the-badge)

> The APIs of higher level constructs in this module are experimental and under active development.
> They are subject to non-backward compatible changes or removal in any future version. These are
> not subject to the [Semantic Versioning](https://semver.org/) model and breaking changes will be
> announced in the release notes. This means that while you may use them, you may need to update
> your source code when upgrading to a newer version of this package.

---

<!--END STABILITY BANNER-->

[Amazon S3 Files](https://docs.aws.amazon.com/AmazonS3/latest/userguide/s3-files.html)
allows customers to access data in existing S3 general purpose buckets
as a POSIX-compliant file system using NFSv4. Data is lazily imported
from S3 when read through the file system, and modified files are
automatically exported back to the bucket after a short idle period.

## File System

> S3 Files requires [S3 Versioning](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html)
> to be enabled on the backing bucket. Deployment will fail if the bucket does
> not have versioning enabled, so make sure to create the bucket with
> `versioned: true`.

Create a File System backed by an S3 Bucket:

```ts
declare const vpc: ec2.Vpc;

const bucket = new s3.Bucket(this, 'Bucket', { versioned: true });

const fileSystem = new s3files.FileSystem(this, 'MyFileSystem', {
  bucket,
  vpcConfiguration: {
    vpc,
    vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
  },
});
```

The construct automatically:

* Creates mount targets in the specified subnets
* Creates a security group for the mount targets. It starts with no inbound
  rules, so clients must be allowed in explicitly (2049 is only the default port
  `connections` uses)
* Creates an IAM role with S3 bucket/object permissions and
  EventBridge permissions for the S3 Files service
* Sets `AcceptBucketWarning: true` on the CFN resource by default
* Retains the file system when it is removed from the stack (`removalPolicy`
  defaults to `RemovalPolicy.RETAIN`). The service role it creates, and that
  role's policy, follow the same policy, so a retained file system keeps the
  role S3 Files needs to go on syncing it with the bucket. Set
  `removalPolicy: RemovalPolicy.DESTROY` to delete all three with the stack

Allow your clients to reach the mount targets:

```ts
declare const fileSystem: s3files.FileSystem;
declare const instance: ec2.Instance;

fileSystem.connections.allowDefaultPortFrom(instance);
```

`lambda.FileSystem.fromS3FilesAccessPoint` does this for you; everything else —
EC2, ECS, EKS — needs the rule above.

> **Note:** By default this construct sets `AcceptBucketWarning: true`, which
> accepts the warnings S3 Files raises about the bucket's configuration on your
> behalf — the `CreateFileSystem` API accepts any such warning, not only the
> documented one. That one is raised when the file system is scoped to a prefix
> holding so many objects (around 12 million) that renaming or moving a
> directory under it can take up to 4 hours, because S3 has no atomic rename and
> S3 Files writes and deletes one object per file. Data is imported on first
> access rather than up front, so this is about later rename and move costs, not
> a one-time import. Set `acceptBucketWarning: false` to leave the warning
> unacknowledged. Changing this value replaces the file system.

## Mounting from a Lambda function

Mount the file system through an access point. `fromS3FilesAccessPoint` opens
port 2049 from the function onto the mount target security groups and makes the
function wait for the mount targets, so neither needs wiring by hand:

> **Note:** That only covers security groups this app creates. The reflection
> matches each mount target group against a `CfnSecurityGroup` in the tree and
> silently skips any it cannot find, so a group from
> `ec2.SecurityGroup.fromSecurityGroupId()` gets no ingress rule. Synth and
> deploy still succeed, and the function then fails to reach the mount target,
> so open port 2049 yourself for imported groups.

```ts
declare const vpc: ec2.Vpc;
declare const fileSystem: s3files.FileSystem;

const accessPoint = fileSystem.addAccessPoint('AccessPoint', {
  path: '/lambda',
  createAcl: { ownerUid: '1000', ownerGid: '1000', permissions: '755' },
  posixUser: { uid: '1000', gid: '1000' },
});

const fn = new lambda.Function(this, 'Function', {
  runtime: lambda.Runtime.NODEJS_22_X,
  handler: 'index.handler',
  code: lambda.Code.fromInline('exports.handler = async () => {};'),
  vpc,
  filesystem: lambda.FileSystem.fromS3FilesAccessPoint(accessPoint, '/mnt/files'),
});
```

## Encryption

Encrypt the file system with a customer-managed KMS key:

```ts
declare const vpc: ec2.Vpc;
declare const bucket: s3.Bucket;
declare const key: kms.Key;

const fileSystem = new s3files.FileSystem(this, 'MyFileSystem', {
  bucket,
  vpcConfiguration: {
    vpc,
    vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
  },
  kmsKey: key,
});
```

`kmsKey` encrypts the file system itself. It is separate from the bucket's own
encryption: when the bucket construct exposes an `encryptionKey`, the
auto-created service role is also granted `kms:GenerateDataKey`, `kms:Encrypt`,
`kms:Decrypt`, `kms:ReEncryptFrom` and `kms:ReEncryptTo` on the *bucket's* key,
scoped with `kms:ViaService` and the `kms:EncryptionContext:aws:s3:arn`
condition so the grant covers only this bucket. Without those permissions, reads
through the file system fail with access denied.

> **Note:** The grant depends on the bucket construct knowing its key. A bucket
> created with `encryption: s3.BucketEncryption.KMS`, or imported through
> `s3.Bucket.fromBucketAttributes({ ..., encryptionKey })`, exposes it. A bucket
> imported with `s3.Bucket.fromBucketName()` or `fromBucketArn()` does not, so no
> KMS grant is added. If that bucket is SSE-KMS encrypted, either import it with
> its key or add the permissions yourself with
> `fileSystem.addToRolePolicy()`.

## Synchronization Configuration

Control how data is imported from S3 and when cached data expires:

```ts
declare const vpc: ec2.Vpc;
declare const bucket: s3.Bucket;

const fileSystem = new s3files.FileSystem(this, 'MyFileSystem', {
  bucket,
  vpcConfiguration: {
    vpc,
    vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
  },
  prefix: 'data/',
  synchronizationConfiguration: {
    importDataRules: [{
      // Each rule's prefix must start with the file system's prefix, and
      // exactly one rule must use that prefix itself.
      prefix: 'data/',
      sizeLessThan: Size.gibibytes(1),
      trigger: s3files.ImportDataRuleTrigger.ON_FILE_ACCESS,
    }],
    dataExpiration: Duration.days(30),
  },
});
```

## Granting Access

Use the grants facade to authorize principals for NFS client operations:

```ts
declare const fileSystem: s3files.FileSystem;
declare const lambdaFunction: lambda.Function;

fileSystem.grants.read(lambdaFunction);
fileSystem.grants.readWrite(lambdaFunction);
fileSystem.grants.rootAccess(lambdaFunction);
```

## Metrics

Use the metric methods to monitor the file system in CloudWatch:

```ts
declare const fileSystem: s3files.FileSystem;

// Convenience methods for common metrics
const readBytes = fileSystem.metricDataReadBytes();
const writeBytes = fileSystem.metricDataWriteBytes();

// Any metric by name, with custom options
const clientConnections = fileSystem.metric('ClientConnections', {
  period: Duration.minutes(5),
  statistic: 'Sum',
});

new cloudwatch.Alarm(this, 'HighReadBytes', {
  metric: readBytes,
  threshold: 1_000_000_000,
  evaluationPeriods: 3,
});
```

## File System Policy

An `Allow` in the file system policy grants access on its own, so name the
principals you intend to let in rather than using `iam.AnyPrincipal()`.

Add a resource policy to control NFS access:

```ts
declare const fileSystem: s3files.FileSystem;
declare const accessPoint: s3files.AccessPoint;

declare const role: iam.Role;

fileSystem.addToResourcePolicy(new iam.PolicyStatement({
  actions: ['s3files:ClientMount'],
  principals: [role],
  conditions: {
    StringEquals: {
      's3files:AccessPointArn': accessPoint.accessPointArn,
    },
  },
}));
```

## Access Points

An access point is an application-specific view into a file system:

```ts
declare const fileSystem: s3files.FileSystem;

const accessPoint = fileSystem.addAccessPoint('AccessPoint', {
  path: '/lambda',
  createAcl: {
    ownerUid: '1000',
    ownerGid: '1000',
    permissions: '755',
  },
  posixUser: {
    uid: '1000',
    gid: '1000',
  },
});
```

## Mount Targets

A mount target is created in each selected subnet. S3 Files allows only one
mount target per Availability Zone, so a selection with two subnets in the same
zone fails at synth with `DuplicateMountTargetAz`; set `onePerAz: true` in
`vpcSubnets` when the selection can return more than one subnet per zone. Pass
your own security groups, or add more later:

```ts
declare const vpc: ec2.Vpc;
declare const bucket: s3.Bucket;
declare const securityGroup: ec2.SecurityGroup;

const fileSystem = new s3files.FileSystem(this, 'MyFileSystem', {
  bucket,
  vpcConfiguration: {
    vpc,
    vpcSubnets: { subnets: [vpc.privateSubnets[0]] },
    securityGroups: [securityGroup],
  },
});

// Add a mount target in another Availability Zone.
fileSystem.addMountTarget('ExtraMountTarget', {
  subnet: vpc.privateSubnets[1],
});

// Attach another security group to the file system and its mount targets.
// `connections.addSecurityGroup()` updates only `connections`, so the mount
// targets would keep their original groups.
declare const extraSecurityGroup: ec2.SecurityGroup;
fileSystem.addSecurityGroup(extraSecurityGroup);
```

A mount target can also be created on its own, including for a file system this
app does not own. `securityGroups` is required there, since the service would
otherwise fall back to the VPC's default group:

```ts
declare const vpc: ec2.Vpc;
declare const securityGroup: ec2.SecurityGroup;

const imported = s3files.FileSystem.fromFileSystemArn(
  this, 'ImportedFs',
  'arn:aws:s3files:us-east-1:123456789012:file-system/fs-12345678',
);

new s3files.MountTarget(this, 'MountTarget', {
  fileSystem: imported,
  subnet: vpc.privateSubnets[0],
  securityGroups: [securityGroup],
});
```

## Importing Existing Resources

```ts
declare const securityGroup: ec2.SecurityGroup;

// By ARN. `connections` is unavailable, since no security group is known.
const byArn = s3files.FileSystem.fromFileSystemArn(
  this, 'ImportedByArn',
  'arn:aws:s3files:us-east-1:123456789012:file-system/fs-12345678',
);

// With a security group, so `connections` can control network access.
const fileSystem = s3files.FileSystem.fromFileSystemAttributes(
  this, 'ImportedFs', {
    fileSystemArn:
      'arn:aws:s3files:us-east-1:123456789012:file-system/fs-12345678',
    securityGroup,
  },
);

const mountTarget = s3files.MountTarget.fromMountTargetId(
  this, 'ImportedMt', 'fsmt-12345678',
);

// Import by ARN, or by ID together with the file system it belongs to.
const accessPoint = s3files.AccessPoint.fromAccessPointAttributes(
  this, 'ImportedAp', {
    accessPointArn:
      'arn:aws:s3files:us-east-1:123456789012:file-system/fs-12345678/access-point/fsap-12345678',
  },
);
```
