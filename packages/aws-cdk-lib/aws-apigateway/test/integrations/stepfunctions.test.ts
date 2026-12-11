import { Match, Template } from '../../../assertions';
import * as sfn from '../../../aws-stepfunctions';
import { StateMachine, StateMachineType } from '../../../aws-stepfunctions';
import * as cdk from '../../../core';
import * as apigw from '../../lib';

describe('StepFunctionsIntegration', () => {
  describe('startExecution', () => {
    test('minimal setup', () => {
      // GIVEN
      const { stack, api, stateMachine } = givenSetup();

      // WHEN
      const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine);
      api.root.addMethod('GET', integ);

      // THEN
      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        ResourceId: {
          'Fn::GetAtt': [
            'myrestapiBAC2BF45',
            'RootResourceId',
          ],
        },
        RestApiId: {
          Ref: 'myrestapiBAC2BF45',
        },
        AuthorizationType: 'NONE',
        Integration: {
          IntegrationHttpMethod: 'POST',
          IntegrationResponses: getIntegrationResponse(),
          Type: 'AWS',
          Uri: {
            'Fn::Join': [
              '',
              [
                'arn:',
                {
                  Ref: 'AWS::Partition',
                },
                ':apigateway:',
                {
                  Ref: 'AWS::Region',
                },
                ':states:action/StartSyncExecution',
              ],
            ],
          },
          PassthroughBehavior: 'NEVER',
          RequestTemplates: {
            'application/json': {
              'Fn::Join': [
                '',
                [
                  "## Velocity Template used for API Gateway request mapping template\n##\n## This template forwards the request body, header, path, and querystring\n## to the execution input of the state machine.\n##\n## \"@@\" is used here as a placeholder for '\"' to avoid using escape characters.\n\n#set($inputString = '')\n#set($includeHeaders = false)\n#set($includeQueryString = true)\n#set($includePath = true)\n#set($includeAuthorizer = false)\n#set($allParams = $input.params())\n{\n    \"stateMachineArn\": \"",
                  {
                    Ref: 'StateMachine2E01A3A5',
                  },
                  "\",\n\n    #set($inputString = \"$inputString,@@body@@: $input.body\")\n\n    #if ($includeHeaders)\n        #set($inputString = \"$inputString, @@header@@:{\")\n        #foreach($paramName in $allParams.header.keySet())\n            #set($inputString = \"$inputString @@$paramName@@: @@$util.escapeJavaScript($allParams.header.get($paramName))@@\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n        \n    #end\n\n    #if ($includeQueryString)\n        #set($inputString = \"$inputString, @@querystring@@:{\")\n        #foreach($paramName in $allParams.querystring.keySet())\n            #set($inputString = \"$inputString @@$paramName@@: @@$util.escapeJavaScript($allParams.querystring.get($paramName))@@\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n\n    #if ($includePath)\n        #set($inputString = \"$inputString, @@path@@:{\")\n        #foreach($paramName in $allParams.path.keySet())\n            #set($inputString = \"$inputString @@$paramName@@: @@$util.escapeJavaScript($allParams.path.get($paramName))@@\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n    \n    #if ($includeAuthorizer)\n        #set($inputString = \"$inputString, @@authorizer@@:{\")\n        ## Cognito user pool authorizers nest the token claims under $context.authorizer.claims,\n        ## while Lambda authorizers expose their context values directly on $context.authorizer.\n        ## The keySet() check keeps a Lambda authorizer context value named \"claims\" on the fallback path.\n        #if ($context.authorizer.claims && $context.authorizer.claims.keySet())\n            #foreach($paramName in $context.authorizer.claims.keySet())\n                #set($inputString = \"$inputString @@$paramName@@: @@$util.escapeJavaScript($context.authorizer.claims.get($paramName))@@\")\n                #if($foreach.hasNext)\n                    #set($inputString = \"$inputString,\")\n                #end\n            #end\n        #else\n            #foreach($paramName in $context.authorizer.keySet())\n                #set($inputString = \"$inputString @@$paramName@@: @@$util.escapeJavaScript($context.authorizer.get($paramName))@@\")\n                #if($foreach.hasNext)\n                    #set($inputString = \"$inputString,\")\n                #end\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n\n    #set($requestContext = \"\")\n    ## Check if the request context should be included as part of the execution input\n    #if($requestContext && !$requestContext.empty)\n        #set($inputString = \"$inputString,\")\n        #set($inputString = \"$inputString @@requestContext@@: $requestContext\")\n    #end\n\n    #set($inputString = \"$inputString}\")\n    #set($inputString = $inputString.replaceAll(\"@@\",'\"'))\n    #set($len = $inputString.length() - 1)\n    \"input\": \"{$util.escapeJavaScript($inputString.substring(1,$len)).replaceAll(\"\\\\'\",\"'\")}\"\n}\n",
                ],
              ],
            },
          },
        },
      });
    });

    test('headers are NOT included by default', () => {
      // GIVEN
      const { stack, api, stateMachine } = givenSetup();

      // WHEN
      const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine);
      api.root.addMethod('GET', integ);

      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          RequestTemplates: {
            'application/json': {
              'Fn::Join': [
                '',
                [
                  Match.stringLikeRegexp('includeHeaders = false'),
                  { Ref: 'StateMachine2E01A3A5' },
                  Match.anyValue(),
                ],
              ],
            },
          },
        },
      });
    });

    test('headers are included when specified by the integration', () => {
      // GIVEN
      const { stack, api, stateMachine } = givenSetup();

      // WHEN
      const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine, {
        headers: true,
      });
      api.root.addMethod('GET', integ);

      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          RequestTemplates: {
            'application/json': {
              'Fn::Join': [
                '',
                [
                  Match.stringLikeRegexp('#set\\(\\$includeHeaders = true\\)'),
                  { Ref: 'StateMachine2E01A3A5' },
                  Match.anyValue(),
                ],
              ],
            },
          },
        },
      });
    });

    test('querystring and path are included by default', () => {
      // GIVEN
      const { stack, api, stateMachine } = givenSetup();

      // WHEN
      const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine);
      api.root.addMethod('GET', integ);

      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          RequestTemplates: {
            'application/json': {
              'Fn::Join': [
                '',
                [
                  Match.stringLikeRegexp('#set\\(\\$includeQueryString = true\\)'),
                  { Ref: 'StateMachine2E01A3A5' },
                  Match.anyValue(),
                ],
              ],
            },
          },
        },
      });

      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          RequestTemplates: {
            'application/json': {
              'Fn::Join': [
                '',
                [
                  Match.stringLikeRegexp('#set\\(\\$includePath = true\\)'),
                  { Ref: 'StateMachine2E01A3A5' },
                  Match.anyValue(),
                ],
              ],
            },
          },
        },
      });
    });

    test('querystring and path are false when specified by the integration', () => {
      // GIVEN
      const { stack, api, stateMachine } = givenSetup();

      // WHEN
      const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine, {
        querystring: false,
        path: false,
      });
      api.root.addMethod('GET', integ);

      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          RequestTemplates: {
            'application/json': {
              'Fn::Join': [
                '',
                [
                  Match.stringLikeRegexp('#set\\(\\$includeQueryString = false\\)'),
                  { Ref: 'StateMachine2E01A3A5' },
                  Match.anyValue(),
                ],
              ],
            },
          },
        },
      });

      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          RequestTemplates: {
            'application/json': {
              'Fn::Join': [
                '',
                [
                  Match.stringLikeRegexp('#set\\(\\$includePath = false\\)'),
                  { Ref: 'StateMachine2E01A3A5' },
                  Match.anyValue(),
                ],
              ],
            },
          },
        },
      });
    });

    test('request context is NOT included by default', () => {
      // GIVEN
      const { stack, api, stateMachine } = givenSetup();

      // WHEN
      const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine, {});
      api.root.addMethod('GET', integ);

      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          RequestTemplates: {
            'application/json': {
              'Fn::Join': [
                '',
                [
                  Match.anyValue(),
                  { Ref: 'StateMachine2E01A3A5' },
                  Match.stringLikeRegexp('#set\\(\\$requestContext = \"\"\\)'),
                ],
              ],
            },
          },
        },
      });
    });

    test('request context is included when specified by the integration', () => {
      // GIVEN
      const { stack, api, stateMachine } = givenSetup();

      // WHEN
      const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine, {
        requestContext: {
          accountId: true,
        },
      });
      api.root.addMethod('GET', integ);

      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          RequestTemplates: {
            'application/json': {
              'Fn::Join': [
                '',
                [
                  Match.anyValue(),
                  { Ref: 'StateMachine2E01A3A5' },
                  Match.stringLikeRegexp('#set\\(\\$requestContext = \"{@@accountId@@:@@\\$context.identity.accountId@@}\"'),
                ],
              ],
            },
          },
        },
      });
    });

    test('authorizer context is included when specified by the integration', () => {
      // GIVEN
      const { stack, api, stateMachine } = givenSetup();

      // WHEN
      const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine, {
        authorizer: true,
      });
      api.root.addMethod('GET', integ);

      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        Integration: {
          RequestTemplates: {
            'application/json': {
              'Fn::Join': [
                '',
                [
                  Match.stringLikeRegexp('#set\\(\\$includeAuthorizer = true\\)'),
                  { Ref: 'StateMachine2E01A3A5' },
                  Match.anyValue(),
                ],
              ],
            },
          },
        },
      });
    });

    test('authorizer context uses Cognito claims when present and falls back to the authorizer keys', () => {
      // GIVEN
      const { stack, api, stateMachine } = givenSetup();

      // WHEN
      const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine, {
        authorizer: true,
      });
      api.root.addMethod('GET', integ);

      // THEN
      const methods = Template.fromStack(stack).findResources('AWS::ApiGateway::Method');
      const [method] = Object.values(methods);
      const requestTemplate: string = method.Properties.Integration.RequestTemplates['application/json']['Fn::Join'][1]
        .filter((part: unknown) => typeof part === 'string')
        .join('');

      // Cognito user pool authorizers: claims are read from $context.authorizer.claims
      const claimsCheck = requestTemplate.indexOf('#if ($context.authorizer.claims && $context.authorizer.claims.keySet())');
      const claimsLoop = requestTemplate.indexOf('#foreach($paramName in $context.authorizer.claims.keySet())');
      const claimsValue = requestTemplate.indexOf('@@$paramName@@: @@$util.escapeJavaScript($context.authorizer.claims.get($paramName))@@');
      // Lambda (and other) authorizers: keys are read from $context.authorizer as before
      const fallback = requestTemplate.indexOf('#else', claimsValue);
      const keysLoop = requestTemplate.indexOf('#foreach($paramName in $context.authorizer.keySet())');
      const keysValue = requestTemplate.indexOf('@@$paramName@@: @@$util.escapeJavaScript($context.authorizer.get($paramName))@@');

      expect(claimsCheck).toBeGreaterThan(-1);
      expect(claimsLoop).toBeGreaterThan(claimsCheck);
      expect(claimsValue).toBeGreaterThan(claimsLoop);
      expect(fallback).toBeGreaterThan(claimsValue);
      expect(keysLoop).toBeGreaterThan(fallback);
      expect(keysValue).toBeGreaterThan(keysLoop);
    });

    test('works for imported RestApi', () => {
      const stack = new cdk.Stack();
      const api = apigw.RestApi.fromRestApiAttributes(stack, 'RestApi', {
        restApiId: 'imported-rest-api-id',
        rootResourceId: 'imported-root-resource-id',
      });

      const passTask = new sfn.Pass(stack, 'passTask', {
        inputPath: '$.somekey',
      });

      const stateMachine: sfn.IStateMachine = new StateMachine(stack, 'StateMachine', {
        definitionBody: sfn.DefinitionBody.fromChainable(passTask),
        stateMachineType: sfn.StateMachineType.EXPRESS,
      });

      api.root.addMethod('ANY', apigw.StepFunctionsIntegration.startExecution(stateMachine));

      Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
        ResourceId: 'imported-root-resource-id',
        RestApiId: 'imported-rest-api-id',
      });
    });

    test('fingerprint is not computed when stateMachineName is not specified', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const restapi = new apigw.RestApi(stack, 'RestApi');
      const method = restapi.root.addMethod('ANY');

      const passTask = new sfn.Pass(stack, 'passTask', {
        inputPath: '$.somekey',
      });

      const stateMachine: sfn.IStateMachine = new StateMachine(stack, 'StateMachine', {
        definitionBody: sfn.DefinitionBody.fromChainable(passTask),
        stateMachineType: sfn.StateMachineType.EXPRESS,
      });

      const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine);

      // WHEN
      const bindResult = integ.bind(method);

      // THEN
      expect(bindResult?.deploymentToken).toBeUndefined();
    });

    test('bind works for integration with imported State Machine', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const restapi = new apigw.RestApi(stack, 'RestApi');
      const method = restapi.root.addMethod('ANY');
      const stateMachine: sfn.IStateMachine = StateMachine.fromStateMachineArn(stack, 'MyStateMachine', 'arn:aws:states:region:account:stateMachine:MyStateMachine');
      const integration = apigw.StepFunctionsIntegration.startExecution(stateMachine, {});

      // WHEN
      const bindResult = integration.bind(method);

      // the deployment token should be defined since the function name
      // should be a literal string.
      expect(bindResult?.deploymentToken).toEqual('{"stateMachineName":"StateMachine-c8adc83b19e793491b1c6ea0fd8b46cd9f32e592fc"}');
    });

    test('fails integration if State Machine is not of type EXPRESS', () => {
      // GIVEN
      const stack = new cdk.Stack();
      const restapi = new apigw.RestApi(stack, 'RestApi');
      const method = restapi.root.addMethod('ANY');
      const stateMachine: sfn.StateMachine = new StateMachine(stack, 'StateMachine', {
        definitionBody: sfn.DefinitionBody.fromChainable(new sfn.Pass(stack, 'passTask')),
        stateMachineType: StateMachineType.STANDARD,
      });
      const integration = apigw.StepFunctionsIntegration.startExecution(stateMachine);

      // WHEN + THEN
      expect(() => integration.bind(method))
        .toThrow(/State Machine must be of type "EXPRESS". Please use StateMachineType.EXPRESS as the stateMachineType/);
    });
  });

  test('addMethod is not susceptible to false sharing of arrays', () => {
    // GIVEN
    const { stack, api, stateMachine } = givenSetup();

    // WHEN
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

    // THEN - the MethodResponses arrays have 4 elements instead of 8
    // (This is still incorrect because 200 occurs multiple times, but that's a separate
    // issue with a non-straightforward solution)
    Template.fromStack(stack).resourceCountIs('AWS::ApiGateway::Method', 2);
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'GET',
      MethodResponses: [
        {
          ResponseParameters: {
            'method.response.header.Access-Control-Allow-Origin': true,
          },
          StatusCode: '200',
        },
        {
          ResponseModels: {
            'application/json': 'Empty',
          },
          StatusCode: '200',
        },
        {
          ResponseModels: {
            'application/json': 'Error',
          },
          StatusCode: '400',
        },
        {
          ResponseModels: {
            'application/json': 'Error',
          },
          StatusCode: '500',
        },
      ],
      Integration: {
        IntegrationResponses: [
          {
            ResponseParameters: {
              'method.response.header.Access-Control-Allow-Origin': "'*'",
            },
            StatusCode: '200',
          },
        ],
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'POST',
      MethodResponses: [
        {
          ResponseParameters: {
            'method.response.header.Access-Control-Allow-Origin': true,
          },
          StatusCode: '200',
        },
        {
          ResponseModels: {
            'application/json': 'Empty',
          },
          StatusCode: '200',
        },
        {
          ResponseModels: {
            'application/json': 'Error',
          },
          StatusCode: '400',
        },
        {
          ResponseModels: {
            'application/json': 'Error',
          },
          StatusCode: '500',
        },
      ],
      Integration: {
        IntegrationResponses: [
          {
            ResponseParameters: {
              'method.response.header.Access-Control-Allow-Origin': "'*'",
            },
            StatusCode: '200',
          },
        ],
      },
    });
  });

  test('default method responses are not created when useDefaultMethodResponses is false', () => {
    // GIVEN
    const { stack, api, stateMachine } = givenSetup();

    // WHEN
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
      useDefaultMethodResponses: false,
    };

    const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine, integrationOptions);
    api.root.addMethod('GET', integ, methodOptions);

    // THEN
    Template.fromStack(stack).resourceCountIs('AWS::ApiGateway::Method', 1);
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'GET',
      MethodResponses: [
        {
          ResponseParameters: {
            'method.response.header.Access-Control-Allow-Origin': true,
          },
          StatusCode: '200',
        },
      ],
    });
  });
});

function givenSetup() {
  const stack = new cdk.Stack();
  const api = new apigw.RestApi(stack, 'my-rest-api');
  const passTask = new sfn.Pass(stack, 'passTask', {
    inputPath: '$.somekey',
  });

  const stateMachine: sfn.IStateMachine = new StateMachine(stack, 'StateMachine', {
    definitionBody: sfn.DefinitionBody.fromChainable(passTask),
    stateMachineType: sfn.StateMachineType.EXPRESS,
  });

  return { stack, api, stateMachine };
}

function getIntegrationResponse() {
  const errorResponse = [
    {
      SelectionPattern: '4\\d{2}',
      StatusCode: '400',
      ResponseTemplates: {
        'application/json': `{
            "error": "Bad request!"
          }`,
      },
    },
    {
      SelectionPattern: '5\\d{2}',
      StatusCode: '500',
      ResponseTemplates: {
        'application/json': `{
          "error": "$input.path('$.error')"
        }`,
      },
    },
  ];

  const integResponse = [
    {
      StatusCode: '200',
      ResponseTemplates: {
        'application/json': [
          '#set($inputRoot = $input.path(\'$\'))',
          '#if($input.path(\'$.status\').toString().equals("FAILED"))',
          '#set($context.responseOverride.status = 500)',
          '{',
          '"error": "$input.path(\'$.error\')",',
          '"cause": "$input.path(\'$.cause\')"',
          '}',
          '#else',
          '$input.path(\'$.output\')',
          '#end',
        ].join('\n'),
      },
    },
    ...errorResponse,
  ];

  return integResponse;
}
