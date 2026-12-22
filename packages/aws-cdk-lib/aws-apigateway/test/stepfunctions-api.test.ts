import { Match, Template } from '../../assertions';
import * as sfn from '../../aws-stepfunctions';
import { StateMachine, DefinitionBody } from '../../aws-stepfunctions';
import * as cdk from '../../core';
import * as apigw from '../lib';
import { StepFunctionsIntegration } from '../lib';

describe('Step Functions api', () => {
  test('StepFunctionsRestApi defines correct REST API resources', () => {
    // GIVEN
    const { stack, stateMachine } = givenSetup();

    // WHEN
    const api = whenCondition(stack, stateMachine);

    expect(() => {
      api.root.addResource('not allowed');
    }).toThrow();

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'ANY',
      MethodResponses: getMethodResponse(),
      AuthorizationType: 'NONE',
      RestApiId: {
        Ref: 'StepFunctionsRestApiC6E3E883',
      },
      ResourceId: {
        'Fn::GetAtt': [
          'StepFunctionsRestApiC6E3E883',
          'RootResourceId',
        ],
      },
      Integration: {
        Credentials: {
          'Fn::GetAtt': [
            'StepFunctionsRestApiANYStartSyncExecutionRole425C03BB',
            'Arn',
          ],
        },
        IntegrationHttpMethod: 'POST',
        IntegrationResponses: getIntegrationResponse(),
        RequestTemplates: {
          'application/json': {
            'Fn::Join': [
              '',
              [
                "## Velocity Template used for API Gateway request mapping template\n##\n## This template forwards the request body, header, path, and querystring\n## to the execution input of the state machine.\n##\n## Request names and values are inserted as JSON strings built with a real\n## double-quote held in $q and escaped with $util.escapeJavaScript, so a value\n## always renders as JSON string content rather than JSON structure.\n\n#set($inputString = '')\n#set($includeHeaders = false)\n#set($includeQueryString = true)\n#set($includePath = true)\n#set($includeAuthorizer = false)\n#set($includeRequestContext = false)\n#set($allParams = $input.params())\n#set($q = '\"')\n## A map of the enabled request context names to their $context values, filled in at synth time.\n## https://velocity.apache.org/engine/1.7/user-guide.html#set\n#set($rcFields = {})\n## The request context fields whose $context values API Gateway has already escaped. Only fields\n## that a deployed integration test shows API Gateway escaping belong here.\n#set($preEscapedFields = ['userAgent'])\n## Matches text that can go between JSON double-quotes as it is: no control characters, and no\n## \" or \\ other than as part of a JSON escape sequence.\n#set($jsonStringContent = '^(?:[^\"\\\\\\p{Cntrl}]|\\\\[\"\\\\/bfnrt]|\\\\u[0-9a-fA-F]{4})*$')\n{\n    \"stateMachineArn\": \"",
                {
                  Ref: 'StateMachine2E01A3A5',
                },
                "\",\n\n    ## Body is emitted as the parsed JSON value, so $.body keeps its object shape.\n    #set($body = $input.json('$'))\n    #set($inputString = \"$inputString,${q}body${q}: $body\")\n\n    #if ($includeHeaders)\n        #set($inputString = \"$inputString, ${q}header${q}:{\")\n        ## https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-mapping-template-reference.html#util-template-reference\n        #foreach($paramName in $allParams.header.keySet())\n            ## #set skips a null value, so reset before each escape.\n            ## https://velocity.apache.org/engine/1.7/user-guide.html#set\n            #set($escapedName = '')\n            #set($escapedVal = '')\n            #set($escapedName = $util.escapeJavaScript($paramName).replaceAll(\"\\\\'\",\"'\"))\n            #set($escapedVal = $util.escapeJavaScript($allParams.header.get($paramName)).replaceAll(\"\\\\'\",\"'\"))\n            #set($inputString = \"$inputString ${q}$escapedName${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n        \n    #end\n\n    #if ($includeQueryString)\n        #set($inputString = \"$inputString, ${q}querystring${q}:{\")\n        #foreach($paramName in $allParams.querystring.keySet())\n            #set($escapedName = '')\n            #set($escapedVal = '')\n            #set($escapedName = $util.escapeJavaScript($paramName).replaceAll(\"\\\\'\",\"'\"))\n            #set($escapedVal = $util.escapeJavaScript($allParams.querystring.get($paramName)).replaceAll(\"\\\\'\",\"'\"))\n            #set($inputString = \"$inputString ${q}$escapedName${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n\n    #if ($includePath)\n        #set($inputString = \"$inputString, ${q}path${q}:{\")\n        #foreach($paramName in $allParams.path.keySet())\n            #set($escapedName = '')\n            #set($escapedVal = '')\n            #set($escapedName = $util.escapeJavaScript($paramName).replaceAll(\"\\\\'\",\"'\"))\n            #set($escapedVal = $util.escapeJavaScript($allParams.path.get($paramName)).replaceAll(\"\\\\'\",\"'\"))\n            #set($inputString = \"$inputString ${q}$escapedName${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n    \n    #if ($includeAuthorizer)\n        #set($inputString = \"$inputString, ${q}authorizer${q}:{\")\n        #foreach($paramName in $context.authorizer.keySet())\n            #set($escapedName = '')\n            #set($escapedVal = '')\n            #set($escapedName = $util.escapeJavaScript($paramName).replaceAll(\"\\\\'\",\"'\"))\n            #set($escapedVal = $util.escapeJavaScript($context.authorizer.get($paramName)).replaceAll(\"\\\\'\",\"'\"))\n            #set($inputString = \"$inputString ${q}$escapedName${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n\n    #if ($includeRequestContext)\n        #set($inputString = \"$inputString, ${q}requestContext${q}:{\")\n        ## Loop the map keys and read each value with get(key).\n        ## https://velocity.apache.org/engine/1.7/user-guide.html#foreach-loop\n        #foreach($key in $rcFields.keySet())\n            #set($escapedVal = '')\n            #set($escapedVal = $util.escapeJavaScript($rcFields.get($key)).replaceAll(\"\\\\'\",\"'\"))\n            ## API Gateway already escapes some values (such as userAgent), and escaping\n            ## is not idempotent, so escaping those again would add a backslash before each escaped\n            ## character. Such a value is used as it is, but only when it is already safe JSON string\n            ## content: every \" and \\ belongs to a JSON escape sequence and there are no control\n            ## characters. Any other value keeps the escaped form above.\n            #if($preEscapedFields.contains($key))\n                #set($rawVal = '')\n                #set($rawVal = $rcFields.get($key).replaceAll(\"\\\\'\",\"'\"))\n                #if($rawVal.matches($jsonStringContent))\n                    #set($escapedVal = $rawVal)\n                #end\n            #end\n            #set($inputString = \"$inputString ${q}$key${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n\n\n    #set($inputString = \"$inputString}\")\n    #set($len = $inputString.length() - 1)\n    \"input\": \"{$util.escapeJavaScript($inputString.substring(1,$len)).replaceAll(\"\\\\'\",\"'\")}\"\n}\n",
              ],
            ],
          },
        },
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
      },
    });
  });

  test('StepFunctionsExecutionIntegration on a method', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const api = new apigw.RestApi(stack, 'Api');
    const stateMachine = new sfn.StateMachine(stack, 'StateMachine', {
      stateMachineType: sfn.StateMachineType.EXPRESS,
      definitionBody: DefinitionBody.fromChainable(new sfn.Pass(stack, 'Pass')),
    });

    // WHEN
    api.root.addResource('sfn').addMethod('POST', StepFunctionsIntegration.startExecution(stateMachine));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'POST',
      MethodResponses: getMethodResponse(),
      Integration: {
        Credentials: {
          'Fn::GetAtt': [
            'ApisfnPOSTStartSyncExecutionRole8E8879B0',
            'Arn',
          ],
        },
        IntegrationHttpMethod: 'POST',
        IntegrationResponses: getIntegrationResponse(),
        RequestTemplates: {
          'application/json': {
            'Fn::Join': [
              '',
              [
                "## Velocity Template used for API Gateway request mapping template\n##\n## This template forwards the request body, header, path, and querystring\n## to the execution input of the state machine.\n##\n## Request names and values are inserted as JSON strings built with a real\n## double-quote held in $q and escaped with $util.escapeJavaScript, so a value\n## always renders as JSON string content rather than JSON structure.\n\n#set($inputString = '')\n#set($includeHeaders = false)\n#set($includeQueryString = true)\n#set($includePath = true)\n#set($includeAuthorizer = false)\n#set($includeRequestContext = false)\n#set($allParams = $input.params())\n#set($q = '\"')\n## A map of the enabled request context names to their $context values, filled in at synth time.\n## https://velocity.apache.org/engine/1.7/user-guide.html#set\n#set($rcFields = {})\n## The request context fields whose $context values API Gateway has already escaped. Only fields\n## that a deployed integration test shows API Gateway escaping belong here.\n#set($preEscapedFields = ['userAgent'])\n## Matches text that can go between JSON double-quotes as it is: no control characters, and no\n## \" or \\ other than as part of a JSON escape sequence.\n#set($jsonStringContent = '^(?:[^\"\\\\\\p{Cntrl}]|\\\\[\"\\\\/bfnrt]|\\\\u[0-9a-fA-F]{4})*$')\n{\n    \"stateMachineArn\": \"",
                {
                  Ref: 'StateMachine2E01A3A5',
                },
                "\",\n\n    ## Body is emitted as the parsed JSON value, so $.body keeps its object shape.\n    #set($body = $input.json('$'))\n    #set($inputString = \"$inputString,${q}body${q}: $body\")\n\n    #if ($includeHeaders)\n        #set($inputString = \"$inputString, ${q}header${q}:{\")\n        ## https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-mapping-template-reference.html#util-template-reference\n        #foreach($paramName in $allParams.header.keySet())\n            ## #set skips a null value, so reset before each escape.\n            ## https://velocity.apache.org/engine/1.7/user-guide.html#set\n            #set($escapedName = '')\n            #set($escapedVal = '')\n            #set($escapedName = $util.escapeJavaScript($paramName).replaceAll(\"\\\\'\",\"'\"))\n            #set($escapedVal = $util.escapeJavaScript($allParams.header.get($paramName)).replaceAll(\"\\\\'\",\"'\"))\n            #set($inputString = \"$inputString ${q}$escapedName${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n        \n    #end\n\n    #if ($includeQueryString)\n        #set($inputString = \"$inputString, ${q}querystring${q}:{\")\n        #foreach($paramName in $allParams.querystring.keySet())\n            #set($escapedName = '')\n            #set($escapedVal = '')\n            #set($escapedName = $util.escapeJavaScript($paramName).replaceAll(\"\\\\'\",\"'\"))\n            #set($escapedVal = $util.escapeJavaScript($allParams.querystring.get($paramName)).replaceAll(\"\\\\'\",\"'\"))\n            #set($inputString = \"$inputString ${q}$escapedName${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n\n    #if ($includePath)\n        #set($inputString = \"$inputString, ${q}path${q}:{\")\n        #foreach($paramName in $allParams.path.keySet())\n            #set($escapedName = '')\n            #set($escapedVal = '')\n            #set($escapedName = $util.escapeJavaScript($paramName).replaceAll(\"\\\\'\",\"'\"))\n            #set($escapedVal = $util.escapeJavaScript($allParams.path.get($paramName)).replaceAll(\"\\\\'\",\"'\"))\n            #set($inputString = \"$inputString ${q}$escapedName${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n    \n    #if ($includeAuthorizer)\n        #set($inputString = \"$inputString, ${q}authorizer${q}:{\")\n        #foreach($paramName in $context.authorizer.keySet())\n            #set($escapedName = '')\n            #set($escapedVal = '')\n            #set($escapedName = $util.escapeJavaScript($paramName).replaceAll(\"\\\\'\",\"'\"))\n            #set($escapedVal = $util.escapeJavaScript($context.authorizer.get($paramName)).replaceAll(\"\\\\'\",\"'\"))\n            #set($inputString = \"$inputString ${q}$escapedName${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n\n    #if ($includeRequestContext)\n        #set($inputString = \"$inputString, ${q}requestContext${q}:{\")\n        ## Loop the map keys and read each value with get(key).\n        ## https://velocity.apache.org/engine/1.7/user-guide.html#foreach-loop\n        #foreach($key in $rcFields.keySet())\n            #set($escapedVal = '')\n            #set($escapedVal = $util.escapeJavaScript($rcFields.get($key)).replaceAll(\"\\\\'\",\"'\"))\n            ## API Gateway already escapes some values (such as userAgent), and escaping\n            ## is not idempotent, so escaping those again would add a backslash before each escaped\n            ## character. Such a value is used as it is, but only when it is already safe JSON string\n            ## content: every \" and \\ belongs to a JSON escape sequence and there are no control\n            ## characters. Any other value keeps the escaped form above.\n            #if($preEscapedFields.contains($key))\n                #set($rawVal = '')\n                #set($rawVal = $rcFields.get($key).replaceAll(\"\\\\'\",\"'\"))\n                #if($rawVal.matches($jsonStringContent))\n                    #set($escapedVal = $rawVal)\n                #end\n            #end\n            #set($inputString = \"$inputString ${q}$key${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n\n\n    #set($inputString = \"$inputString}\")\n    #set($len = $inputString.length() - 1)\n    \"input\": \"{$util.escapeJavaScript($inputString.substring(1,$len)).replaceAll(\"\\\\'\",\"'\")}\"\n}\n",
              ],
            ],
          },
        },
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
      },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: 'states:StartSyncExecution',
            Effect: 'Allow',
            Resource: {
              Ref: 'StateMachine2E01A3A5',
            },
          },
        ],
        Version: '2012-10-17',
      },
      Roles: [
        {
          Ref: 'ApisfnPOSTStartSyncExecutionRole8E8879B0',
        },
      ],
    });
  });

  test('default method responses are not created when useDefaultMethodResponses is false', () => {
    // GIVEN
    const { stack, stateMachine } = givenSetup();

    // WHEN
    new apigw.StepFunctionsRestApi(stack, 'StepFunctionsRestApi', {
      stateMachine: stateMachine,
      useDefaultMethodResponses: false,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'ANY',
      MethodResponses: Match.absent(),
    });
  });

  test('fails if options.defaultIntegration is set', () => {
    // GIVEN
    const { stack, stateMachine } = givenSetup();

    const httpURL: string = 'https://foo/bar';

    // WHEN & THEN
    expect(() => new apigw.StepFunctionsRestApi(stack, 'StepFunctionsRestApi', {
      stateMachine: stateMachine,
      defaultIntegration: new apigw.HttpIntegration(httpURL),
    })).toThrow(/Cannot specify \"defaultIntegration\" since Step Functions integration is automatically defined/);
  });

  test('fails if State Machine is not of type EXPRESS', () => {
    // GIVEN
    const stack = new cdk.Stack();

    const passTask = new sfn.Pass(stack, 'passTask', {
      inputPath: '$.somekey',
    });

    const stateMachine: sfn.IStateMachine = new StateMachine(stack, 'StateMachine', {
      definitionBody: DefinitionBody.fromChainable(passTask),
      stateMachineType: sfn.StateMachineType.STANDARD,
    });

    // WHEN & THEN
    expect(() => new apigw.StepFunctionsRestApi(stack, 'StepFunctionsRestApi', {
      stateMachine: stateMachine,
    })).toThrow(/State Machine must be of type "EXPRESS". Please use StateMachineType.EXPRESS as the stateMachineType/);
  });
});

function givenSetup() {
  const stack = new cdk.Stack();

  const passTask = new sfn.Pass(stack, 'passTask', {
    inputPath: '$.somekey',
  });

  const stateMachine: sfn.IStateMachine = new StateMachine(stack, 'StateMachine', {
    definitionBody: DefinitionBody.fromChainable(passTask),
    stateMachineType: sfn.StateMachineType.EXPRESS,
  });

  return { stack, stateMachine };
}

function whenCondition(stack: cdk.Stack, stateMachine: sfn.IStateMachine) {
  const api = new apigw.StepFunctionsRestApi(stack, 'StepFunctionsRestApi', { stateMachine: stateMachine });
  return api;
}

function getMethodResponse() {
  return [
    {
      StatusCode: '200',
      ResponseModels: {
        'application/json': 'Empty',
      },
    },
    {
      StatusCode: '400',
      ResponseModels: {
        'application/json': 'Error',
      },
    },
    {
      StatusCode: '500',
      ResponseModels: {
        'application/json': 'Error',
      },
    },
  ];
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
        'application/json': [
          "#set($error = '')",
          '#set($error = $util.escapeJavaScript($input.path(\'$.error\')).replaceAll("\\\\\'","\'"))',
          '{',
          '"error": "$error"',
          '}',
        ].join('\n'),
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
          "#set($error = '')",
          '#set($error = $util.escapeJavaScript($input.path(\'$.error\')).replaceAll("\\\\\'","\'"))',
          "#set($cause = '')",
          '#set($cause = $util.escapeJavaScript($input.path(\'$.cause\')).replaceAll("\\\\\'","\'"))',
          '{',
          '"error": "$error",',
          '"cause": "$cause"',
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
