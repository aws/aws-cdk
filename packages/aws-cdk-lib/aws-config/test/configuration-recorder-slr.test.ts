import { Annotations, Capture, Match, Template } from '../../assertions';
import * as iam from '../../aws-iam';
import * as cdk from '../../core';
import * as cr from '../../custom-resources';
import * as config from '../lib';

describe('ConfigurationRecorder with idempotent service-linked role recipe', () => {
  test('synthesizes create-if-absent custom resource, least-privilege policy, recorder dependency, and zero warnings', () => {
    // GIVEN
    const stack = new cdk.Stack();

    // WHEN
    const configRoleArn = cdk.Stack.of(stack).formatArn({
      service: 'iam',
      region: '',
      resource: 'role',
      resourceName: 'aws-service-role/config.amazonaws.com/AWSServiceRoleForConfig',
    });

    const ensureConfigRole = new cr.AwsCustomResource(stack, 'EnsureConfigServiceLinkedRole', {
      onCreate: {
        service: 'IAM',
        action: 'createServiceLinkedRole',
        parameters: { AWSServiceName: 'config.amazonaws.com' },
        physicalResourceId: cr.PhysicalResourceId.of('AWSServiceRoleForConfig'),
        ignoreErrorCodesMatching: 'InvalidInput',
      },
      policy: cr.AwsCustomResourcePolicy.fromStatements([
        new iam.PolicyStatement({
          actions: ['iam:CreateServiceLinkedRole'],
          resources: [configRoleArn],
          conditions: {
            StringEquals: { 'iam:AWSServiceName': 'config.amazonaws.com' },
          },
        }),
      ]),
      installLatestAwsSdk: false,
    });

    const recorder = new config.CfnConfigurationRecorder(stack, 'Recorder', {
      roleArn: configRoleArn,
      recordingGroup: {
        allSupported: true,
        includeGlobalResourceTypes: false,
      },
    });
    recorder.node.addDependency(ensureConfigRole);

    // THEN
    const template = Template.fromStack(stack);
    const expectedRoleArn = {
      'Fn::Join': [
        '',
        [
          'arn:',
          { Ref: 'AWS::Partition' },
          ':iam::',
          { Ref: 'AWS::AccountId' },
          ':role/aws-service-role/config.amazonaws.com/AWSServiceRoleForConfig',
        ],
      ],
    };

    const createPayload = new Capture();
    template.hasResourceProperties('Custom::AWS', {
      Create: createPayload,
      Update: Match.absent(),
      Delete: Match.absent(),
      InstallLatestAwsSdk: false,
    });

    const createCall = JSON.parse(createPayload.asString());
    expect(createCall).toMatchObject({
      service: 'IAM',
      action: 'createServiceLinkedRole',
      parameters: { AWSServiceName: 'config.amazonaws.com' },
      physicalResourceId: { id: 'AWSServiceRoleForConfig' },
      ignoreErrorCodesMatching: 'InvalidInput',
    });

    const customResourceId = template.getResourceId('Custom::AWS');
    const policyId = template.getResourceId('AWS::IAM::Policy', {
      Properties: {
        PolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({
              Action: 'iam:CreateServiceLinkedRole',
              Effect: 'Allow',
              Resource: expectedRoleArn,
              Condition: {
                StringEquals: { 'iam:AWSServiceName': 'config.amazonaws.com' },
              },
            }),
          ]),
        },
      },
    });

    template.hasResource('AWS::Config::ConfigurationRecorder', {
      Properties: {
        RoleARN: expectedRoleArn,
        RecordingGroup: {
          AllSupported: true,
          IncludeGlobalResourceTypes: false,
        },
      },
    });
    const recorderResource = Object.values(template.findResources('AWS::Config::ConfigurationRecorder'))[0];
    expect(recorderResource.DependsOn).toEqual(expect.arrayContaining([customResourceId, policyId]));

    const annotations = Annotations.fromStack(stack);
    annotations.hasNoWarning('*', Match.anyValue());
    annotations.hasNoError('*', Match.anyValue());
  });
});
