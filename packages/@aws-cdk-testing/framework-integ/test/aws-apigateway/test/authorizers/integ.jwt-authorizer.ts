import * as cognito from 'aws-cdk-lib/aws-cognito';
import { App, RemovalPolicy, Stack, Validations } from 'aws-cdk-lib';
import { IntegTest } from '@aws-cdk/integ-tests-alpha';
import { JwtAlgorithm, JwtAuthorizer, MockIntegration, PassthroughBehavior, RestApi } from 'aws-cdk-lib/aws-apigateway';

/*
 * The Cognito user pool is the token issuer, so the test needs no external identity provider.
 *
 * Stack verification steps:
 * * 1. Get an access token for the app client (client credentials flow) from the user pool domain:
 * *  a. aws cognito-idp describe-user-pool-client --user-pool-id <value> --client-id <value> (read the client secret)
 * *  b. curl -s -X POST https://<domain-prefix>.auth.<region>.amazoncognito.com/oauth2/token \
 * *       -u <client-id>:<client-secret> -d 'grant_type=client_credentials&scope=orders/read'
 * *
 * * 2. Verify the stack using the access token:
 * *  a. `curl -s -o /dev/null -w "%{http_code}" <url>` should return 401
 * *  b. `curl -s -o /dev/null -w "%{http_code}" -H 'Authorization: Bearer <invalid-token>' <url>` should return 401
 * *  c. `curl -s -o /dev/null -w "%{http_code}" -H 'Authorization: Bearer <access-token>' <url>` should return 200
 */

const app = new App();
const stack = new Stack(app, 'JwtAuthorizerInteg');
// TODO: Remove this acknowledge once the bundled CFN validation schema includes JwtConfiguration
Validations.of(stack).acknowledge({ id: 'CloudFormation-Validate::F3002', reason: 'JwtConfiguration is a newly launched property not yet in the bundled schema' });

const userPool = new cognito.UserPool(stack, 'UserPool', {
  removalPolicy: RemovalPolicy.DESTROY,
});
userPool.addDomain('Domain', {
  cognitoDomain: { domainPrefix: `jwt-authorizer-${stack.node.addr.substring(0, 8)}` },
});

const readScope = new cognito.ResourceServerScope({ scopeName: 'read', scopeDescription: 'Read orders' });
const resourceServer = userPool.addResourceServer('ResourceServer', {
  identifier: 'orders',
  scopes: [readScope],
});

const client = userPool.addClient('Client', {
  generateSecret: true,
  oAuth: {
    flows: { clientCredentials: true },
    scopes: [cognito.OAuthScope.resourceServer(resourceServer, readScope)],
  },
});

const authorizer = new JwtAuthorizer(stack, 'Authorizer', {
  defaultAlgorithms: [JwtAlgorithm.RS256],
  issuers: [{
    issuer: `https://cognito-idp.${stack.region}.${stack.urlSuffix}/${userPool.userPoolId}`,
    audiences: [client.userPoolClientId],
  }],
});

const restApi = new RestApi(stack, 'RestApi', { cloudWatchRole: true });
restApi.root.addMethod('GET', new MockIntegration({
  integrationResponses: [
    { statusCode: '200' },
  ],
  passthroughBehavior: PassthroughBehavior.NEVER,
  requestTemplates: {
    'application/json': '{ "statusCode": 200 }',
  },
}), {
  methodResponses: [
    { statusCode: '200' },
  ],
  authorizer,
  authorizationScopes: ['orders/read'],
});

new IntegTest(app, 'jwt-authorizer', {
  testCases: [stack],
});

app.synth();
