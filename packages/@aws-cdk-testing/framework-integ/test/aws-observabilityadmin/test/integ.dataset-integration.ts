import { Annotations, App, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as logs from 'aws-cdk-lib/aws-logs';
import { DatasetIntegration, LogGroupSelection } from 'aws-cdk-lib/aws-observabilityadmin';

const app = new App();
const stack = new Stack(app, 'DatasetIntegrationIntegStack');

// An account and Region have at most one dataset integration. Deploy this test into an account and
// Region without a dataset integration, and not at the same time as another dataset integration test.
const logGroup = new logs.LogGroup(stack, 'LogGroup', {
  removalPolicy: RemovalPolicy.DESTROY,
});

// A key that the account's Dataset can be encrypted with. The test does not associate it with the
// Dataset, because that would encrypt all Dataset data in the account and Region.
const datasetArn = stack.formatArn({ service: 'cloudwatch', resource: 'dataset', resourceName: 'default' });
const key = new kms.Key(stack, 'DatasetKey', {
  removalPolicy: RemovalPolicy.DESTROY,
  pendingWindow: Duration.days(7),
});
key.addToResourcePolicy(new iam.PolicyStatement({
  principals: [new iam.ServicePrincipal('cloudwatch.amazonaws.com')],
  actions: ['kms:DescribeKey'],
  resources: ['*'],
  conditions: {
    StringEquals: { 'aws:SourceAccount': stack.account },
    ArnLike: { 'aws:SourceArn': datasetArn },
  },
}));
key.addToResourcePolicy(new iam.PolicyStatement({
  principals: [new iam.ServicePrincipal('cloudwatch.amazonaws.com')],
  actions: ['kms:Decrypt', 'kms:Encrypt', 'kms:GenerateDataKey', 'kms:ReEncrypt*'],
  resources: ['*'],
  conditions: {
    StringEquals: {
      'aws:SourceAccount': stack.account,
      'kms:EncryptionContext:aws:cloudwatch:arn': datasetArn,
    },
    ArnLike: { 'aws:SourceArn': datasetArn },
  },
}));

const integration = new DatasetIntegration(stack, 'DatasetIntegration', {
  logGroups: LogGroupSelection.fromLogGroups([logGroup]),
  excludeLogGroups: LogGroupSelection.fromNamePrefixes(['/cdk-integ/excluded-']),
  datasetEncryptionKey: key,
  tags: { Purpose: 'integ-test' },
});
integration.applyRemovalPolicy(RemovalPolicy.DESTROY);

const integ = new IntegTest(app, 'DatasetIntegrationInteg', {
  testCases: [stack],
  regions: ['us-east-1'],
});
Annotations.of(integ).acknowledgeWarning('@aws-cdk/core:crossStackReferencesDefaultStrong',
  'the assertion stack reads the integration ARN through a strong cross-stack reference');

const getIntegration = integ.assertions
  .awsApiCall('CloudControl', 'getResource', {
    TypeName: 'AWS::ObservabilityAdmin::DatasetIntegration',
    Identifier: integration.datasetIntegrationArn,
  });
getIntegration.provider.addToRolePolicy({
  Effect: 'Allow',
  Action: ['cloudformation:GetResource', 'observabilityadmin:GetDatasetIntegration', 'observabilityadmin:ListTagsForResource'],
  Resource: ['*'],
});
getIntegration.expect(ExpectedResult.objectLike({
  ResourceDescription: {
    Properties: Match.serializedJson(Match.objectLike({
      RoleArn: Match.stringLikeRegexp(':role/'),
      Tags: Match.arrayWith([{ Key: 'Purpose', Value: 'integ-test' }]),
    })),
  },
}));
