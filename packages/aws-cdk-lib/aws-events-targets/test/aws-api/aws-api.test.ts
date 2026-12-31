import { Annotations, Match, Template } from '../../../assertions';
import * as events from '../../../aws-events';
import * as iam from '../../../aws-iam';
import { App, CfnParameter, Stack } from '../../../core';
import * as cxapi from '../../../cx-api';
import * as targets from '../../lib';

test('each target gets its own function and role when the dedicated-function flag is enabled', () => {
  // GIVEN
  const app = new App({
    context: {
      [cxapi.EVENTS_TARGETS_AWS_API_DEDICATED_FUNCTION]: true,
    },
  });
  const stack = new Stack(app);
  const rule = new events.Rule(stack, 'Rule', {
    schedule: events.Schedule.expression('rate(15 minutes)'),
  });

  // WHEN
  rule.addTarget(new targets.AwsApi({
    service: 'ECS',
    action: 'updateService',
    parameters: {
      service: 'cool-service',
      forceNewDeployment: true,
    },
    catchErrorPattern: 'error',
    apiVersion: '2019-01-01',
  }));

  rule.addTarget(new targets.AwsApi({
    service: 'RDS',
    action: 'createDBSnapshot',
    parameters: {
      DBInstanceIdentifier: 'cool-instance',
    },
  }));

  // THEN
  const template = Template.fromStack(stack);
  const ruleId = template.getResourceId('AWS::Events::Rule');
  const ecsHandlerId = template.getResourceId('AWS::Lambda::Function', {
    Properties: { Environment: { Variables: { ALLOWED_SERVICE: 'ECS' } } },
  });
  const rdsHandlerId = template.getResourceId('AWS::Lambda::Function', {
    Properties: { Environment: { Variables: { ALLOWED_SERVICE: 'RDS' } } },
  });

  // Each target points at its own handler function.
  template.hasResourceProperties('AWS::Events::Rule', {
    Targets: [
      {
        Arn: { 'Fn::GetAtt': [ecsHandlerId, 'Arn'] },
        Id: 'Target0',
        Input: JSON.stringify({
          service: 'ECS',
          action: 'updateService',
          parameters: {
            service: 'cool-service',
            forceNewDeployment: true,
          },
          catchErrorPattern: 'error',
          apiVersion: '2019-01-01',
        }),
      },
      {
        Arn: { 'Fn::GetAtt': [rdsHandlerId, 'Arn'] },
        Id: 'Target1',
        Input: JSON.stringify({
          service: 'RDS',
          action: 'createDBSnapshot',
          parameters: {
            DBInstanceIdentifier: 'cool-instance',
          },
        }),
      },
    ],
  });

  // Only this rule may invoke each handler.
  for (const handlerId of [ecsHandlerId, rdsHandlerId]) {
    expect(Object.keys(template.findResources('AWS::Lambda::Permission', {
      Properties: {
        Action: 'lambda:InvokeFunction',
        FunctionName: { 'Fn::GetAtt': [handlerId, 'Arn'] },
        Principal: 'events.amazonaws.com',
        SourceArn: { 'Fn::GetAtt': [ruleId, 'Arn'] },
      },
    }))).toHaveLength(1);
  }

  // One handler function per target, not a shared singleton.
  Template.fromStack(stack).resourceCountIs('AWS::Lambda::Function', 2);

  // Each handler is pinned to the one service and action its target defines.
  Template.fromStack(stack).hasResourceProperties('AWS::Lambda::Function', {
    Environment: {
      Variables: {
        ALLOWED_SERVICE: 'ECS',
        ALLOWED_ACTION: 'updateService',
      },
    },
  });
  Template.fromStack(stack).hasResourceProperties('AWS::Lambda::Function', {
    Environment: {
      Variables: {
        ALLOWED_SERVICE: 'RDS',
        ALLOWED_ACTION: 'createDBSnapshot',
      },
    },
  });

  // Each handler has its own execution role, which holds only its own target's permission.
  template.resourceCountIs('AWS::IAM::Role', 2);
  const resources = template.toJSON().Resources;
  const ecsRoleId = resources[ecsHandlerId].Properties.Role['Fn::GetAtt'][0];
  const rdsRoleId = resources[rdsHandlerId].Properties.Role['Fn::GetAtt'][0];
  expect(ecsRoleId).not.toEqual(rdsRoleId);
  template.hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: {
      Statement: [{ Action: 'ecs:UpdateService', Effect: 'Allow', Resource: '*' }],
      Version: '2012-10-17',
    },
    Roles: [{ Ref: ecsRoleId }],
  });
  template.hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: {
      Statement: [{ Action: 'rds:CreateDBSnapshot', Effect: 'Allow', Resource: '*' }],
      Version: '2012-10-17',
    },
    Roles: [{ Ref: rdsRoleId }],
  });
});

test('targets share one function and role when the dedicated-function flag is disabled', () => {
  // GIVEN
  const app = new App({
    context: {
      [cxapi.EVENTS_TARGETS_AWS_API_DEDICATED_FUNCTION]: false,
      [cxapi.LAMBDA_CREATE_NEW_POLICIES_WITH_ADDTOROLEPOLICY]: false,
    },
  });
  const stack = new Stack(app);
  const rule = new events.Rule(stack, 'Rule', {
    schedule: events.Schedule.expression('rate(15 minutes)'),
  });

  // WHEN
  rule.addTarget(new targets.AwsApi({
    service: 'ECS',
    action: 'updateService',
    parameters: {
      service: 'cool-service',
      forceNewDeployment: true,
    },
    catchErrorPattern: 'error',
    apiVersion: '2019-01-01',
  }));

  rule.addTarget(new targets.AwsApi({
    service: 'RDS',
    action: 'createDBSnapshot',
    parameters: {
      DBInstanceIdentifier: 'cool-instance',
    },
  }));

  // THEN
  // Both targets point at the one shared singleton function.
  Template.fromStack(stack).hasResourceProperties('AWS::Events::Rule', {
    Targets: [
      {
        Arn: {
          'Fn::GetAtt': ['AWSb4cf1abd4e4f4bc699441af7ccd9ec371511E620', 'Arn'],
        },
        Id: 'Target0',
        Input: JSON.stringify({
          service: 'ECS',
          action: 'updateService',
          parameters: {
            service: 'cool-service',
            forceNewDeployment: true,
          },
          catchErrorPattern: 'error',
          apiVersion: '2019-01-01',
        }),
      },
      {
        Arn: {
          'Fn::GetAtt': ['AWSb4cf1abd4e4f4bc699441af7ccd9ec371511E620', 'Arn'],
        },
        Id: 'Target1',
        Input: JSON.stringify({
          service: 'RDS',
          action: 'createDBSnapshot',
          parameters: {
            DBInstanceIdentifier: 'cool-instance',
          },
        }),
      },
    ],
  });

  // A single shared function, with no allowlist pinning (legacy behaviour).
  Template.fromStack(stack).resourceCountIs('AWS::Lambda::Function', 1);
  Template.fromStack(stack).hasResourceProperties('AWS::Lambda::Function', {
    Environment: Match.absent(),
  });

  // The shared role collects both targets' permissions.
  Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: {
      Statement: [
        {
          Action: 'ecs:UpdateService',
          Effect: 'Allow',
          Resource: '*',
        },
        {
          Action: 'rds:CreateDBSnapshot',
          Effect: 'Allow',
          Resource: '*',
        },
      ],
    },
  });

  // A warning says the targets share one function and how to give each its own.
  Annotations.fromStack(stack).hasWarning('/Default/Rule', "The feature flag '@aws-cdk/aws-events-targets:awsApiDedicatedFunction' is set to false, so AwsApi targets in this stack share one Lambda function and one execution role that holds every target's permission. Remove the flag or set it to true to give each target its own function and role. [ack: @aws-cdk/aws-events-targets:awsApiSharedFunction]");
});

test('each target gets its own function when the dedicated-function flag is not set', () => {
  // GIVEN
  const app = new App();
  const stack = new Stack(app);
  const rule = new events.Rule(stack, 'Rule', {
    schedule: events.Schedule.expression('rate(15 minutes)'),
  });

  // WHEN
  rule.addTarget(new targets.AwsApi({
    service: 'ECS',
    action: 'updateService',
  }));
  rule.addTarget(new targets.AwsApi({
    service: 'RDS',
    action: 'createDBSnapshot',
  }));

  // THEN
  const template = Template.fromStack(stack);
  const ecsHandlerId = template.getResourceId('AWS::Lambda::Function', {
    Properties: { Environment: { Variables: { ALLOWED_SERVICE: 'ECS', ALLOWED_ACTION: 'updateService' } } },
  });
  const rdsHandlerId = template.getResourceId('AWS::Lambda::Function', {
    Properties: { Environment: { Variables: { ALLOWED_SERVICE: 'RDS', ALLOWED_ACTION: 'createDBSnapshot' } } },
  });
  template.resourceCountIs('AWS::Lambda::Function', 2);
  template.hasResourceProperties('AWS::Events::Rule', {
    Targets: [
      Match.objectLike({ Id: 'Target0', Arn: { 'Fn::GetAtt': [ecsHandlerId, 'Arn'] } }),
      Match.objectLike({ Id: 'Target1', Arn: { 'Fn::GetAtt': [rdsHandlerId, 'Arn'] } }),
    ],
  });

  // Each handler has its own execution role, which holds only its own target's permission.
  template.resourceCountIs('AWS::IAM::Role', 2);
  const resources = template.toJSON().Resources;
  const ecsRoleId = resources[ecsHandlerId].Properties.Role['Fn::GetAtt'][0];
  const rdsRoleId = resources[rdsHandlerId].Properties.Role['Fn::GetAtt'][0];
  expect(ecsRoleId).not.toEqual(rdsRoleId);
  template.hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: {
      Statement: [{ Action: 'ecs:UpdateService', Effect: 'Allow', Resource: '*' }],
      Version: '2012-10-17',
    },
    Roles: [{ Ref: ecsRoleId }],
  });
  template.hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: {
      Statement: [{ Action: 'rds:CreateDBSnapshot', Effect: 'Allow', Resource: '*' }],
      Version: '2012-10-17',
    },
    Roles: [{ Ref: rdsRoleId }],
  });

  // No shared-function warning when the flag isn't set.
  Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('.*awsApiSharedFunction.*'));
});

test.each([true, false])('targets share one function and role when the dedicated-function flag is disabled (createNewPoliciesWithAddToRolePolicy: %s)', (createNewPolicies) => {
  // GIVEN
  const app = new App({
    context: {
      [cxapi.EVENTS_TARGETS_AWS_API_DEDICATED_FUNCTION]: false,
      [cxapi.LAMBDA_CREATE_NEW_POLICIES_WITH_ADDTOROLEPOLICY]: createNewPolicies,
    },
  });
  const stack = new Stack(app);
  const rule = new events.Rule(stack, 'Rule', {
    schedule: events.Schedule.expression('rate(15 minutes)'),
  });

  // WHEN
  rule.addTarget(new targets.AwsApi({
    service: 'ECS',
    action: 'updateService',
  }));
  rule.addTarget(new targets.AwsApi({
    service: 'RDS',
    action: 'createDBSnapshot',
  }));

  // THEN
  const template = Template.fromStack(stack);
  template.resourceCountIs('AWS::Lambda::Function', 1);
  template.hasResourceProperties('AWS::Lambda::Function', {
    Environment: Match.absent(),
  });
  template.hasResourceProperties('AWS::Events::Rule', {
    Targets: [
      Match.objectLike({ Id: 'Target0', Arn: { 'Fn::GetAtt': ['AWSb4cf1abd4e4f4bc699441af7ccd9ec371511E620', 'Arn'] } }),
      Match.objectLike({ Id: 'Target1', Arn: { 'Fn::GetAtt': ['AWSb4cf1abd4e4f4bc699441af7ccd9ec371511E620', 'Arn'] } }),
    ],
  });

  // The shared role gets one policy per statement when createNewPoliciesWithAddToRolePolicy
  // is enabled, and one default policy with both statements when it is disabled.
  const ecsStatement = { Action: 'ecs:UpdateService', Effect: 'Allow', Resource: '*' };
  const rdsStatement = { Action: 'rds:CreateDBSnapshot', Effect: 'Allow', Resource: '*' };
  if (createNewPolicies) {
    template.resourceCountIs('AWS::IAM::Policy', 2);
    template.hasResourceProperties('AWS::IAM::Policy', { PolicyDocument: { Statement: [ecsStatement] } });
    template.hasResourceProperties('AWS::IAM::Policy', { PolicyDocument: { Statement: [rdsStatement] } });
  } else {
    template.resourceCountIs('AWS::IAM::Policy', 1);
    template.hasResourceProperties('AWS::IAM::Policy', { PolicyDocument: { Statement: [ecsStatement, rdsStatement] } });
  }
});

test('the handler is not pinned when the service or action is a token', () => {
  // GIVEN
  const app = new App({
    context: {
      [cxapi.EVENTS_TARGETS_AWS_API_DEDICATED_FUNCTION]: true,
    },
  });
  const stack = new Stack(app);
  const rule = new events.Rule(stack, 'Rule', {
    schedule: events.Schedule.expression('rate(15 minutes)'),
  });
  const actionParam = new CfnParameter(stack, 'ActionParameter');

  // WHEN
  rule.addTarget(new targets.AwsApi({
    service: 'ECS',
    action: actionParam.valueAsString,
    policyStatement: new iam.PolicyStatement({
      actions: ['ecs:UpdateService'],
      resources: ['*'],
    }),
  }));

  // THEN
  // Only the known service is pinned; the token action is left out.
  const template = Template.fromStack(stack);
  template.hasResourceProperties('AWS::Lambda::Function', {
    Environment: { Variables: { ALLOWED_SERVICE: 'ECS', ALLOWED_ACTION: Match.absent() } },
  });
});

test('the handler has no allowed-call environment when both service and action are tokens', () => {
  // GIVEN
  const app = new App({
    context: {
      [cxapi.EVENTS_TARGETS_AWS_API_DEDICATED_FUNCTION]: true,
    },
  });
  const stack = new Stack(app);
  const rule = new events.Rule(stack, 'Rule', {
    schedule: events.Schedule.expression('rate(15 minutes)'),
  });
  const serviceParam = new CfnParameter(stack, 'ServiceParameter');
  const actionParam = new CfnParameter(stack, 'ActionParameter');

  // WHEN
  rule.addTarget(new targets.AwsApi({
    service: serviceParam.valueAsString,
    action: actionParam.valueAsString,
    policyStatement: new iam.PolicyStatement({
      actions: ['ecs:UpdateService'],
      resources: ['*'],
    }),
  }));

  // THEN
  Template.fromStack(stack).hasResourceProperties('AWS::Lambda::Function', {
    Environment: Match.absent(),
  });
});

test('the handler is pinned to the action only when the service is a token', () => {
  // GIVEN
  const app = new App({
    context: {
      [cxapi.EVENTS_TARGETS_AWS_API_DEDICATED_FUNCTION]: true,
    },
  });
  const stack = new Stack(app);
  const rule = new events.Rule(stack, 'Rule', {
    schedule: events.Schedule.expression('rate(15 minutes)'),
  });
  const serviceParam = new CfnParameter(stack, 'ServiceParameter');

  // WHEN
  rule.addTarget(new targets.AwsApi({
    service: serviceParam.valueAsString,
    action: 'updateService',
    policyStatement: new iam.PolicyStatement({
      actions: ['ecs:UpdateService'],
      resources: ['*'],
    }),
  }));

  // THEN
  // Only the known action is pinned; the token service is left out.
  Template.fromStack(stack).hasResourceProperties('AWS::Lambda::Function', {
    Environment: { Variables: { ALLOWED_ACTION: 'updateService', ALLOWED_SERVICE: Match.absent() } },
  });
});

test.each([true, false])('with policy statement (dedicated function: %s)', (dedicatedFunction) => {
  // GIVEN
  const app = new App({
    context: {
      [cxapi.EVENTS_TARGETS_AWS_API_DEDICATED_FUNCTION]: dedicatedFunction,
    },
  });
  const stack = new Stack(app);
  const rule = new events.Rule(stack, 'Rule', {
    schedule: events.Schedule.expression('rate(15 minutes)'),
  });

  // WHEN
  rule.addTarget(new targets.AwsApi({
    service: 'service',
    action: 'action',
    policyStatement: new iam.PolicyStatement({
      actions: ['s3:GetObject'],
      resources: ['arn:aws:s3:::my-bucket/my-object'],
    }),
  }));

  // THEN
  const template = Template.fromStack(stack);
  const handlerId = dedicatedFunction
    // The dedicated handler is pinned to its configured service and action.
    ? template.getResourceId('AWS::Lambda::Function', {
      Properties: { Environment: { Variables: { ALLOWED_SERVICE: 'service', ALLOWED_ACTION: 'action' } } },
    })
    : 'AWSb4cf1abd4e4f4bc699441af7ccd9ec371511E620';

  template.hasResourceProperties('AWS::Events::Rule', {
    Targets: [
      {
        Arn: { 'Fn::GetAtt': [handlerId, 'Arn'] },
        Id: 'Target0',
        Input: JSON.stringify({ // No `policyStatement`
          service: 'service',
          action: 'action',
        }),
      },
    ],
  });

  template.hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: {
      Statement: [
        {
          Action: 's3:GetObject',
          Effect: 'Allow',
          Resource: 'arn:aws:s3:::my-bucket/my-object',
        },
      ],
      Version: '2012-10-17',
    },
  });
});

test.each([true, false])('with service not in AWS SDK (dedicated function: %s)', (dedicatedFunction) => {
  // GIVEN
  const app = new App({
    context: {
      [cxapi.EVENTS_TARGETS_AWS_API_DEDICATED_FUNCTION]: dedicatedFunction,
    },
  });
  const stack = new Stack(app);
  const rule = new events.Rule(stack, 'Rule', {
    schedule: events.Schedule.expression('rate(15 minutes)'),
  });
  const awsApi = new targets.AwsApi({
    service: 'no-such-service',
    action: 'no-such-action',
    policyStatement: new iam.PolicyStatement({
      actions: ['s3:GetObject'],
      resources: ['arn:aws:s3:::my-bucket/my-object'],
    }),
  });

  // WHEN
  rule.addTarget(awsApi);

  // THEN
  Annotations.fromStack(stack).hasWarning('*', 'Service no-such-service does not exist in the AWS SDK. Check the list of available services and actions from https://docs.aws.amazon.com/AWSJavaScriptSDK/latest/index.html [ack: @aws-cdk/aws-events-targets:no-such-serviceDoesNotExist]');
});
