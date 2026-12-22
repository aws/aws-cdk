import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import type { Construct } from 'constructs';
import * as apigw from 'aws-cdk-lib/aws-apigateway';

class StepFunctionsRestApiDeploymentStack extends cdk.Stack {
  public readonly stage: apigw.Stage;

  constructor(scope: Construct) {
    super(scope, 'StepFunctionsRestApiDeploymentStack');

    // A workflow over the request the integration forwards. It greets a path parameter, the body field `name`,
    // or a stranger, and carries the body, a header, authorizer identity, query string and request context through.
    const greet = new sfn.Pass(this, 'Greet', {
      parameters: {
        greeting: sfn.JsonPath.format('Hello, {}!', sfn.JsonPath.stringAt('$.body.name')),
        body: sfn.JsonPath.objectAt('$.body'),
        querystring: sfn.JsonPath.objectAt('$.querystring'),
        displayName: sfn.JsonPath.stringAt("$.header['x-display-name']"),
        userAgent: sfn.JsonPath.stringAt('$.requestContext.userAgent'),
        caller: sfn.JsonPath.stringAt('$.authorizer.userId'),
        principalId: sfn.JsonPath.stringAt('$.requestContext.authorizerPrincipalId'),
        requestedBy: sfn.JsonPath.format(
          '{} as [{}] in account [{}]',
          sfn.JsonPath.stringAt('$.requestContext.userAgent'),
          sfn.JsonPath.stringAt('$.requestContext.userArn'),
          sfn.JsonPath.stringAt('$.requestContext.accountId'),
        ),
      },
    });
    const finish = new sfn.Pass(this, 'Finish', {
      parameters: {
        message: sfn.JsonPath.stringAt('$.greeting'),
        body: sfn.JsonPath.objectAt('$.body'),
        querystring: sfn.JsonPath.objectAt('$.querystring'),
        displayName: sfn.JsonPath.stringAt('$.displayName'),
        userAgent: sfn.JsonPath.stringAt('$.userAgent'),
        caller: sfn.JsonPath.stringAt('$.caller'),
        principalId: sfn.JsonPath.stringAt('$.principalId'),
        requestedBy: sfn.JsonPath.stringAt('$.requestedBy'),
      },
    });
    const greetStranger = new sfn.Pass(this, 'GreetStranger', {
      parameters: {
        // The body is written as JSON text, so the test can compare the exact value that arrived.
        message: sfn.JsonPath.format('Hello, stranger! You sent {}', sfn.JsonPath.jsonToString(sfn.JsonPath.objectAt('$.body'))),
      },
    });

    const greetPath = new sfn.Pass(this, 'GreetPath', {
      parameters: {
        message: sfn.JsonPath.format('Oh, you are trying a new path {}, eh?', sfn.JsonPath.stringAt('$.path.name')),
      },
    });

    // An empty or non-JSON body has no `name`, so it gets the stranger greeting.
    const hasName = new sfn.Choice(this, 'HasName')
      .when(sfn.Condition.isPresent('$.body.name'), greet.next(finish))
      .otherwise(greetStranger);

    // Only the `/{name}` resource forwards path parameters.
    const hasPath = new sfn.Choice(this, 'HasPath')
      .when(sfn.Condition.isPresent('$.path.name'), greetPath)
      .otherwise(hasName);

    const stateMachine = new sfn.StateMachine(this, 'StateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(hasPath),
      stateMachineType: sfn.StateMachineType.EXPRESS,
    });

    // A REQUEST authorizer that copies the `x-display-name` request header into the principal ID and
    // the authorizer context, so the workflow can read it via `$.authorizer.userId` and the request context.
    const authFn = new lambda.Function(this, 'AuthFn', {
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: 'index.handler',
      code: lambda.Code.fromInline([
        'exports.handler = async (event) => {',
        '  const h = {};',
        '  for (const k in (event.headers || {})) h[k.toLowerCase()] = event.headers[k];',
        "  const name = h['x-display-name'] || 'anonymous';",
        '  return {',
        '    principalId: name,',
        "    policyDocument: { Version: '2012-10-17', Statement: [{ Action: 'execute-api:Invoke', Effect: 'Allow', Resource: event.methodArn }] },",
        '    context: { userId: name },',
        '  };',
        '};',
      ].join('\n')),
    });
    const authorizer = new apigw.RequestAuthorizer(this, 'Authorizer', {
      handler: authFn,
      identitySources: [apigw.IdentitySource.header('x-display-name')],
      resultsCacheTtl: cdk.Duration.seconds(0),
    });

    const api = new apigw.StepFunctionsRestApi(this, 'StepFunctionsRestApi', {
      cloudWatchRole: true,
      stateMachine: stateMachine,
      headers: true,
      path: false,
      querystring: true,
      authorizer: true,
      requestContext: {
        accountId: true,
        userArn: true,
        userAgent: true,
        authorizerPrincipalId: true,
      },
      defaultMethodOptions: {
        authorizationType: apigw.AuthorizationType.CUSTOM,
        authorizer,
      },
    });
    api.root.addResource('{name}').addMethod('POST', apigw.StepFunctionsIntegration.startExecution(stateMachine, { path: true }));

    // A workflow that fails on a field the request does not have. The States.Runtime cause quotes
    // the state input, which carries the caller's body, so the error response must escape it.
    const failingStateMachine = new sfn.StateMachine(this, 'FailingStateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(new sfn.Pass(this, 'ReadMissing', {
        parameters: { missing: sfn.JsonPath.stringAt('$.body.missing') },
      })),
      stateMachineType: sfn.StateMachineType.EXPRESS,
    });
    api.root.addResource('fail').addMethod('POST', apigw.StepFunctionsIntegration.startExecution(failingStateMachine));

    // A Fail state with no cause, so the error response has to render the missing cause as an empty string.
    const noCauseStateMachine = new sfn.StateMachine(this, 'NoCauseStateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(new sfn.Fail(this, 'FailWithoutCause', { error: 'NoCause' })),
      stateMachineType: sfn.StateMachineType.EXPRESS,
    });
    api.root.addResource('fail-no-cause').addMethod('POST', apigw.StepFunctionsIntegration.startExecution(noCauseStateMachine));
    this.stage = api.deploymentStage;

    new cdk.CfnOutput(this, 'ApiEndpoint', {
      value: api.url,
    });
  }
}

const app = new cdk.App();
const testCase = new StepFunctionsRestApiDeploymentStack(app);

const integ = new IntegTest(app, 'step-functions-restapi', {
  testCases: [testCase],
});

const url = testCase.stage.urlForPath('/');

// A simple body with a query string: the greeting is built from the body field, the caller
// identity from the authorizer, the query string, and the User-Agent (requestContext) all
// flow through to the result.
const invoke = integ.assertions.httpApiCall(`${url}?q=hello`, {
  method: 'POST',
  body: JSON.stringify({ name: 'there' }),
  headers: { 'Content-Type': 'application/json', 'x-display-name': 'alice', 'User-Agent': 'integ-test/1.0' },
});
invoke.expect(ExpectedResult.objectLike({
  status: 200,
  body: Match.objectLike({
    message: 'Hello, there!',
    body: { name: 'there' },
    querystring: { q: 'hello' },
    displayName: 'alice',
    userAgent: 'integ-test/1.0',
    caller: 'alice',
    principalId: 'alice',
    // Under the REQUEST authorizer `userArn` and `accountId` are unset, so they render empty.
    requestedBy: 'integ-test/1.0 as [] in account []',
  }),
}));

// A nested body: `$.body` keeps its object shape, so a nested field survives the mapping.
const invokeNested = integ.assertions.httpApiCall(url, {
  method: 'POST',
  body: JSON.stringify({ name: 'who dis?', details: { team: 'cdk' } }),
  headers: { 'Content-Type': 'application/json', 'x-display-name': 'bob' },
});
invokeNested.expect(ExpectedResult.objectLike({
  status: 200,
  body: Match.objectLike({
    message: 'Hello, who dis?!',
    body: { name: 'who dis?', details: { team: 'cdk' } },
    caller: 'bob',
  }),
}));

// A raw body, because JSON.stringify would drop the trailing zeros. Each number stays a number.
const invokeDecimal = integ.assertions.httpApiCall(url, {
  method: 'POST',
  body: '{"name":"n","whole":10,"zeros":10.00,"cents":10.01}',
  headers: { 'Content-Type': 'application/json', 'x-display-name': 'frank' },
});
invokeDecimal.expect(ExpectedResult.objectLike({
  status: 200,
  body: Match.objectLike({ body: { name: 'n', whole: 10, zeros: 10, cents: 10.01 } }),
}));

// An empty body carries no `name`, so the workflow greets a stranger.
const invokeEmpty = integ.assertions.httpApiCall(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-display-name': 'carol' },
});
invokeEmpty.expect(ExpectedResult.objectLike({
  status: 200,
  body: Match.objectLike({ message: 'Hello, stranger! You sent {}' }),
}));

// A body that is not JSON carries no `name`, so the workflow greets a stranger.
const invokePlain = integ.assertions.httpApiCall(url, {
  method: 'POST',
  body: 'just plain text',
  headers: { 'Content-Type': 'application/json', 'x-display-name': 'dave' },
});
invokePlain.expect(ExpectedResult.objectLike({
  status: 200,
  body: Match.objectLike({ message: 'Hello, stranger! You sent "just plain text"' }),
}));

// These values arrive unchanged through the body, query string, header, authorizer and request context
// (both the principal ID and the User-Agent).
// The authorizer copies the header into the principal ID, so the same value also goes through the request context.
// The value is also sent as a query string name, the one parameter name a caller fully controls.
const quoted = 'O\'Brien says "hi" \\ bye';
const invokeQuoted = integ.assertions.httpApiCall(`${url}?q=${encodeURIComponent(quoted)}&${encodeURIComponent(quoted)}=named`, {
  method: 'POST',
  body: JSON.stringify({ name: quoted }),
  headers: { 'Content-Type': 'application/json', 'x-display-name': quoted, 'User-Agent': quoted },
});
invokeQuoted.expect(ExpectedResult.objectLike({
  status: 200,
  body: Match.objectLike({
    message: `Hello, ${quoted}!`,
    querystring: { q: quoted, [quoted]: 'named' },
    displayName: quoted,
    // The template must not escape the User-Agent a second time.
    userAgent: quoted,
    caller: quoted,
    principalId: quoted,
  }),
}));

// The quoted value above arrives intact whether or not API Gateway escapes the User-Agent before
// the template reads it. This value tells the two apart: its literal text is made only of valid JSON
// escape sequences, so it arrives intact only if API Gateway escapes it first. Otherwise the template
// would use it as it is and the workflow would read a newline, a quote and an `A` instead.
const escapesOnly = 'C:\\new \\"x\\" \\u0041';
const invokeEscapes = integ.assertions.httpApiCall(url, {
  method: 'POST',
  body: JSON.stringify({ name: 'escapes' }),
  headers: { 'Content-Type': 'application/json', 'x-display-name': 'heidi', 'User-Agent': escapesOnly },
});
invokeEscapes.expect(ExpectedResult.objectLike({
  status: 200,
  body: Match.objectLike({ userAgent: escapesOnly }),
}));

// A path parameter takes the path branch of the workflow.
// API Gateway passes path values still URL-encoded, so this one uses plain characters.
const invokePath = integ.assertions.httpApiCall(testCase.stage.urlForPath('/scenic-route'), {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-display-name': 'erin' },
});
invokePath.expect(ExpectedResult.objectLike({
  status: 200,
  body: Match.objectLike({ message: 'Oh, you are trying a new path scenic-route, eh?' }),
}));

// A failed execution returns its error and cause as valid JSON, even when the cause quotes a body
// value with quotes and backslashes in it.
const invokeFail = integ.assertions.httpApiCall(testCase.stage.urlForPath('/fail'), {
  method: 'POST',
  body: JSON.stringify({ name: quoted }),
  headers: { 'Content-Type': 'application/json', 'x-display-name': 'grace' },
});
invokeFail.expect(ExpectedResult.objectLike({
  status: 500,
  body: Match.objectLike({
    error: 'States.Runtime',
    cause: Match.stringLikeRegexp('could not be found in the input .*O\'Brien says \\\\"hi\\\\" '),
  }),
}));

// A failed execution without a cause still returns valid JSON, with an empty cause.
const invokeFailNoCause = integ.assertions.httpApiCall(testCase.stage.urlForPath('/fail-no-cause'), {
  method: 'POST',
  body: JSON.stringify({ name: 'nocause' }),
  headers: { 'Content-Type': 'application/json', 'x-display-name': 'ivan' },
});
invokeFailNoCause.expect(ExpectedResult.objectLike({
  status: 500,
  body: Match.objectLike({ error: 'NoCause', cause: '' }),
}));

// Run the calls one after another. Sent together, they can go over an account's Lambda concurrency limit.
invoke
  .next(invokeNested)
  .next(invokeDecimal)
  .next(invokeEmpty)
  .next(invokePlain)
  .next(invokeQuoted)
  .next(invokeEscapes)
  .next(invokePath)
  .next(invokeFail)
  .next(invokeFailNoCause);

app.synth();
