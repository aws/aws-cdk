import { App, Duration, Stack } from 'aws-cdk-lib';
import type { Action } from '../../connect-flow-builder';
import {
  AuthenticateParticipant,
  CheckSegmentMembershipForCustomerProfile,
  DisconnectParticipant,
  DurationValue,
  EndFlowExecution,
  ExternalToolInvocationType,
  FlowContent,
  GetCustomerProfileRecommendations,
  InvokeExternalTool,
  LoadExternalToolResult,
  ParameterValue,
  StartExistingMessageProcessing,
  UserPoolValue,
} from '../../connect-flow-builder';

let stack: Stack;
let end: DisconnectParticipant;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack');
  end = new DisconnectParticipant(stack, 'End', { identifier: 'Disconnect' });
});

/**
 * Render the flow that starts at `startAction` and pick out the one action
 * under test, so assertions read against the flow language.
 */
function renderAction(startAction: Action): any {
  const content = JSON.parse(stack.resolve(FlowContent.forFlow(startAction).render()));
  return content.Actions[0];
}

describe('CheckSegmentMembershipForCustomerProfile', () => {
  function check(): CheckSegmentMembershipForCustomerProfile {
    return new CheckSegmentMembershipForCustomerProfile(stack, 'Check', {
      profileId: ParameterValue.fromJsonPath('$.Customer.ProfileId'),
      segmentName: ParameterValue.fromString('vip'),
    });
  }

  test('renders the profile, the segment and both branches', () => {
    const vip = new EndFlowExecution(stack, 'Vip', { identifier: 'Vip' });
    const action = check();
    action.whenInSegment(vip);
    action.whenNotInSegment(end);
    action.next(end);

    expect(renderAction(action).Parameters).toEqual({
      ProfileRequestData: { ProfileId: '$.Customer.ProfileId', SegmentName: 'vip' },
    });
    expect(renderAction(action).Transitions).toEqual({
      NextAction: 'Disconnect',
      Conditions: [
        { NextAction: 'Vip', Condition: { Operator: 'Equals', Operands: ['True'] } },
        { NextAction: 'Disconnect', Condition: { Operator: 'Equals', Operands: ['False'] } },
      ],
      Errors: [{ NextAction: 'Disconnect', ErrorType: 'NoMatchingError' }],
    });
  });

  test('fails when a branch is not routed', () => {
    const action = check();
    action.whenInSegment(end);
    action.next(end);

    expect(() => renderAction(action)).toThrow(/whenNotInSegment\(\) was not called/);
  });

  test('fails when a branch is routed twice', () => {
    const action = check();
    action.whenInSegment(end);

    expect(() => action.whenInSegment(end)).toThrow(/call whenInSegment\(\) only once/);
  });
});

describe('GetCustomerProfileRecommendations', () => {
  test('renders every parameter and both required errors', () => {
    const recommend = new GetCustomerProfileRecommendations(stack, 'Recommend', {
      profileId: ParameterValue.fromJsonPath('$.Customer.ProfileId'),
      recommenderName: 'next-best-offer',
      maxResults: 3,
      context: { channel: ParameterValue.fromString('voice') },
      recommendationAttributes: ['name', 'price'],
    });
    recommend.next(end);

    expect(renderAction(recommend).Parameters).toEqual({
      ProfileId: '$.Customer.ProfileId',
      RecommenderName: 'next-best-offer',
      MaxResults: '3',
      Context: { channel: 'voice' },
      RecommendationAttributes: ['name', 'price'],
    });
    expect(renderAction(recommend).Transitions.Errors.map((e: any) => e.ErrorType)).toEqual([
      'NoMatchingError', 'NoneFoundError',
    ]);
  });
});

describe('InvokeExternalTool', () => {
  test('renders a synchronous invocation without an explicit type', () => {
    const invoke = new InvokeExternalTool(stack, 'Invoke', {
      applicationName: ParameterValue.fromString('orders'),
      toolName: ParameterValue.fromString('getOrder'),
      input: { orderId: ParameterValue.fromJsonPath('$.Attributes.orderId') },
      invocationTimeLimit: DurationValue.of(Duration.seconds(5)),
    });
    invoke.next(end);

    expect(renderAction(invoke).Parameters).toEqual({
      ApplicationName: 'orders',
      ToolName: 'getOrder',
      Input: { orderId: '$.Attributes.orderId' },
      InvocationTimeLimitSeconds: '5',
    });
    expect(renderAction(invoke).Transitions.Errors).toEqual([
      { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
    ]);
  });

  test('renders an asynchronous invocation', () => {
    const invoke = new InvokeExternalTool(stack, 'Invoke', {
      applicationName: ParameterValue.fromString('orders'),
      toolName: ParameterValue.fromString('getOrder'),
      invocationTimeLimit: DurationValue.of(Duration.seconds(30)),
      invocationType: ExternalToolInvocationType.ASYNCHRONOUS,
    });
    invoke.next(end);

    expect(renderAction(invoke).Parameters.InvocationType).toEqual('ASYNCHRONOUS');
  });
});

describe('LoadExternalToolResult', () => {
  test('renders the invocation id and both required errors', () => {
    const load = new LoadExternalToolResult(stack, 'Load', {
      invocationId: ParameterValue.fromJsonPath('$.ExternalTool.InvocationId'),
    });
    load.next(end);

    expect(renderAction(load).Parameters).toEqual({ ExternalToolInvocationId: '$.ExternalTool.InvocationId' });
    expect(renderAction(load).Transitions.Errors.map((e: any) => e.ErrorType)).toEqual([
      'NoMatchingError', 'InProgress',
    ]);
  });
});

describe('AuthenticateParticipant', () => {
  const props = {
    userPool: UserPoolValue.fromString('arn:aws:cognito-idp:us-east-1:111122223333:userpool/us-east-1_EXAMPLE'),
    appClientId: ParameterValue.fromString('client'),
    profileObjectTypeName: ParameterValue.fromString('CognitoIdentity'),
    timeLimit: DurationValue.of(Duration.minutes(5)),
  };

  test('renders the configuration, the opt-out branch and both required errors', () => {
    const optedOut = new EndFlowExecution(stack, 'OptedOut', { identifier: 'OptedOut' });
    const auth = new AuthenticateParticipant(stack, 'Auth', props);
    auth.whenOptedOut(optedOut);
    auth.next(end);

    expect(renderAction(auth).Parameters).toEqual({
      CognitoConfiguration: {
        UserPoolArn: 'arn:aws:cognito-idp:us-east-1:111122223333:userpool/us-east-1_EXAMPLE',
        AppClientId: 'client',
      },
      CustomerProfilesConfiguration: { ObjectTypeName: 'CognitoIdentity' },
      TimeLimitMinutes: '5',
    });
    expect(renderAction(auth).Transitions).toEqual({
      NextAction: 'Disconnect',
      Conditions: [{ NextAction: 'OptedOut', Condition: { Operator: 'Equals', Operands: ['OptedOut'] } }],
      Errors: [
        { NextAction: 'Disconnect', ErrorType: 'NoMatchingError' },
        { NextAction: 'Disconnect', ErrorType: 'TimeLimitExceeded' },
      ],
    });
  });

  test('fails when the opt-out branch is not routed', () => {
    const auth = new AuthenticateParticipant(stack, 'Auth', props);
    auth.next(end);

    expect(() => renderAction(auth)).toThrow(/whenOptedOut\(\) was not called/);
  });
});

describe('StartExistingMessageProcessing', () => {
  test('renders the processing timeout in seconds and both required errors', () => {
    const process = new StartExistingMessageProcessing(stack, 'Process', {
      processingTimeout: DurationValue.of(Duration.minutes(5)),
    });
    process.next(end);

    expect(renderAction(process).Parameters).toEqual({ ProcessingTimeoutSeconds: '300' });
    expect(renderAction(process).Transitions.Errors.map((e: any) => e.ErrorType)).toEqual([
      'NoMatchingError', 'TimeLimitExceeded',
    ]);
  });
});
