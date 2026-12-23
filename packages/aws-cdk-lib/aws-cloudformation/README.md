# AWS CloudFormation Construct Library


This module is part of the [AWS Cloud Development Kit](https://github.com/aws/aws-cdk) project.

## StackSets

The `StackSet` construct allows you to define [AWS CloudFormation StackSets](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/what-is-cfnstacksets.html).
A `StackSet` is a stack: the resources you define in it make up the template that the StackSet deploys
to the target accounts and regions. Like a `NestedStack`, it is defined within another stack, which
deploys the StackSet.

```ts
class MyStackSet extends StackSet {
  constructor(scope: Construct, id: string, props: StackSetProps) {
    super(scope, id, props);

    new iam.Role(this, 'MyRole', {
      assumedBy: new iam.ServicePrincipal('myservice.amazonaws.com'),
    });
  }
}

const app = new App();
const stack = new Stack(app, 'Admin');

new MyStackSet(stack, 'MyStackSet', {
  targets: [StackSetTarget.fromAccounts({
    regions: ['us-east-1'],
    accounts: ['111111111111'],
  })],
  // the template contains an IAM role
  capabilities: [CfnCapabilities.ANONYMOUS_IAM],
});
```

A `StackSet` has a couple of special requirements and behaviors compared to a `Stack`:

*Requirements*

- Must be defined within the scope of a `Stack` (directly, through other constructs, or in a `NestedStack`).
  That stack contains the `AWS::CloudFormation::StackSet` resource, its administration role (self managed
  only), and uploads the template and its file assets. They are created next to the StackSet, with its ID as a
  prefix (for example `MyStackSet.Resource`, which is also `stackSet.node.defaultChild`)
- If the template contains IAM resources, including the ones that constructs such as `lambda.Function`
  create, set `capabilities` (for example `CfnCapabilities.ANONYMOUS_IAM`). CDK doesn't add them for you,
  and CloudFormation fails the deployment with an `InsufficientCapabilities` error without them

*Behavior*

- The resources of a `StackSet` are deployed to every account and region it targets, so the StackSet is
  always environment agnostic, even if the stack that contains it has an environment: `stackSet.account`
  and `stackSet.region` resolve to the account and region of each stack instance (`AWS::AccountId` and
  `AWS::Region`). `stackSet.env` and `stackSet.stack` describe the `AWS::CloudFormation::StackSet`
  resource, which is deployed by the stack that contains the StackSet.
- The template is not deployed directly by CDK tooling, only as part of another stack's deployment
- Values from other stacks that the template references are passed to it as StackSet parameters, the
  same way a `NestedStack` gets values from its parent
- Other stacks can't reference the resources of a `StackSet`, because its template is deployed to many
  accounts and regions
- The `description` is the description of the StackSet resource. Set the description of its template
  with `stackSet.templateOptions.description`
- The `tags` of the StackSet are applied to the StackSet resource, which CloudFormation propagates to
  every stack instance and its resources. With the `@aws-cdk/core:explicitStackTags` feature flag,
  `Tags.of(stackSet).add(...)` tags the resources defined in the StackSet, but not the StackSet itself.
  Without the flag, it tags both. `Tags.of()` on the stack that contains the StackSet, or on the app,
  always tags the StackSet resource. A tag from `Tags.of()` takes precedence over `tags` when the keys
  are the same. Before you tag a StackSet, check the tag-based access control (ABAC), SCPs and tag
  policies of the target accounts, because the tags can grant or block access there. To keep a tag of
  the stack or the app off the targets, remove it with `Tags.of(stackSet).remove(key)`, which removes
  it from the resources defined in the StackSet and from `tags`, and with
  `Tags.of(stackSet.node.defaultChild!).remove(key)`, which removes it from the StackSet resource
- Each `StackSet` has its own template. To deploy the same template with different StackSet settings,
  instantiate the `StackSet` class twice

For example, the template of a StackSet can trust a role of the stack that contains it:

```ts
declare const stack: Stack;
const auditRole = new iam.Role(stack, 'AuditRole', {
  assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
});

const stackSet = new StackSet(stack, 'StackSet', {
  capabilities: [CfnCapabilities.ANONYMOUS_IAM],
});
new iam.Role(stackSet, 'AuditAccess', {
  // passed to the template as a StackSet parameter
  assumedBy: new iam.ArnPrincipal(auditRole.roleArn),
});
```

To deploy the same template twice, for example to organizational units with a service managed
StackSet and to the management account with a self managed StackSet:

```ts
class MyStackSet extends StackSet {
  constructor(scope: Construct, id: string, props: StackSetProps) {
    super(scope, id, props);
    new iam.Role(this, 'MyRole', { assumedBy: new iam.ServicePrincipal('myservice.amazonaws.com') });
  }
}

declare const stack: Stack;
new MyStackSet(stack, 'OrgStackSet', {
  deploymentType: DeploymentType.serviceManaged(),
  targets: [StackSetTarget.fromOrganizationalUnits({
    regions: ['us-east-1'],
    organizationalUnits: ['ou-1111-11111111'],
  })],
  capabilities: [CfnCapabilities.ANONYMOUS_IAM],
});
new MyStackSet(stack, 'ManagementStackSet', {
  targets: [StackSetTarget.fromAccounts({ regions: ['us-east-1'], accounts: ['111111111111'] })],
  capabilities: [CfnCapabilities.ANONYMOUS_IAM],
});
```

### Migrating from the cdklabs/cdk-stacksets package

The `StackSet` construct replaces the `StackSet` and `StackSetStack` constructs of the
[cdklabs/cdk-stacksets](https://github.com/cdklabs/cdk-stacksets) package. A StackSet moved from cdklabs/cdk-stacksets
gets a different logical ID, and in some cases a different default name, which makes CloudFormation
replace it and delete its stack instances.

To keep the logical IDs and the default names of the StackSets that you move from cdklabs/cdk-stacksets, enable
the `@aws-cdk/aws-cloudformation:useLegacyIdsForStackSetMigration` feature flag in the `cdk.json` file of
your app:

```json
{
  "context": {
    "@aws-cdk/aws-cloudformation:useLegacyIdsForStackSetMigration": true
  }
}
```

With the flag, a StackSet gets the logical IDs that cdklabs/cdk-stacksets gives for the StackSet resource, the admin role that it
creates and the role's default policy, and the same default `StackSetName`:

```ts
const app = new App({
  context: { '@aws-cdk/aws-cloudformation:useLegacyIdsForStackSetMigration': true },
});
const stack = new Stack(app, 'Stack');

new StackSet(stack, 'StackSet', {
  targets: [StackSetTarget.fromAccounts({ regions: ['us-east-1'], accounts: ['111111111111'] })],
});
```

The flag applies to every StackSet of the app, so enable it only in an app that has StackSets from
cdklabs/cdk-stacksets.

The flag sets the logical ID of the StackSet resource directly, so the stack that contains the StackSet
can't change it:

- If that stack overrides `allocateLogicalId()` to make its own logical IDs, the StackSet resource
  doesn't get one of them.
- If you call `renameLogicalId()` for the StackSet resource, synthesis fails with
  `Logical IDs were attempted to be renamed, but not found`.

In these cases, remove the `renameLogicalId()` call and set the logical ID that the StackSet resource is
deployed with yourself:

```ts
declare const stackSet: StackSet;

(stackSet.node.defaultChild as CfnResource).overrideLogicalId('MyStackSetLogicalId');
```

### Defining the template of a StackSet

StackSets allow you to deploy a single CloudFormation template across multiple AWS accounts and regions.

There are two ways to provide the template of a `StackSet`:

1. Add resources to a `StackSet`, the same way you add resources to a `Stack`:

   ```ts
   class MyStackSet extends StackSet {
     constructor(scope: Construct, id: string, props: StackSetProps) {
       super(scope, id, props);

       new iam.Role(this, 'MyRole', {
         assumedBy: new iam.ServicePrincipal('myservice.amazonaws.com'),
       });
     }
   }
   ```

2. To use an existing CloudFormation template, pass it with `StackSetTemplate`. You can't combine the
   two: when you pass a `template`, don't define resources in the `StackSet`.
   - `StackSetTemplate.fromUrl(url)` uses a template that is already stored in Amazon S3.
   - `StackSetTemplate.fromAsset(path)` uses a local template file, which is uploaded as an asset of the
     stack that contains the StackSet.

   ```ts
   declare const stack: Stack;

   new StackSet(stack, 'FromAsset', {
     template: StackSetTemplate.fromAsset(path.join(__dirname, 'template.json')),
   });

   // use the URL of an existing versioned bucket that you own
   new StackSet(stack, 'FromUrl', {
     template: StackSetTemplate.fromUrl('https://s3.amazonaws.com/my-bucket/template.json'),
   });
   ```

   CloudFormation reads the template at the URL when it creates or updates the StackSet, and
   deploys it to every target. So point the URL to a versioned bucket that you own, and let only the
   people who may change every target write to it. Prefer resources defined in
   the StackSet or `fromAsset()`: the template is then an asset whose object key is a hash of its
   content, so a change to it is a change to the template of the stack that contains the StackSet.

#### Parameters

To vary the template between targets, declare a `CfnParameter` in the StackSet, give its value with
`parameters`, and override it for a target with `parameterOverrides`. A target can only override
parameters that the template declares.

```ts
class MyStackSet extends StackSet {
  constructor(scope: Construct, id: string, props: StackSetProps) {
    super(scope, id, props);

    const retentionDays = new CfnParameter(this, 'RetentionDays', { type: 'Number' });
    new logs.CfnLogGroup(this, 'LogGroup', {
      retentionInDays: retentionDays.valueAsNumber,
    });
  }
}

declare const stack: Stack;
new MyStackSet(stack, 'MyStackSet', {
  parameters: { RetentionDays: '30' },
  targets: [
    StackSetTarget.fromAccounts({ regions: ['us-east-1'], accounts: ['111111111111'] }),
    StackSetTarget.fromAccounts({
      regions: ['us-east-1'],
      accounts: ['222222222222'],
      parameterOverrides: { RetentionDays: '365' },
    }),
  ],
});
```

StackSet parameters are not secret. Anyone who can read the StackSet or its stack instances can see
their values. The parameters that pass values from other stacks are never `NoEcho`, even when the
value comes from a `NoEcho` parameter. So don't pass secrets as parameters. Instead, store the secret
in each account and region that the StackSet deploys to (for example by replicating it to those
regions), and read it in the template of the StackSet with a dynamic reference, such as
`SecretValue.secretsManager('my-secret')`.

### Deploying a StackSet

AWS CloudFormation StackSets enable you to create, update, or delete stacks across multiple accounts and AWS Regions
with a single operation. Using an administrator account, you define and manage an AWS CloudFormation template, and use
the template as the basis for provisioning stacks into selected target accounts across specific AWS Regions.

There are two methods for defining _where_ the StackSet should be deployed. You can either define individual accounts, or
you can define AWS Organizations organizational units. The target must match the StackSet's
[permission model](#stackset-permissions):

- A self managed StackSet (the default) deploys to individual accounts with `StackSetTarget.fromAccounts()`.
- A service managed StackSet (`DeploymentType.serviceManaged()`) deploys to organizational units with
  `StackSetTarget.fromOrganizationalUnits()`.

The StackSet throws an error when it gets a target that doesn't match its permission model.

A StackSet takes several targets through the `targets` property or `addTarget()`. Each target
becomes one group of stack instances.

```ts
declare const stack: Stack;

const usEast1Target = StackSetTarget.fromAccounts({ regions: ['us-east-1'], accounts: ['111111111111'] });
const euWest1Target = StackSetTarget.fromAccounts({ regions: ['eu-west-1'], accounts: ['222222222222'] });

new StackSet(stack, 'StackSet', {
  targets: [usEast1Target, euWest1Target],
});
```

#### Deploying to individual accounts

Deploying to individual accounts requires you to specify the account IDs. If you later want to deploy to additional accounts,
or remove the StackSet from accounts, add or remove the account ID in the list.

```ts
declare const stack: Stack;

new StackSet(stack, 'StackSet', {
  targets: [StackSetTarget.fromAccounts({
    regions: ['us-east-1'],
    accounts: ['111111111111'],
  })],
});
```

#### Deploying to organizational units

AWS Organizations is an AWS service that enables you to centrally manage and govern multiple accounts.
AWS Organizations allows you to define organizational units (OUs) which are logical groupings of AWS accounts.
OUs enable you to organize your accounts into a hierarchy and make it easier for you to apply management controls.
For a deep dive on OU best practices you can read the [Best Practices for Organizational Units with AWS Organizations](https://aws.amazon.com/blogs/mt/best-practices-for-organizational-units-with-aws-organizations/) blog post.

Deploying to organizational units requires a service managed StackSet.
You can either specify the organization itself, or individual OUs. By default the StackSet will be deployed
to all AWS accounts that are part of the OU. If the OU is nested it will also deploy to all accounts
that are part of any nested OUs. So target the narrowest OUs that need the template, and restrict who can
move accounts into them or create OUs under them (for example `organizations:MoveAccount` and
`organizations:CreateOrganizationalUnit`). When you target the organization itself, also restrict who can
add accounts to it (`organizations:CreateAccount` and `organizations:InviteAccountToOrganization`).

For example, given the following org hierarchy

```mermaid
graph TD
  root-->ou-1;
  root-->ou-2;
  ou-1-->ou-3;
  ou-1-->ou-4;
  ou-3-->account-1;
  ou-3-->account-2;
  ou-4-->account-4;
  ou-2-->account-3;
  ou-2-->account-5;
```

You could deploy to all AWS accounts under OUs `ou-1`, `ou-3`, `ou-4` by specifying the following:

```ts
declare const stack: Stack;

new StackSet(stack, 'StackSet', {
  targets: [StackSetTarget.fromOrganizationalUnits({
    regions: ['us-east-1'],
    organizationalUnits: ['ou-1'],
  })],
  deploymentType: DeploymentType.serviceManaged(),
});
```

This would deploy the StackSet to `account-1`, `account-2`, `account-4`.

If there are specific AWS accounts that are part of the specified OU hierarchy that you would like
to exclude, this can be done by specifying an `accountFilter` with `StackSetAccountFilter.difference()`.

```ts
declare const stack: Stack;

new StackSet(stack, 'StackSet', {
  targets: [StackSetTarget.fromOrganizationalUnits({
    regions: ['us-east-1'],
    organizationalUnits: ['ou-1'],
    accountFilter: StackSetAccountFilter.difference(['account-2']),
  })],
  deploymentType: DeploymentType.serviceManaged(),
});
```

This would deploy only to `account-1` & `account-4`, and would exclude `account-2`.

To deploy only to some of the accounts in the OU hierarchy, use `StackSetAccountFilter.intersection()`
with the accounts to deploy to.

Automatic deployments, which `DeploymentType.serviceManaged()` enables by default, don't apply
account filters: an account that joins the OU later gets the stack even if the filter leaves it out.
To deploy only to the accounts the filter selects, set
`autoDeployment: StackSetAutoDeployment.disabled()` in `DeploymentType.serviceManaged()`. See
[automatic deployment considerations](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/stacksets-orgs-manage-auto-deployment.html#stacksets-orgs-auto-deployment-considerations).

To also deploy the StackSet to accounts in another OU, add another target with `addTarget()`. For
example, starting from the first `ou-1` target (without an account filter), to deploy to `account-5`
of `ou-2` as well:

```ts
declare const stackSet: StackSet;

stackSet.addTarget(StackSetTarget.fromOrganizationalUnits({
  regions: ['us-east-1'],
  organizationalUnits: ['ou-2'],
  accountFilter: StackSetAccountFilter.intersection(['account-5']),
}));
```

This would deploy the StackSet to `account-1`, `account-2`, `account-4` & `account-5`.

#### StackSet permissions

There are two modes for managing StackSet permissions (i.e. _where_ StackSets can deploy & _what_ resources they can create).
A StackSet can either be `Service Managed` or `Self Managed`.

You can control this through the `deploymentType` parameter.

##### Service Managed

When a StackSet is service managed, the permissions are managed by AWS Organizations. This allows the StackSet to deploy the Stack to _any_
account within the organization. In addition, the StackSet will be able to create _any_ type of resource, but its default execution
role can't deploy nested stacks, transforms or macros, so a `NestedStack` in a StackSet needs a self managed StackSet.

By default a service managed StackSet is created from a delegated administrator account. Set
`callAs` to `StackSetCallAs.SELF` if you deploy it from the AWS Organizations management
account instead. For example:

```ts
declare const stack: Stack;

const ou = new organizations.CfnOrganizationalUnit(stack, 'Workloads', {
  name: 'Workloads',
  parentId: 'r-a1b2',
});

new StackSet(stack, 'StackSet', {
  targets: [StackSetTarget.fromOrganizationalUnits({
    regions: ['us-east-1'],
    organizationalUnits: [ou.attrId],
  })],
  deploymentType: DeploymentType.serviceManaged({ callAs: StackSetCallAs.SELF }),
});
```

When you specify `serviceManaged` deployment type, automatic deployments are enabled by default.
Automatic deployments allow the StackSet to be automatically deployed to AWS accounts when they
are added to the specified organizational units. By default the Stack is retained in accounts
that are removed from them. Use `autoDeployment` to delete the Stack from removed accounts
instead, or to turn automatic deployments off with `StackSetAutoDeployment.disabled()`. A retained
Stack keeps its resources in the account after the account leaves the OU, and the StackSet no longer
updates or deletes it, so clean up retained Stacks yourself.

```ts
declare const stack: Stack;

const ou = new organizations.CfnOrganizationalUnit(stack, 'Workloads', {
  name: 'Workloads',
  parentId: 'r-a1b2',
});

new StackSet(stack, 'StackSet', {
  targets: [StackSetTarget.fromOrganizationalUnits({
    regions: ['us-east-1'],
    organizationalUnits: [ou.attrId],
  })],
  deploymentType: DeploymentType.serviceManaged({
    autoDeployment: StackSetAutoDeployment.enabled({ retainStacksOnAccountRemoval: false }),
    callAs: StackSetCallAs.SELF,
  }),
});
```

##### Self Managed

When a StackSet is self managed (the default), each target account must have an execution
role. CloudFormation assumes an administration role in the account the StackSet is deployed from, and
that role assumes the execution role in each target account.

If you don't pass an `adminRole`, the StackSet creates one in the stack that contains it. Its trust policy only allows
CloudFormation to assume it on behalf of this StackSet, using the
`aws:SourceAccount` and `aws:SourceArn` condition keys to protect against the
[confused deputy problem](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/stacksets-prereqs-self-managed.html).
`aws:SourceArn` matches the ARN of the StackSet by its name, in any region, so a StackSet with the same
name in another region of this account can also use the role.
If you pass in your own `adminRole` and it is defined in your app, for example the `adminRole` of
another StackSet, the StackSet adds a statement with these conditions to its trust policy. For an
imported role, add the conditions to its trust policy yourself. The StackSet still grants the role
permission to assume the execution role. If the role is defined in your app and the StackSet targets opt-in regions, the StackSet also
adds a statement to its trust policy that allows the CloudFormation service principal of each opt-in
region to assume it, with the same conditions for this StackSet. Each StackSet that shares the role
adds its own statement. To detect misuse of the admin role, monitor `sts:AssumeRole` calls on it and
the operations of the StackSet (management events) in AWS CloudTrail, for example with the trail in
[Using File Assets](#using-file-assets), which logs all management events.

The execution role in each target account should trust only the ARN of the admin role, not the whole
account that the StackSet is deployed from, so that no other role there can assume it. To know that ARN
before you deploy, pass an `adminRole` with a `roleName`, and add the confused deputy conditions to it.

```ts
declare const stack: Stack;

new StackSet(stack, 'StackSet', {
  targets: [StackSetTarget.fromAccounts({
    regions: ['us-east-1'],
    accounts: ['111111111111'],
  })],
  deploymentType: DeploymentType.selfManaged({
    executionRoleName: 'MyStackSetExecutionRole',
  }),
});
```

Changing `stackSetName` replaces the StackSet. CloudFormation updates the trust policy of the admin role
to the new name, creates the new StackSet, and then deletes the old one. The admin role no longer trusts
the old StackSet, so the delete fails. The stack update still completes, but it leaves the old StackSet
and its stack instances behind. To rename a StackSet that uses the admin role it creates, add a statement
to the trust policy of `stackSet.adminRole` that allows CloudFormation to assume the role for the old name
in the same deployment as the rename. Remove that statement in the next deployment. If you
pass your own `adminRole` and its trust policy names the StackSet, update the trust policy the same way
before you rename the StackSet.

#### Operation preferences

`operationPreferences` controls how CloudFormation rolls a StackSet operation out across accounts and
regions. Give the failure tolerance and the maximum concurrency either as a number of accounts or as a
percentage of accounts, and choose how failures affect the concurrency with `concurrencyMode`.

```ts
declare const stack: Stack;

new StackSet(stack, 'StackSet', {
  targets: [StackSetTarget.fromAccounts({
    regions: ['us-east-1', 'eu-west-1'],
    accounts: ['111111111111', '222222222222'],
  })],
  operationPreferences: {
    failureTolerance: StackSetFailureTolerance.count(1),
    maxConcurrency: StackSetMaxConcurrency.percentage(50),
    concurrencyMode: StackSetConcurrencyMode.SOFT_FAILURE_TOLERANCE,
    regionConcurrencyType: RegionConcurrencyType.PARALLEL,
  },
});
```

With the default `StackSetConcurrencyMode.STRICT_FAILURE_TOLERANCE`, CloudFormation runs the operation
in at most one more account than the failure tolerance count at a time, and lowers the concurrency as
accounts fail. `StackSetConcurrencyMode.SOFT_FAILURE_TOLERANCE` keeps the maximum concurrency
regardless of failures.

For a template that grants privileges in the target accounts, for example IAM roles, keep the
failure tolerance and the maximum concurrency
[low](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/stacksets-bestpractices.html), so that a faulty template stops after a few
accounts instead of reaching all of them. Without `operationPreferences`, CloudFormation deploys to one
account at a time and stops at the first failure. Operation preferences
[don't apply to automatic deployments](https://docs.aws.amazon.com/AWSCloudFormation/latest/APIReference/API_StackSetOperationPreferences.html).

#### Using File Assets

A StackSet can use file assets, for example the code of a Lambda function, or the template of a
`NestedStack` defined in the StackSet. The stack instances of a StackSet are deployed to other
accounts and regions, so they can't read these assets from the CDK bootstrap bucket. To use file assets:

1. Create one bucket in each region that the StackSet deploys to, with a name known at synth time
   (see **Bucket names** below).
   A Lambda function can only read its code from a bucket in its own region.
2. Pass the bucket of each region as `assetBuckets: StackSetAssetBuckets.fromRegionalBuckets({ ... })`,
   keyed by region. Synthesis fails if a region that the StackSet deploys to has no bucket, or if a bucket
   defined in the app is in another region than its key. A bucket for a region that the StackSet doesn't
   deploy to raises a warning. Without file assets, the copy jobs only copy a placeholder, and synthesis
   warns that `assetBuckets` is unused.
3. Allow the target accounts to read the assets with `stackSet.grants.readAssets()`, for example with
   an organization principal for a service managed StackSet, or an account principal for each
   account of a self managed StackSet. `readAssets()` grants exactly the principal you pass: if only
   the deployment reads the assets (for example Lambda code), you can limit an account principal to the
   StackSet execution role with the following condition:

   ```ts
   declare const stackSet: StackSet;

   stackSet.grants.readAssets(new iam.AccountPrincipal('111111111111').withConditions({
     ArnEquals: { 'aws:PrincipalArn': 'arn:aws:iam::111111111111:role/AWSCloudFormationStackSetExecutionRole' },
   }));
   ```

A `NestedStack` in a StackSet needs a self managed StackSet: the default execution role of a service managed
StackSet can't deploy nested stacks.

Here's an example that creates the buckets in the same CDK app, with one stack per region:

```ts
declare const app: App;

const regions = ['us-east-1', 'eu-west-1'];
const buckets: { [region: string]: s3.IBucket } = {};
const assetObjects: cloudtrail.S3EventSelector[] = [];
for (const region of regions) {
  const bucketStack = new Stack(app, `StackSetAssets-${region}`, { env: { account: '111111111111', region } });
  buckets[region] = new s3.Bucket(bucketStack, 'Assets', {
    bucketName: `my-stackset-assets-111111111111-${region}`,
    encryption: s3.BucketEncryption.S3_MANAGED,
    blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    enforceSSL: true,
  });
  assetObjects.push({ bucket: buckets[region], objectPrefix: 'cdk-stackset-assets/' });
}

const stack = new Stack(app, 'Admin', { env: { account: '111111111111', region: 'us-east-1' } });
const stackSet = new StackSet(stack, 'MyStackSet', {
  assetBuckets: StackSetAssetBuckets.fromRegionalBuckets(buckets),
  targets: [StackSetTarget.fromOrganizationalUnits({ regions, organizationalUnits: ['ou-1'] })],
  deploymentType: DeploymentType.serviceManaged(),
  // the function creates an IAM role
  capabilities: [CfnCapabilities.ANONYMOUS_IAM],
});

new lambda.Function(stackSet, 'Handler', {
  runtime: lambda.Runtime.NODEJS_LATEST,
  handler: 'index.handler',
  code: lambda.Code.fromAsset(path.join(__dirname, 'handler')),
});

stackSet.grants.readAssets(new iam.OrganizationPrincipal('o-a1b2c3d4e5')); // the ID of your organization

// log all management events, such as the use of roles and the StackSet operations,
// and who reads the assets (S3 data events)
const trail = new cloudtrail.Trail(stack, 'Trail', { managementEvents: cloudtrail.ReadWriteType.ALL });
trail.addS3EventSelector(assetObjects, {
  readWriteType: cloudtrail.ReadWriteType.READ_ONLY,
  includeManagementEvents: false,
});
```

Where you define the asset buckets decides how you deploy them:

- **In the same `Stage` as the stack that contains the StackSet**, as in the example above:
  `cdk deploy --all` deploys the buckets first.
- **In another `Stage`**: deploy that `Stage` first, because CDK can't order stacks across Stages.
  The bucket must be in another region than the stack that contains the StackSet, and use SSE-S3.
- **In another account than the stack that contains the StackSet**: synth fails. Reference the bucket
  instead, as in **Existing buckets** below.

Keep these points in mind:

- **Bucket names**: the template looks up the bucket of its region by name, so the name of each bucket
  must be known at synth time. Set `bucketName`, or use `PhysicalName.GENERATE_IF_NEEDED` for a
  bucket in another region than the stack that contains the StackSet.
- **Object keys**: the assets are stored under the key prefix `cdk-stackset-assets/`, and
  `readAssets()` grants `s3:GetObject` on that prefix only. Don't expire or archive objects under that
  prefix with lifecycle rules: accounts that join a target organizational unit later read the assets
  when their stack instance is created.
- **Access**: block public access and allow only TLS requests (`enforceSSL`) on the asset buckets, as
  in the example above.
- **Encryption**: for a bucket defined in the app and encrypted with a customer managed key defined in
  the app, `readAssets()` also allows `kms:Decrypt` on the key, in the key policy or the grantee's policy
  as needed, only through S3 in the region of the bucket (the `kms:ViaService` condition key). Such a
  bucket must be in the `Stage` of the stack that contains the StackSet. For a referenced bucket,
  `readAssets()` grants nothing on the key. For an imported key, it can't change the key policy, so allow
  the target accounts to decrypt in it yourself, with the `kms:ViaService` condition key set to
  `s3.<region>.amazonaws.com`. A grantee defined in the app in another account or region than the key
  also gets `kms:Decrypt` on `*` in its own policy without the condition, so prefer the accounts of
  the targets or the organization as grantees. Objects encrypted with the AWS managed key `aws/s3`
  (`s3.BucketEncryption.KMS_MANAGED`) can't be read from other accounts, so use SSE-S3
  (`s3.BucketEncryption.S3_MANAGED`) or a customer managed key.
- **Existing buckets**: you can pass buckets you reference with `s3.Bucket.fromBucketName()` or
  `s3.Bucket.fromBucketAttributes()`. CDK can't check that such a bucket exists or which account owns
  it. If the name isn't yours, for example because the bucket was deleted, the copy jobs write the
  assets to a bucket of another account, and every stack instance reads its code from it. So create
  the bucket in the account you expect before you deploy. In each target account, you can also deny
  the execution role access to the bucket and its objects unless `s3:ResourceAccount` is the account
  you created the bucket in. The execution role is the role named `executionRoleName`
  (`AWSCloudFormationStackSetExecutionRole` by default) for a self managed StackSet, and the
  `stacksets-exec-*` role that StackSets creates for a service managed StackSet. `readAssets()`
  doesn't change referenced buckets, so allow the target accounts to read
  `cdk-stackset-assets/*` in their bucket policies. For a bucket in another account, also allow the
  copy job of the stack that contains the StackSet to write to it. For a bucket in another region than
  that stack, don't pass a key defined in the app as `encryptionKey`: pass an imported key
  (`kms.Key.fromKeyArn()`) or none.
- **Logging**: to see who reads the assets, enable CloudTrail data events for S3 on the asset buckets,
  as in the example above, and monitor `GetObject` on `cdk-stackset-assets/*` and `Decrypt` on the
  KMS key of the bucket.
- **Docker image assets** (for example `lambda.DockerImageCode.fromImageAsset()`) are not supported.

### Referencing an existing StackSet

You can reference a StackSet that was created outside of your app by its ID or by its ARN.
Only a self managed `StackSet` has an `adminRole`. A referenced or service managed StackSet doesn't.

```ts
const stack = new Stack();

const byId = StackSet.fromStackSetId(stack, 'ById', 'my-stackset:2f0a8b4c-1234-5678-9abc-def012345678');
const byArn = StackSet.fromStackSetArn(stack, 'ByArn',
  'arn:aws:cloudformation:us-east-1:111111111111:stackset/my-stackset:2f0a8b4c-1234-5678-9abc-def012345678');
```

The ID of a StackSet that you define in your app is available as `stackSetId`.

### Deploying StackSets using CDK Pipelines

You can also deploy StackSets using [CDK Pipelines](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.pipelines-readme.html).

Below is an example of a Pipeline that deploys from a central account. It also
defines separate stages for each "environment" so that you can first test out
the StackSet in pre-prod environments.

This would be an automated way of deploying the bootstrap stack described in
[this blog
post](https://aws.amazon.com/blogs/mt/bootstrapping-multiple-aws-accounts-for-aws-cdk-using-cloudformation-stacksets/).
The StackSet uses the CDK bootstrap template, which you can save with
`cdk bootstrap --show-template > bootstrap-template.yaml`.

```ts
declare const app: App;
declare const pipelineStack: Stack;
interface BootstrapStageProps extends StageProps {
  readonly initialBootstrapTarget: StackSetTarget;
  readonly stackSetName?: string;
}

class BootstrapStage extends Stage {
  constructor(scope: Construct, id: string, props: BootstrapStageProps) {
    super(scope, id, props);

    const stack = new Stack(this, 'BootstrapStackSet');

    new StackSet(stack, 'CDKToolkit', {
      template: StackSetTemplate.fromAsset(path.join(__dirname, 'bootstrap-template.yaml')),
      targets: [props.initialBootstrapTarget],
      capabilities: [CfnCapabilities.NAMED_IAM],
      stackSetName: props.stackSetName,
      deploymentType: DeploymentType.serviceManaged({
        autoDeployment: StackSetAutoDeployment.enabled({ retainStacksOnAccountRemoval: false }),
      }),
      // the bootstrap template creates IAM roles, so deploy to one account at a time, one region at a
      // time, and stop at the first failure
      operationPreferences: {
        maxConcurrency: StackSetMaxConcurrency.count(1),
        failureTolerance: StackSetFailureTolerance.count(0),
      },
    });
  }
}


const pipeline = new pipelines.CodePipeline(pipelineStack, 'BootstrapPipeline', {
  synth: new pipelines.ShellStep('Synth', {
    commands: [
      'yarn install --frozen-lockfile',
      'npx cdk synth',
    ],
    input: pipelines.CodePipelineSource.connection('myorg/myrepo', 'main', {
      connectionArn: 'arn:aws:codestar-connections:us-east-2:111111111111:connection/ca65d487-ca6e-41cc-aab2-645db37fdb2b',
    }),
  }),
  selfMutation: true,
});

const regions = [
  'us-east-1',
  'us-east-2',
  'us-west-2',
  'eu-west-2',
  'eu-west-1',
  'ap-south-1',
  'ap-southeast-1',
];

pipeline.addStage(
  new BootstrapStage(app, 'DevBootstrap', {
    env: {
      region: 'us-east-1',
      account: '111111111111',
    },
    stackSetName: 'CDKToolkit-dev',
    initialBootstrapTarget: StackSetTarget.fromOrganizationalUnits({
      regions,
      organizationalUnits: ['ou-hrza-ar333427'],
    }),
  }),
);

pipeline.addStage(
  new BootstrapStage(app, 'ProdBootstrap', {
    env: {
      region: 'us-east-1',
      account: '111111111111',
    },
    stackSetName: 'CDKToolkit-prod',
    initialBootstrapTarget: StackSetTarget.fromOrganizationalUnits({
      regions,
      organizationalUnits: ['ou-hrza-bb999427', 'ou-hraa-ar111127'],
    }),
  }),
);
```
