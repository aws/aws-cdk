import * as events from 'aws-cdk-lib/aws-events';
import * as cdk from 'aws-cdk-lib';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';

const app = new cdk.App({
  postCliContext: {
    '@aws-cdk/aws-lambda:useCdkManagedLogGroup': false,
    '@aws-cdk/aws-lambda:createNewPoliciesWithAddToRolePolicy': false,
    // All AwsApi targets in the stack share one function and one execution role (legacy behaviour).
    '@aws-cdk/aws-events-targets:awsApiDedicatedFunction': false,
  },
});

class AwsApiSharedFunction extends cdk.Stack {
  public parameterUnderTest: StringParameter;

  constructor(scope: cdk.App, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // Two rules, each with an AwsApi target. With the flag off they share one
    // Lambda function and one execution role.
    const scheduleRule = new events.Rule(this, 'ScheduleRule', {
      schedule: events.Schedule.cron({
        hour: '0',
        minute: '0',
      }),
    });

    scheduleRule.addTarget(new targets.AwsApi({
      service: 'ECS',
      action: 'updateService',
      parameters: {
        service: 'cool-service',
        forceNewDeployment: true,
      },
    }));

    // A custom rule & target to update an SSM Parameter. In assertions a custom
    // event is fired to update the parameter value and the new value is asserted.
    this.parameterUnderTest = new StringParameter(this, 'TestParameter', {
      parameterName: '/cdk-integ/aws-event-targets/aws-api-shared-function/default-param',
      stringValue: 'default-value',
    });

    const updateSsmRule = new events.Rule(this, 'UpdateSSMRule', {
      eventPattern: {
        source: ['cdk.integ'],
        detailType: ['SSMUpdateParameter'],
        detail: {
          Name: [this.parameterUnderTest.parameterName],
        },
      },
    });
    updateSsmRule.node.addDependency(this.parameterUnderTest);

    updateSsmRule.addTarget(new targets.AwsApi({
      service: 'SSM',
      action: 'putParameter',
      parameters: {
        Name: events.EventField.fromPath('$.detail.Name'),
        Value: events.EventField.fromPath('$.detail.Value'),
        Overwrite: true,
      },
    }));
  }
}

const stack = new AwsApiSharedFunction(app, 'aws-cdk-aws-api-shared-function-integ');

const test = new IntegTest(app, 'aws-api-shared-function-integ', {
  testCases: [stack],
});

const putEvent = test.assertions
  .awsApiCall('EventBridge', 'putEvents', {
    Entries: [{
      Source: 'cdk.integ',
      DetailType: 'SSMUpdateParameter',
      Detail: JSON.stringify({
        Name: stack.parameterUnderTest.parameterName,
        Value: 'new-value',
      }),
    }],
  });

putEvent.provider.addToRolePolicy({
  Effect: 'Allow',
  Action: ['events:PutEvents'],
  Resource: ['*'],
});

putEvent.next(
  test.assertions
    .awsApiCall('SSM', 'getParameter', {
      Name: stack.parameterUnderTest.parameterName,
    }, ['Parameter.Value'])
    .assertAtPath('Parameter.Value', ExpectedResult.stringLikeRegexp('new-value'))
    .waitForAssertions({ totalTimeout: cdk.Duration.minutes(1) }),
);

app.synth();
