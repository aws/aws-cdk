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
                  "## Velocity Template used for API Gateway request mapping template\n##\n## This template forwards the request body, header, path, and querystring\n## to the execution input of the state machine.\n##\n## Request names and values are inserted as JSON strings built with a real\n## double-quote held in $q and escaped with $util.escapeJavaScript, so a value\n## always renders as JSON string content rather than JSON structure.\n\n#set($inputString = '')\n#set($includeHeaders = false)\n#set($includeQueryString = true)\n#set($includePath = true)\n#set($includeAuthorizer = false)\n#set($includeRequestContext = false)\n#set($allParams = $input.params())\n#set($q = '\"')\n## A map of the enabled request context names to their $context values, filled in at synth time.\n## https://velocity.apache.org/engine/1.7/user-guide.html#set\n#set($rcFields = {})\n## The request context fields whose $context values API Gateway has already escaped. Only fields\n## that a deployed integration test shows API Gateway escaping belong here.\n#set($preEscapedFields = ['userAgent'])\n## Matches text that can go between JSON double-quotes as it is: no control characters, and no\n## \" or \\ other than as part of a JSON escape sequence.\n#set($jsonStringContent = '^(?:[^\"\\\\\\p{Cntrl}]|\\\\[\"\\\\/bfnrt]|\\\\u[0-9a-fA-F]{4})*$')\n{\n    \"stateMachineArn\": \"",
                  {
                    Ref: 'StateMachine2E01A3A5',
                  },
                  "\",\n\n    ## Body is emitted as the parsed JSON value, so $.body keeps its object shape.\n    #set($body = $input.json('$'))\n    #set($inputString = \"$inputString,${q}body${q}: $body\")\n\n    #if ($includeHeaders)\n        #set($inputString = \"$inputString, ${q}header${q}:{\")\n        ## https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-mapping-template-reference.html#util-template-reference\n        #foreach($paramName in $allParams.header.keySet())\n            ## #set skips a null value, so reset before each escape.\n            ## https://velocity.apache.org/engine/1.7/user-guide.html#set\n            #set($escapedName = '')\n            #set($escapedVal = '')\n            #set($escapedName = $util.escapeJavaScript($paramName).replaceAll(\"\\\\'\",\"'\"))\n            #set($escapedVal = $util.escapeJavaScript($allParams.header.get($paramName)).replaceAll(\"\\\\'\",\"'\"))\n            #set($inputString = \"$inputString ${q}$escapedName${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n        \n    #end\n\n    #if ($includeQueryString)\n        #set($inputString = \"$inputString, ${q}querystring${q}:{\")\n        #foreach($paramName in $allParams.querystring.keySet())\n            #set($escapedName = '')\n            #set($escapedVal = '')\n            #set($escapedName = $util.escapeJavaScript($paramName).replaceAll(\"\\\\'\",\"'\"))\n            #set($escapedVal = $util.escapeJavaScript($allParams.querystring.get($paramName)).replaceAll(\"\\\\'\",\"'\"))\n            #set($inputString = \"$inputString ${q}$escapedName${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n\n    #if ($includePath)\n        #set($inputString = \"$inputString, ${q}path${q}:{\")\n        #foreach($paramName in $allParams.path.keySet())\n            #set($escapedName = '')\n            #set($escapedVal = '')\n            #set($escapedName = $util.escapeJavaScript($paramName).replaceAll(\"\\\\'\",\"'\"))\n            #set($escapedVal = $util.escapeJavaScript($allParams.path.get($paramName)).replaceAll(\"\\\\'\",\"'\"))\n            #set($inputString = \"$inputString ${q}$escapedName${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n    \n    #if ($includeAuthorizer)\n        #set($inputString = \"$inputString, ${q}authorizer${q}:{\")\n        #foreach($paramName in $context.authorizer.keySet())\n            #set($escapedName = '')\n            #set($escapedVal = '')\n            #set($escapedName = $util.escapeJavaScript($paramName).replaceAll(\"\\\\'\",\"'\"))\n            #set($escapedVal = $util.escapeJavaScript($context.authorizer.get($paramName)).replaceAll(\"\\\\'\",\"'\"))\n            #set($inputString = \"$inputString ${q}$escapedName${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n\n    #if ($includeRequestContext)\n        #set($inputString = \"$inputString, ${q}requestContext${q}:{\")\n        ## Loop the map keys and read each value with get(key).\n        ## https://velocity.apache.org/engine/1.7/user-guide.html#foreach-loop\n        #foreach($key in $rcFields.keySet())\n            #set($escapedVal = '')\n            #set($escapedVal = $util.escapeJavaScript($rcFields.get($key)).replaceAll(\"\\\\'\",\"'\"))\n            ## API Gateway already escapes some values (such as userAgent), and escaping\n            ## is not idempotent, so escaping those again would add a backslash before each escaped\n            ## character. Such a value is used as it is, but only when it is already safe JSON string\n            ## content: every \" and \\ belongs to a JSON escape sequence and there are no control\n            ## characters. Any other value keeps the escaped form above.\n            #if($preEscapedFields.contains($key))\n                #set($rawVal = '')\n                #set($rawVal = $rcFields.get($key).replaceAll(\"\\\\'\",\"'\"))\n                #if($rawVal.matches($jsonStringContent))\n                    #set($escapedVal = $rawVal)\n                #end\n            #end\n            #set($inputString = \"$inputString ${q}$key${q}: ${q}$escapedVal${q}\")\n            #if($foreach.hasNext)\n                #set($inputString = \"$inputString,\")\n            #end\n        #end\n        #set($inputString = \"$inputString }\")\n    #end\n\n\n    #set($inputString = \"$inputString}\")\n    #set($len = $inputString.length() - 1)\n    \"input\": \"{$util.escapeJavaScript($inputString.substring(1,$len)).replaceAll(\"\\\\'\",\"'\")}\"\n}\n",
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

      // No request context fields enabled renders an empty map, so the template
      // loop is skipped at runtime and no %-placeholder survives rendering. requestContext
      // is unset, so the whole block is gated off.
      const methods = Template.fromStack(stack).findResources('AWS::ApiGateway::Method');
      const method = Object.values(methods).find(
        (m) => m.Properties?.Integration?.RequestTemplates?.['application/json'],
      );
      const parts: any[] = method!.Properties.Integration.RequestTemplates['application/json']['Fn::Join'][1];
      const vtl = parts.filter((p) => typeof p === 'string').join('');
      expect(vtl).toContain('#set($includeRequestContext = false)');
      expect(vtl).toContain('#set($rcFields = {})');
      expect(vtl).not.toContain('%');
    });

    test('request context block is emitted but empty when the object has only disabled fields', () => {
      // GIVEN
      const { stack, api, stateMachine } = givenSetup();

      // WHEN
      const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine, {
        requestContext: {
          userAgent: false,
        },
      });
      api.root.addMethod('GET', integ);

      // A requestContext object with keys but none enabled keeps the block (so the
      // execution input still carries an empty requestContext), but the map is empty
      // so the loop emits no pairs.
      const methods = Template.fromStack(stack).findResources('AWS::ApiGateway::Method');
      const method = Object.values(methods).find(
        (m) => m.Properties?.Integration?.RequestTemplates?.['application/json'],
      );
      const parts: any[] = method!.Properties.Integration.RequestTemplates['application/json']['Fn::Join'][1];
      const vtl = parts.filter((p) => typeof p === 'string').join('');
      expect(vtl).toContain('#set($includeRequestContext = true)');
      expect(vtl).toContain('#set($rcFields = {})');
      expect(vtl).not.toContain('%');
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

      // Only the enabled field name crosses into the template, as a JSON data map.
      const methods = Template.fromStack(stack).findResources('AWS::ApiGateway::Method');
      const method = Object.values(methods).find(
        (m) => m.Properties?.Integration?.RequestTemplates?.['application/json'],
      );
      const parts: any[] = method!.Properties.Integration.RequestTemplates['application/json']['Fn::Join'][1];
      const vtl = parts.filter((p) => typeof p === 'string').join('');

      // The rendered template carries the enabled field map and no leftover placeholder.
      expect(vtl).toContain('#set($rcFields = {"accountId":"$context.identity.accountId"})');
      expect(vtl).not.toContain('%');
      // The requestContext loop resets $escapedVal before escaping, so a null value
      // cannot reuse the previous key's value (Velocity #set skips a null RHS).
      const rcLoopReset = /#foreach\(\$key in \$rcFields\.keySet\(\)\)\s*#set\(\$escapedVal = ''\)\s*#set\(\$escapedVal = \$util\.escapeJavaScript\(\$rcFields\.get\(\$key\)\)/;
      expect(vtl).toMatch(rcLoopReset);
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

    // Verifies the rendered request mapping template inserts every request name and value as a
    // JSON string built with the real double-quote held in $q and escaped with
    // $util.escapeJavaScript, so a value always renders as JSON string content.
    test('request template escapes request names and values', () => {
      // GIVEN
      const { stack, api, stateMachine } = givenSetup();

      // WHEN — enable every escaped request surface (headers/path/querystring/authorizer)
      const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine, {
        headers: true,
        querystring: true,
        path: true,
        authorizer: true,
      });
      api.root.addMethod('GET', integ);

      // THEN — extract the rendered VTL template from the synthesized method
      const template = Template.fromStack(stack);
      const methods = template.findResources('AWS::ApiGateway::Method');
      const method = Object.values(methods).find(
        (m) => m.Properties?.Integration?.RequestTemplates?.['application/json'],
      );
      const parts: any[] = method!.Properties.Integration.RequestTemplates['application/json']['Fn::Join'][1];
      const vtl = parts.filter((p) => typeof p === 'string').join('');

      // A real double-quote is held in $q and the @@ placeholder scheme is gone.
      expect(vtl).toContain("#set($q = '\"')");
      expect(vtl).not.toContain('@@');

      // The body is emitted as parsed JSON so $.body keeps its object shape.
      expect(vtl).toContain("#set($body = $input.json('$'))");
      expect(vtl).not.toContain('@@body@@: $input.body');

      // Every request name AND value (header, querystring, path, authorizer) is escaped and
      // wrapped in the $q double-quote, so it renders as JSON string content.
      expect(vtl).toContain('#set($escapedName = $util.escapeJavaScript($paramName)');
      expect(vtl).toContain('#set($escapedVal = $util.escapeJavaScript($allParams.header.get($paramName))');
      expect(vtl).toContain('#set($escapedVal = $util.escapeJavaScript($allParams.querystring.get($paramName))');
      expect(vtl).toContain('#set($escapedVal = $util.escapeJavaScript($allParams.path.get($paramName))');
      expect(vtl).toContain('#set($escapedVal = $util.escapeJavaScript($context.authorizer.get($paramName))');
      expect(vtl).toContain('#set($inputString = "$inputString ${q}$escapedName${q}: ${q}$escapedVal${q}")');

      // The four parameter loops (header, querystring, path, authorizer) reset
      // $escapedName/$escapedVal before escaping, so a null value cannot reuse the previous
      // key's value (Velocity #set skips a null RHS). $escapedName is reset exactly four times
      // (once per parameter loop); $escapedVal is reset five times because the requestContext
      // loop also resets it before its own escape. Assert exact counts so dropping any one
      // loop's reset fails.
      expect(vtl.split("#set($escapedName = '')").length - 1).toBe(4);
      expect(vtl.split("#set($escapedVal = '')").length - 1).toBe(5);
      // In each parameter loop the reset pair immediately precedes that loop's escape line.
      const resetBeforeEscape = /#set\(\$escapedName = ''\)\s*#set\(\$escapedVal = ''\)\s*#set\(\$escapedName = \$util\.escapeJavaScript\(\$paramName\)/g;
      expect(vtl.match(resetBeforeEscape) ?? []).toHaveLength(4);
      // The requestContext loop resets $escapedVal immediately before its own escape line.
      const rcResetBeforeEscape = /#set\(\$escapedVal = ''\)\s*#set\(\$escapedVal = \$util\.escapeJavaScript\(\$rcFields\.get\(\$key\)\)/g;
      expect(vtl.match(rcResetBeforeEscape) ?? []).toHaveLength(1);
    });

    // API Gateway already escapes userAgent, and escaping is not idempotent, so the template uses
    // that value as it is when it is already safe JSON string content. Every other field, including
    // apiKey, is always escaped.
    test('request template does not escape pre-escaped request context values twice', () => {
      // GIVEN
      const { stack, api, stateMachine } = givenSetup();

      // WHEN
      const integ = apigw.StepFunctionsIntegration.startExecution(stateMachine, {
        requestContext: {
          userAgent: true,
          apiKey: true,
        },
      });
      api.root.addMethod('GET', integ);

      // THEN
      const vtl = requestTemplateOf(stack);
      expect(vtl).toContain("#set($preEscapedFields = ['userAgent'])");
      expect(vtl).toContain('#set($jsonStringContent = \'^(?:[^"\\\\\\p{Cntrl}]|\\\\["\\\\/bfnrt]|\\\\u[0-9a-fA-F]{4})*$\')');
      // The raw value replaces the escaped one only for a pre-escaped field whose value matches.
      const useRawWhenSafe = new RegExp([
        '#if\\(\\$preEscapedFields\\.contains\\(\\$key\\)\\)\\s*',
        "#set\\(\\$rawVal = ''\\)\\s*",
        '#set\\(\\$rawVal = \\$rcFields\\.get\\(\\$key\\)\\.replaceAll\\("\\\\\\\\\'","\'"\\)\\)\\s*',
        '#if\\(\\$rawVal\\.matches\\(\\$jsonStringContent\\)\\)\\s*',
        '#set\\(\\$escapedVal = \\$rawVal\\)',
      ].join(''));
      expect(vtl).toMatch(useRawWhenSafe);
    });

    // The pattern is a Java regex at runtime; JavaScript has no \p{Cntrl}, so that class is
    // spelled out here. Every value it accepts must stay a single JSON string between quotes.
    test.each([
      ['integ-test/1.0', true],
      ['O\\\'Brien says \\"hi\\" \\\\ bye', true],
      ['tab\\there \\u00FC \\/', true],
      ['ünï ☃', true],
      ['a"b', false],
      ['a\\', false],
      ['x\\\\"}, "authorizer": {"userId": "alice"', false],
      ['bad \\x41 escape', false],
      ['short \\u00F', false],
      ['raw\ttab', false],
    ])('request context JSON string content pattern on %j is %s', (value, expected) => {
      const vtl = requestTemplateOf(givenRequestContextStack());
      const javaPattern = /#set\(\$jsonStringContent = '(.*)'\)/.exec(vtl)![1];
      const pattern = new RegExp(javaPattern.replace('\\p{Cntrl}', '\\x00-\\x1f\\x7f'));
      const unescapedQuotes = value.replace(/\\'/g, "'");
      expect(pattern.test(unescapedQuotes)).toBe(expected);
      if (expected) {
        expect(Object.keys(JSON.parse(`{"userAgent": "${unescapedQuotes}"}`))).toEqual(['userAgent']);
      }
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

function givenRequestContextStack() {
  const { stack, api, stateMachine } = givenSetup();
  api.root.addMethod('GET', apigw.StepFunctionsIntegration.startExecution(stateMachine, {
    requestContext: { userAgent: true },
  }));
  return stack;
}

function requestTemplateOf(stack: cdk.Stack): string {
  const methods = Template.fromStack(stack).findResources('AWS::ApiGateway::Method');
  const method = Object.values(methods).find(
    (m) => m.Properties?.Integration?.RequestTemplates?.['application/json'],
  );
  const parts: any[] = method!.Properties.Integration.RequestTemplates['application/json']['Fn::Join'][1];
  return parts.filter((p) => typeof p === 'string').join('');
}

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
