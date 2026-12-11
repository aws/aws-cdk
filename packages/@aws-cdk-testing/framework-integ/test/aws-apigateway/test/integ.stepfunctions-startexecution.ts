import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as cdk from 'aws-cdk-lib';
import { ExpectedResult, IntegTest, Match } from '@aws-cdk/integ-tests-alpha';
import * as apigw from 'aws-cdk-lib/aws-apigateway';

const app = new cdk.App();
const stack = new cdk.Stack(app, 'aws-cdk-aws-apigateway-stepfunctions-startexecution');

const api = new apigw.RestApi(stack, 'my-rest-api');
const passTask = new sfn.Pass(stack, 'passTask', {
  inputPath: '$.body.somekey',
});

const stateMachine: sfn.IStateMachine = new sfn.StateMachine(stack, 'StateMachine', {
  definitionBody: sfn.DefinitionBody.fromChainable(passTask),
  stateMachineType: sfn.StateMachineType.EXPRESS,
});

const methodOptions = {
  methodResponses: [
    {
      statusCode: '200',
      responseParameters: {
        'method.response.header.Access-Control-Allow-Origin': true,
      },
    },
  ],
};

const integrationOptions = {
  integrationResponses: [
    {
      responseParameters: {
        'method.response.header.Access-Control-Allow-Origin': "'*'",
      },
      statusCode: '200',
    },
  ],
};

const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine, integrationOptions);
api.root.addMethod('GET', integ, methodOptions);
api.root.addMethod('POST', integ, methodOptions);

const integTest = new IntegTest(app, 'aws-apigateway-stepfunctions-startexecution', {
  testCases: [
    stack,
  ],
  // Deploys the previous snapshot first and then updates it, the way an app picks up a new CDK version.
  stackUpdateWorkflow: true,
});

// This API has no request context, so the template skips its request-context block.
const invoke = integTest.assertions.httpApiCall(api.url, {
  method: 'POST',
  body: JSON.stringify({ somekey: 'hello' }),
  headers: { 'Content-Type': 'application/json' },
});
invoke.expect(ExpectedResult.objectLike({
  status: 200,
  body: Match.objectLike({ status: 'SUCCEEDED', output: '"hello"' }),
}));

app.synth();
