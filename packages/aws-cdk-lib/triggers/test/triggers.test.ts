import { Template } from '../../assertions';
import * as lambda from '../../aws-lambda';
import * as sns from '../../aws-sns';
import { App, Duration, Lazy, Stack, Validations } from '../../core';
import * as triggers from '../lib';

const THE_RUNTIME = new lambda.Runtime('node99.x', lambda.RuntimeFamily.NODEJS, {
  supportsInlineCode: true,
});

function testStack() {
  const stack = new Stack();
  Validations.of(stack).acknowledge(
    { id: 'CloudFormation-Validate::W3030', reason: 'Tests intentionally use a bogus runtime' },
  );
  return stack;
}

test('minimal trigger function', () => {
  // GIVEN
  const stack = testStack();

  // WHEN
  new triggers.TriggerFunction(stack, 'MyTrigger', {
    handler: 'index.handler',
    runtime: THE_RUNTIME,
    code: lambda.Code.fromInline('foo'),
  });

  // THEN
  const template = Template.fromStack(stack);
  template.hasResourceProperties('AWS::Lambda::Function', {});
  template.hasResourceProperties('Custom::Trigger', {
    HandlerArn: { Ref: 'MyTriggerCurrentVersion8802742B72295cabb31be670d73807d916cd8e38' },
  });
});

test('before/after', () => {
  // GIVEN
  const stack = testStack();
  const topic1 = new sns.Topic(stack, 'Topic1');
  const topic2 = new sns.Topic(stack, 'Topic2');
  const topic3 = new sns.Topic(stack, 'Topic3');
  const topic4 = new sns.Topic(stack, 'Topic4');

  // WHEN
  const myTrigger = new triggers.TriggerFunction(stack, 'MyTrigger', {
    runtime: THE_RUNTIME,
    code: lambda.Code.fromInline('zoo'),
    handler: 'index.handler',

    // through props
    executeAfter: [topic1],
    executeBefore: [topic3],
  });

  // through methods
  myTrigger.executeBefore(topic4);
  myTrigger.executeAfter(topic2);

  // THEN
  const triggerId = 'MyTrigger5A0C728D';
  const topic1Id = 'Topic198E71B3E';
  const topic2Id = 'Topic269377B75';
  const topic3Id = 'Topic3DEAE47A7';
  const topic4Id = 'Topic4F5C0CEE2';

  const template = Template.fromStack(stack);
  const resources = template.toJSON().Resources;

  const dependsOn = (sourceId: string, targetId: string) => {
    expect(resources[sourceId].DependsOn).toContain(targetId);
  };

  dependsOn(triggerId, topic1Id);
  dependsOn(triggerId, topic2Id);
  dependsOn(topic3Id, triggerId);
  dependsOn(topic4Id, triggerId);
});

test('multiple functions', () => {
  // GIVEN
  const stack = testStack();

  // WHEN
  new triggers.TriggerFunction(stack, 'MyTrigger', {
    handler: 'index.handler',
    runtime: THE_RUNTIME,
    code: lambda.Code.fromInline('foo'),
  });

  new triggers.TriggerFunction(stack, 'MySecondTrigger', {
    handler: 'index.handler',
    runtime: THE_RUNTIME,
    code: lambda.Code.fromInline('bar'),
  });

  // THEN
  const template = Template.fromStack(stack);
  const roles = template.findResources('AWS::IAM::Role');
  const triggerIamRole = roles.AWSCDKTriggerCustomResourceProviderCustomResourceProviderRoleE18FAF0A;
  expect(triggerIamRole.Properties.Policies[0].PolicyDocument.Statement.length).toBe(2);
});

test('minimal trigger', () => {
  // GIVEN
  const stack = testStack();

  const func = new lambda.Function(stack, 'MyFunction', {
    handler: 'index.handler',
    runtime: THE_RUNTIME,
    code: lambda.Code.fromInline('foo'),
  });

  // WHEN
  new triggers.Trigger(stack, 'MyTrigger', {
    handler: func,
  });

  // THEN
  const template = Template.fromStack(stack);
  template.hasResourceProperties('AWS::Lambda::Function', {});
  template.hasResourceProperties('Custom::Trigger', {
    HandlerArn: { Ref: 'MyFunctionCurrentVersion197490AF59d1c466d521624079e3bb96ed594215' },
    ExecuteOnHandlerChange: true,
  });
});

test('trigger with optional properties', () => {
  // GIVEN
  const stack = testStack();

  const func = new lambda.Function(stack, 'MyFunction', {
    handler: 'index.handler',
    runtime: THE_RUNTIME,
    code: lambda.Code.fromInline('foo'),
  });

  // WHEN
  new triggers.Trigger(stack, 'MyTrigger', {
    handler: func,
    timeout: Duration.minutes(10),
    invocationType: triggers.InvocationType.EVENT,
    executeOnHandlerChange: false,
  });

  // THEN
  const template = Template.fromStack(stack);
  template.hasResourceProperties('AWS::Lambda::Function', {});
  template.hasResourceProperties('Custom::Trigger', {
    HandlerArn: { Ref: 'MyFunctionCurrentVersion197490AF59d1c466d521624079e3bb96ed594215' },
    Timeout: '600000',
    InvocationType: 'Event',
    ExecuteOnHandlerChange: false,
  });
});

describe('providerTimeout', () => {
  function providerTimeout(stack: Stack): number[] {
    const functions = Template.fromStack(stack).findResources('AWS::Lambda::Function');
    return Object.entries(functions)
      .filter(([logicalId]) => logicalId.startsWith('AWSCDKTriggerCustomResourceProviderCustomResourceProvider'))
      .map(([, resource]) => resource.Properties.Timeout);
  }

  // The bundled CloudFormation schema still caps Timeout at 900 seconds
  // although AWS Lambda now accepts up to 1,800 seconds.
  function allowTimeoutOver15Minutes(stack: Stack) {
    Validations.of(stack).acknowledge(
      { id: 'CloudFormation-Validate::E3717', reason: 'AWS Lambda supports a timeout of up to 30 minutes' },
    );
  }

  function handler(stack: Stack, id: string) {
    return new lambda.Function(stack, id, {
      handler: 'index.handler',
      runtime: THE_RUNTIME,
      code: lambda.Code.fromInline('foo'),
    });
  }

  test('defaults to 15 minutes', () => {
    // GIVEN
    const stack = testStack();

    // WHEN
    new triggers.Trigger(stack, 'MyTrigger', { handler: handler(stack, 'MyFunction') });

    // THEN
    expect(providerTimeout(stack)).toEqual([900]);
  });

  test('sets the timeout of the provider function', () => {
    // GIVEN
    const stack = testStack();
    allowTimeoutOver15Minutes(stack);

    // WHEN
    new triggers.Trigger(stack, 'MyTrigger', {
      handler: handler(stack, 'MyFunction'),
      timeout: Duration.minutes(30),
      providerTimeout: Duration.minutes(30),
    });

    // THEN
    expect(providerTimeout(stack)).toEqual([1800]);
  });

  test('can be lower than the default', () => {
    // GIVEN
    const stack = testStack();

    // WHEN
    new triggers.Trigger(stack, 'MyTrigger', {
      handler: handler(stack, 'MyFunction'),
      providerTimeout: Duration.minutes(5),
    });

    // THEN
    expect(providerTimeout(stack)).toEqual([300]);
  });

  test('uses the largest value across the triggers in the stack', () => {
    // GIVEN
    const stack = testStack();
    allowTimeoutOver15Minutes(stack);
    const func = handler(stack, 'MyFunction');

    // WHEN
    new triggers.Trigger(stack, 'First', { handler: func });
    new triggers.Trigger(stack, 'Second', { handler: func, providerTimeout: Duration.minutes(25) });
    new triggers.Trigger(stack, 'Third', { handler: func, providerTimeout: Duration.minutes(20) });

    // THEN
    expect(providerTimeout(stack)).toEqual([1500]);
  });

  test('counts a trigger without providerTimeout as 15 minutes', () => {
    // GIVEN
    const stack = testStack();
    const func = handler(stack, 'MyFunction');

    // WHEN
    new triggers.Trigger(stack, 'First', { handler: func });
    new triggers.Trigger(stack, 'Second', { handler: func, providerTimeout: Duration.minutes(5) });

    // THEN
    expect(providerTimeout(stack)).toEqual([900]);
  });

  test('is set by TriggerFunction', () => {
    // GIVEN
    const stack = testStack();
    allowTimeoutOver15Minutes(stack);

    // WHEN
    new triggers.TriggerFunction(stack, 'MyTrigger', {
      handler: 'index.handler',
      runtime: THE_RUNTIME,
      code: lambda.Code.fromInline('foo'),
      timeout: Duration.minutes(30),
      providerTimeout: Duration.minutes(30),
    });

    // THEN
    expect(providerTimeout(stack)).toEqual([1800]);
  });

  test('applies to each stack separately', () => {
    // GIVEN
    const app = new App();
    const stack1 = new Stack(app, 'Stack1');
    const stack2 = new Stack(app, 'Stack2');
    for (const stack of [stack1, stack2]) {
      Validations.of(stack).acknowledge(
        { id: 'CloudFormation-Validate::W3030', reason: 'Tests intentionally use a bogus runtime' },
      );
      allowTimeoutOver15Minutes(stack);
    }

    // WHEN
    new triggers.Trigger(stack1, 'MyTrigger', {
      handler: handler(stack1, 'MyFunction'),
      providerTimeout: Duration.minutes(30),
    });
    new triggers.Trigger(stack2, 'MyTrigger', { handler: handler(stack2, 'MyFunction') });

    // THEN
    expect(providerTimeout(stack1)).toEqual([1800]);
    expect(providerTimeout(stack2)).toEqual([900]);
  });

  test('fails when providerTimeout is a token', () => {
    // GIVEN
    const stack = testStack();

    // THEN
    expect(() => new triggers.Trigger(stack, 'MyTrigger', {
      handler: handler(stack, 'MyFunction'),
      providerTimeout: Duration.seconds(Lazy.number({ produce: () => 1800 })),
    })).toThrow(/providerTimeout cannot be a token/);
  });
});
