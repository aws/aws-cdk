# AWS::ObservabilityAdmin Construct Library
<!--BEGIN STABILITY BANNER-->

---

![cfn-resources: Stable](https://img.shields.io/badge/cfn--resources-stable-success.svg?style=for-the-badge)

> All classes with the `Cfn` prefix in this module ([CFN Resources]) are always stable and safe to use.
>
> [CFN Resources]: https://docs.aws.amazon.com/cdk/latest/guide/constructs.html#constructs_lib

---

<!--END STABILITY BANNER-->

This module is part of the [AWS Cloud Development Kit](https://github.com/aws/aws-cdk) project.

```ts nofixture
import * as observabilityadmin from 'aws-cdk-lib/aws-observabilityadmin';
```

For more information on the resources and properties available for this service, see the [CloudFormation documentation for AWS::ObservabilityAdmin](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/AWS_ObservabilityAdmin.html).

(Read the [CDK Contributing Guide](https://github.com/aws/aws-cdk/blob/main/CONTRIBUTING.md) and submit an RFC if you are interested in contributing to this construct library.)

## Dataset integrations

A dataset integration lets CloudWatch Logs forward the logs and traces of an account and Region into the CloudWatch Dataset of
that account and Region, where CloudWatch Omni spaces read them. The integration has one setting: the execution role that
CloudWatch Logs assumes to read your log groups and write records into the Dataset.

An account and Region have at most one dataset integration, and forwarding stays in that account and Region.

See [Send telemetry to CloudWatch Omni](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/omni-send-telemetry.html)
for the service behavior.

### Creating a dataset integration

The `DatasetIntegration` construct turns on forwarding for the account and Region of its stack. All props are optional.

```ts
new observabilityadmin.DatasetIntegration(this, 'DatasetIntegration');
```

This creates the execution role that CloudWatch Logs assumes. Only `logs.amazonaws.com` can assume the role, and only on
behalf of the dataset integration in the stack's account and Region (the `aws:SourceAccount` and `aws:SourceArn`
conditions, see [IAM role behavior](#iam-role-behavior)). The role allows `logs:IntegrateWithDataset` on every log group in
the stack's account and Region, so every log group there is forwarded, and `cloudwatch:PutRecords` on the account's Dataset
in that Region, which writes the records into the Dataset. The construct passes the role to the integration and creates the
integration after the role's policy.

### Choosing which log groups are forwarded

The `logGroups` prop selects the log groups that are forwarded, and the `excludeLogGroups` prop removes log groups from that
selection. The dataset integration resource has no log group setting: the execution role's `logs:IntegrateWithDataset`
permissions decide which log groups forward, and the construct writes those permissions for you.

```ts
declare const appLogGroup: logs.ILogGroupRef;
declare const auditLogGroup: logs.ILogGroupRef;

new observabilityadmin.DatasetIntegration(this, 'DatasetIntegration', {
  logGroups: observabilityadmin.LogGroupSelection.fromLogGroups([appLogGroup, auditLogGroup]),
});
```

`LogGroupSelection.all()` is the default for `logGroups`. It allows `logs:IntegrateWithDataset` on
`arn:<partition>:logs:<region>:<account>:log-group:*`. `LogGroupSelection.fromLogGroups()` allows it on
`arn:<partition>:logs:<region>:<account>:log-group:<log group name>` for each log group, and the log groups must be in the
account and Region. `LogGroupSelection.fromNamePrefixes()` allows it on `log-group:<prefix>*` for each prefix.

To forward every log group except some, keep the default and set `excludeLogGroups`:

```ts
new observabilityadmin.DatasetIntegration(this, 'DatasetIntegration', {
  excludeLogGroups: observabilityadmin.LogGroupSelection.fromNamePrefixes(['/aws/lambda/test-']),
});
```

`excludeLogGroups` adds a statement to the execution role that denies `logs:IntegrateWithDataset` on the selected log
groups. An explicit deny overrides any allow (see [Policy evaluation
logic](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic.html)), so an excluded log group
is not forwarded even when another statement on the role allows it, such as one added with `addToRolePolicy()`. For each log
group of `fromLogGroups()`, the statement names both `log-group:<log group name>` and `log-group:<log group name>:*`. A name
prefix ends with `*`, which matches both forms. Each excluded log group adds two ARNs to the role's policy, and [IAM limits
the size of a role's policies](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_iam-quotas.html), so use name
prefixes for long lists. `excludeLogGroups` cannot be `LogGroupSelection.all()`.

### Using your own execution role

Pass `role` to use an execution role that you manage. The prop accepts `iam.IRoleRef & iam.IGrantable`, so any `iam.IRole`
works.

```ts
const role = new iam.Role(this, 'ForwardingRole', {
  assumedBy: observabilityadmin.DatasetIntegration.executionRolePrincipal(this),
});

new observabilityadmin.DatasetIntegration(this, 'DatasetIntegration', { role });
```

When you supply a role that can be modified, the construct adds the same permissions as for a role it creates:
`cloudwatch:PutRecords`, `logs:IntegrateWithDataset` for the log groups in `logGroups` (every log group in the account when
you omit it), the statement that denies it for `excludeLogGroups`, and the key statement when you set
`datasetEncryptionKey`. For a role that cannot be modified, such as one imported with `mutable: false`, the construct adds
none of these statements, and the role must already carry them.

### IAM role behavior

The execution role trusts `logs.amazonaws.com` on two conditions: `aws:SourceAccount` equals the stack's account, and
`aws:SourceArn` matches `arn:<partition>:observabilityadmin:<region>:<account>:dataset-integration/default`, the ARN of the
stack's account and Region's dataset integration. A role trusts the integration of one Region only, so a Region needs its
own execution role. `DatasetIntegration.executionRolePrincipal()` returns this principal, so a role you define yourself can
trust the same principal.

Use `addToRolePolicy()` to add more statements to the execution role.

### Datasets encrypted with a customer managed key

When the Dataset is encrypted with a customer managed key, pass the key as `datasetEncryptionKey`.

```ts
declare const key: kms.IKeyRef;

new observabilityadmin.DatasetIntegration(this, 'DatasetIntegration', {
  datasetEncryptionKey: key,
});
```

The construct grants the execution role `kms:Decrypt` on the key, with two conditions from [Data encryption in CloudWatch
Omni](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/omni-data-encryption-in-cloudwatch-omni.html):
`kms:EncryptionContext:aws:cloudwatch:arn` equal to the Dataset ARN, and `kms:ViaService` equal to
`cloudwatch.<region>.amazonaws.com`. It does not change the Dataset's encryption or the key policy. The key policy must let
IAM policies grant access to the key, as the default `kms.Key` policy does, or it must allow the execution role directly.

### Referencing a dataset integration

```ts
declare const role: iam.IRole;

const byArn = observabilityadmin.DatasetIntegration.fromDatasetIntegrationArn(this, 'ByArn',
  'arn:aws:observabilityadmin:us-east-1:123456789012:dataset-integration/default');

const withRole = observabilityadmin.DatasetIntegration.fromDatasetIntegrationAttributes(this, 'WithRole', {
  datasetIntegrationArn: 'arn:aws:observabilityadmin:us-east-1:123456789012:dataset-integration/default',
  role,
});
```

A reference without a role has no execution role to change, so `addToRolePolicy()` adds a warning instead.

### Dataset integration removal and replacement

The integration uses the CloudFormation default and is deleted with the stack. Deleting the integration stops all forwarding
in the account and Region. To keep forwarding when the stack is deleted, retain the integration.

```ts
const integration = new observabilityadmin.DatasetIntegration(this, 'DatasetIntegration');
integration.applyRemovalPolicy(RemovalPolicy.RETAIN);
```

> **Warning:** An account and Region can have only one dataset integration. The construct throws when an app defines two
> integrations in the same stack, or in two stacks with the same account and Region. Creating a second one in the account
> fails at deployment with a `ConflictException`. Changing the construct ID, or moving the construct in the tree, gives the
> integration a new logical ID. The deployment is then expected to fail with a conflict, because CloudFormation creates the
> new integration before it deletes the old one. If an integration was created in the console, delete it before the stack
> creates one.
