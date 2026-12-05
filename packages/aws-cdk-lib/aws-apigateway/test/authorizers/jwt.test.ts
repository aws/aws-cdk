import { Annotations, Match, Template } from '../../../assertions';
import type { CfnElement } from '../../../core';
import { Lazy, Stack, Validations } from '../../../core';
import { AuthorizationType, JwtAlgorithm, JwtAuthorizer, RestApi } from '../../lib';

// TODO: Remove this acknowledge once the bundled CFN validation schema includes JwtConfiguration
function newStack() {
  const stack = new Stack();
  Validations.of(stack).acknowledge({ id: 'CloudFormation-Validate::F3002', reason: 'JwtConfiguration is a newly launched property not yet in the bundled schema' });
  return stack;
}

describe('JWT Authorizer', () => {
  test('default jwt authorizer', () => {
    // GIVEN
    const stack = newStack();

    // WHEN
    const authorizer = new JwtAuthorizer(stack, 'myauthorizer', {
      defaultAlgorithms: [JwtAlgorithm.RS256],
      issuers: [{
        issuer: 'https://idp.example.com',
        audiences: ['orders-api'],
      }],
    });

    const restApi = new RestApi(stack, 'myrestapi');
    restApi.root.addMethod('ANY', undefined, {
      authorizer,
    });

    // THEN
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::ApiGateway::Authorizer', {
      Type: 'JWT',
      RestApiId: stack.resolve(restApi.restApiId),
      IdentitySource: 'method.request.header.Authorization',
      AuthorizerResultTtlInSeconds: Match.absent(),
      ProviderARNs: Match.absent(),
      AuthorizerUri: Match.absent(),
      JwtConfiguration: {
        DefaultAlgorithms: ['RS256'],
        Issuers: [{
          Issuer: 'https://idp.example.com',
          Audiences: ['orders-api'],
          AdditionalClaims: Match.absent(),
        }],
      },
    });
    template.hasResourceProperties('AWS::ApiGateway::Method', {
      AuthorizationType: 'JWT',
      AuthorizerId: stack.resolve(authorizer.authorizerId),
    });

    expect(authorizer.authorizationType).toEqual(AuthorizationType.JWT);
    expect(authorizer.authorizerArn.endsWith(`/authorizers/${authorizer.authorizerId}`)).toBeTruthy();
  });

  test('jwt authorizer with all parameters specified', () => {
    // GIVEN
    const stack = newStack();

    // WHEN
    const authorizer = new JwtAuthorizer(stack, 'myauthorizer', {
      authorizerName: 'myauthorizer',
      identitySource: 'method.request.header.whoami',
      defaultAlgorithms: [JwtAlgorithm.RS256, JwtAlgorithm.ES512],
      issuers: [
        {
          issuer: 'https://idp.example.com',
          audiences: ['orders-api', 'billing-api'],
          additionalClaims: [
            { claimName: 'tenant', required: true, expectedValues: ['example'] },
            { claimName: 'department' },
          ],
        },
        {
          issuer: 'https://other.example.com/realms/main',
          audiences: ['orders-api'],
        },
      ],
    });

    const restApi = new RestApi(stack, 'myrestapi');
    restApi.root.addMethod('ANY', undefined, {
      authorizer,
      authorizationType: AuthorizationType.JWT,
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Authorizer', {
      Type: 'JWT',
      Name: 'myauthorizer',
      RestApiId: stack.resolve(restApi.restApiId),
      IdentitySource: 'method.request.header.whoami',
      JwtConfiguration: {
        DefaultAlgorithms: ['RS256', 'ES512'],
        Issuers: [
          {
            Issuer: 'https://idp.example.com',
            Audiences: ['orders-api', 'billing-api'],
            AdditionalClaims: [
              { ClaimName: 'tenant', Format: 'SINGLE_STRING', Required: true, ExpectedValues: ['example'] },
              { ClaimName: 'department', Format: 'SINGLE_STRING', Required: Match.absent(), ExpectedValues: Match.absent() },
            ],
          },
          {
            Issuer: 'https://other.example.com/realms/main',
            Audiences: ['orders-api'],
          },
        ],
      },
    });
  });

  test('method keeps authorization scopes without a warning', () => {
    // GIVEN
    const stack = newStack();
    const authorizer = new JwtAuthorizer(stack, 'myauthorizer', {
      defaultAlgorithms: [JwtAlgorithm.RS256],
      issuers: [{ issuer: 'https://idp.example.com', audiences: ['orders-api'] }],
    });
    const restApi = new RestApi(stack, 'myrestapi');

    // WHEN
    restApi.root.addMethod('GET', undefined, {
      authorizer,
      authorizationScopes: ['orders:read'],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'GET',
      AuthorizationType: 'JWT',
      AuthorizationScopes: ['orders:read'],
    });
    Annotations.fromStack(stack).hasNoWarning('*', Match.stringLikeRegexp('AuthorizationScopes'));
  });

  test('authorization type mismatch with the authorizer throws', () => {
    // GIVEN
    const stack = newStack();
    const authorizer = new JwtAuthorizer(stack, 'myauthorizer', {
      defaultAlgorithms: [JwtAlgorithm.RS256],
      issuers: [{ issuer: 'https://idp.example.com', audiences: ['orders-api'] }],
    });
    const restApi = new RestApi(stack, 'myrestapi');

    // THEN
    expect(() => restApi.root.addMethod('GET', undefined, {
      authorizer,
      authorizationType: AuthorizationType.COGNITO,
    })).toThrow(/Authorization type is set to COGNITO_USER_POOLS which is different from what is required by the authorizer \[JWT\]/);
  });

  test('rest api depends on the authorizer when @aws-cdk/aws-apigateway:authorizerChangeDeploymentLogicalId is enabled', () => {
    const stack = newStack();
    stack.node.setContext('@aws-cdk/aws-apigateway:authorizerChangeDeploymentLogicalId', true);

    const authorizer = new JwtAuthorizer(stack, 'Authorizer', {
      defaultAlgorithms: [JwtAlgorithm.RS256],
      issuers: [{ issuer: 'https://idp.example.com', audiences: ['orders-api'] }],
    });

    const restApi = new RestApi(stack, 'Api');
    restApi.root.addMethod('ANY', undefined, { authorizer });

    Template.fromStack(stack).hasResource('AWS::ApiGateway::Deployment', {
      DependsOn: Match.arrayWith([stack.getLogicalId(authorizer.node.defaultChild as CfnElement)]),
    });
  });

  test.each([
    [true, 'changes'],
    [false, 'does not change'],
  ])('with authorizerChangeDeploymentLogicalId %s, a JWT configuration change %s the deployment logical ID', (flag, _description) => {
    function deploymentLogicalId(audience: string) {
      const stack = newStack();
      stack.node.setContext('@aws-cdk/aws-apigateway:authorizerChangeDeploymentLogicalId', flag);
      const authorizer = new JwtAuthorizer(stack, 'Authorizer', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: [{ issuer: 'https://idp.example.com', audiences: [audience] }],
      });
      const restApi = new RestApi(stack, 'Api');
      restApi.root.addMethod('ANY', undefined, { authorizer });
      return Object.keys(Template.fromStack(stack).findResources('AWS::ApiGateway::Deployment'))[0];
    }

    const before = deploymentLogicalId('orders-api');
    const after = deploymentLogicalId('billing-api');
    expect(before).toBeDefined();
    if (flag) {
      expect(after).not.toEqual(before);
    } else {
      expect(after).toEqual(before);
    }
  });

  test('attaching to two different rest apis throws', () => {
    const stack = newStack();
    const authorizer = new JwtAuthorizer(stack, 'Authorizer', {
      defaultAlgorithms: [JwtAlgorithm.RS256],
      issuers: [{ issuer: 'https://idp.example.com', audiences: ['orders-api'] }],
    });

    const restApi1 = new RestApi(stack, 'Api1');
    restApi1.root.addMethod('ANY', undefined, { authorizer });
    const restApi2 = new RestApi(stack, 'Api2');

    expect(() => restApi2.root.addMethod('ANY', undefined, { authorizer }))
      .toThrow(/Cannot attach authorizer to two different rest APIs/);
  });

  test('authorizer must be attached to a rest api', () => {
    const stack = newStack();
    new JwtAuthorizer(stack, 'Authorizer', {
      defaultAlgorithms: [JwtAlgorithm.RS256],
      issuers: [{ issuer: 'https://idp.example.com', audiences: ['orders-api'] }],
    });

    expect(() => Template.fromStack(stack)).toThrow(/must be attached to a RestApi/);
  });

  describe('validation', () => {
    const issuer = { issuer: 'https://idp.example.com', audiences: ['orders-api'] };

    test.each([
      ['no algorithms', { defaultAlgorithms: [], issuers: [issuer] }, /defaultAlgorithms must contain at least one algorithm/],
      ['no issuers', { defaultAlgorithms: [JwtAlgorithm.RS256], issuers: [] }, /issuers must contain between 1 and 10 issuers, got 0/],
      ['eleven issuers', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: Array.from({ length: 11 }, (_, i) => ({ issuer: `https://idp${i}.example.com`, audiences: ['a'] })),
      }, /issuers must contain between 1 and 10 issuers, got 11/],
      ['http issuer', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: [{ issuer: 'http://idp.example.com', audiences: ['a'] }],
      }, /issuer must be an absolute HTTPS URL with no query string or fragment, got 'http:\/\/idp.example.com'/],
      ['issuer without scheme', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: [{ issuer: 'idp.example.com', audiences: ['a'] }],
      }, /issuer must be an absolute HTTPS URL/],
      ['issuer with a query string', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: [{ issuer: 'https://idp.example.com/?tenant=a', audiences: ['a'] }],
      }, /no query string or fragment/],
      ['issuer with a fragment', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: [{ issuer: 'https://idp.example.com/#a', audiences: ['a'] }],
      }, /no query string or fragment/],
      ['duplicate claim names', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: [{ ...issuer, additionalClaims: [{ claimName: 'tenant' }, { claimName: 'tenant', required: true }] }],
      }, /must have unique claim names, 'tenant' is used more than once/],
      ['duplicate issuers', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: [issuer, { ...issuer, audiences: ['other'] }],
      }, /issuers must have unique URLs, 'https:\/\/idp.example.com' is used more than once/],
      ['no audiences', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: [{ issuer: 'https://idp.example.com', audiences: [] }],
      }, /must contain between 1 and 100 values, got 0/],
      ['101 audiences', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: [{ issuer: 'https://idp.example.com', audiences: Array.from({ length: 101 }, (_, i) => `aud${i}`) }],
      }, /must contain between 1 and 100 values, got 101/],
      ['eleven claims', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: [{ ...issuer, additionalClaims: Array.from({ length: 11 }, (_, i) => ({ claimName: `c${i}` })) }],
      }, /can contain at most 10 claims, got 11/],
      ['two expected values', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: [{ ...issuer, additionalClaims: [{ claimName: 'tenant', expectedValues: ['a', 'b'] }] }],
      }, /expectedValues of claim 'tenant' can contain at most one value, got 2/],
    ])('rejects %s', (_name, props, error) => {
      const stack = newStack();
      expect(() => new JwtAuthorizer(stack, 'Authorizer', props)).toThrow(error);
    });

    test.each(['iss', 'aud', 'exp', 'nbf', 'iat', 'scope', 'scp'])('rejects reserved claim name %s', (claimName) => {
      const stack = newStack();
      expect(() => new JwtAuthorizer(stack, 'Authorizer', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: [{ ...issuer, additionalClaims: [{ claimName }] }],
      })).toThrow(new RegExp(`claimName '${claimName}' is checked by API Gateway itself`));
    });

    test('accepts the limits', () => {
      const stack = newStack();
      expect(() => new JwtAuthorizer(stack, 'Authorizer', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: Array.from({ length: 10 }, (_, i) => ({
          issuer: `https://idp${i}.example.com`,
          audiences: Array.from({ length: 100 }, (_x, j) => `aud${j}`),
          additionalClaims: Array.from({ length: 10 }, (_x, j) => ({ claimName: `c${j}`, expectedValues: ['v'] })),
        })),
      })).not.toThrow();
    });

    test('skips checks for tokens', () => {
      const stack = newStack();
      const tokenIssuer = Lazy.string({ produce: () => 'https://idp.example.com' });
      expect(() => new JwtAuthorizer(stack, 'Authorizer', {
        defaultAlgorithms: [JwtAlgorithm.RS256],
        issuers: [
          { issuer: tokenIssuer, audiences: Lazy.list({ produce: () => [] }) },
          { issuer: tokenIssuer, audiences: ['a'], additionalClaims: [{ claimName: Lazy.string({ produce: () => 'iss' }) }] },
        ],
      })).not.toThrow();
    });
  });
});
