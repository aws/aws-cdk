import { Annotations, Match, Template } from '../../assertions';
import * as targets from '../../aws-events-targets';
import * as iam from '../../aws-iam';
import * as route53 from '../../aws-route53';
import * as sqs from '../../aws-sqs';
import { App, CfnParameter, Duration, RemovalPolicy, Stack, Tags } from '../../core';
import {
  AcmeAuthorizationBehavior,
  AcmeCertificateAuthority,
  AcmeDomainPrevalidation,
  AcmeDomainValidation,
  AcmeEndpoint,
  AcmeExternalAccountBinding,
  KeyAlgorithm,
} from '../lib';

const ENDPOINT_ARN = 'arn:aws:acm:us-east-1:123456789012:acme-endpoint/11111111-2222-3333-4444-555555555555';

const STACK_CERTIFICATE_ARN = { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':acm:', { Ref: 'AWS::Region' }, ':', { Ref: 'AWS::AccountId' }, ':certificate/*']] };

const issueStatements = (endpointArn: any, certificateArn: any = STACK_CERTIFICATE_ARN) => [
  {
    Action: 'acm:RequestCertificate',
    Effect: 'Allow',
    Resource: '*',
    Condition: {
      StringEquals: {
        'acm:CertificateKeyPairOrigin': 'ACME',
        'aws:PrincipalTag/acme-endpoint-arn': endpointArn,
      },
    },
  },
  {
    Action: ['acm:AddTagsToCertificate', 'acm:RevokeCertificate'],
    Effect: 'Allow',
    Resource: certificateArn,
    Condition: {
      StringEquals: {
        'acm:CertificateKeyPairOrigin': 'ACME',
        'aws:PrincipalTag/acme-endpoint-arn': endpointArn,
      },
    },
  },
];

describe('AcmeEndpoint', () => {
  test('defaults to a public certificate authority with pre-approved authorization', () => {
    const stack = new Stack();

    new AcmeEndpoint(stack, 'Endpoint');

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeEndpoint', {
      AuthorizationBehavior: 'PRE_APPROVED',
      CertificateAuthority: { PublicCertificateAuthority: Match.objectEquals({}) },
    });
  });

  test('is retained by default', () => {
    const stack = new Stack();

    new AcmeEndpoint(stack, 'Endpoint');

    Template.fromStack(stack).hasResource('AWS::CertificateManager::AcmeEndpoint', {
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
    });
  });

  test('removalPolicy can be changed', () => {
    const stack = new Stack();

    new AcmeEndpoint(stack, 'Endpoint', { removalPolicy: RemovalPolicy.DESTROY });

    Template.fromStack(stack).hasResource('AWS::CertificateManager::AcmeEndpoint', {
      DeletionPolicy: 'Delete',
      UpdateReplacePolicy: 'Delete',
    });
  });

  test('renders all properties', () => {
    const stack = new Stack();

    new AcmeEndpoint(stack, 'Endpoint', {
      certificateAuthority: AcmeCertificateAuthority.publicCa({
        allowedKeyAlgorithms: [KeyAlgorithm.EC_SECP384R1, KeyAlgorithm.RSA_2048],
      }),
      authorizationBehavior: AcmeAuthorizationBehavior.PRE_APPROVED,
      contactRequired: true,
      certificateTags: { team: 'pki' },
      tags: { env: 'test' },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeEndpoint', {
      AuthorizationBehavior: 'PRE_APPROVED',
      CertificateAuthority: {
        PublicCertificateAuthority: { AllowedKeyAlgorithms: ['EC_secp384r1', 'RSA_2048'] },
      },
      Contact: 'REQUIRED',
      CertificateTags: [{ Key: 'team', Value: 'pki' }],
      Tags: [{ Key: 'env', Value: 'test' }],
    });
  });

  test.each([KeyAlgorithm.RSA_1024, KeyAlgorithm.RSA_3072, KeyAlgorithm.RSA_4096, KeyAlgorithm.EC_PRIME256V1, KeyAlgorithm.EC_SECP521R1])(
    'fails for unsupported key algorithm %s', (algorithm) => {
      expect(() => AcmeCertificateAuthority.publicCa({ allowedKeyAlgorithms: [KeyAlgorithm.EC_SECP384R1, algorithm] }))
        .toThrow(`key algorithm ${JSON.stringify(algorithm.name)} is not supported by ACME endpoints, use one of RSA_2048, EC_secp384r1`);
    });

  test('accepts all supported key algorithms', () => {
    const stack = new Stack();

    new AcmeEndpoint(stack, 'Endpoint', {
      certificateAuthority: AcmeCertificateAuthority.publicCa({
        allowedKeyAlgorithms: [KeyAlgorithm.RSA_2048, KeyAlgorithm.EC_SECP384R1],
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeEndpoint', {
      CertificateAuthority: {
        PublicCertificateAuthority: { AllowedKeyAlgorithms: ['RSA_2048', 'EC_secp384r1'] },
      },
    });
  });

  test('accepts an unresolved key algorithm', () => {
    const stack = new Stack();
    const algorithm = new CfnParameter(stack, 'Algorithm');

    new AcmeEndpoint(stack, 'Endpoint', {
      certificateAuthority: AcmeCertificateAuthority.publicCa({
        allowedKeyAlgorithms: [new KeyAlgorithm(algorithm.valueAsString)],
      }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeEndpoint', {
      CertificateAuthority: {
        PublicCertificateAuthority: { AllowedKeyAlgorithms: [{ Ref: 'Algorithm' }] },
      },
    });
  });

  test('omits AllowedKeyAlgorithms for an empty list', () => {
    const stack = new Stack();

    new AcmeEndpoint(stack, 'Endpoint', {
      certificateAuthority: AcmeCertificateAuthority.publicCa({ allowedKeyAlgorithms: [] }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeEndpoint', {
      CertificateAuthority: { PublicCertificateAuthority: Match.objectEquals({}) },
    });
  });

  test('contactRequired false renders NOT_REQUIRED', () => {
    const stack = new Stack();

    new AcmeEndpoint(stack, 'Endpoint', { contactRequired: false });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeEndpoint', {
      Contact: 'NOT_REQUIRED',
    });
  });

  test('omits contact and tags when not set', () => {
    const stack = new Stack();

    new AcmeEndpoint(stack, 'Endpoint', { certificateTags: {}, tags: {} });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeEndpoint', {
      Contact: Match.absent(),
      CertificateTags: Match.absent(),
      Tags: Match.absent(),
    });
  });

  test('exposes the endpoint ARN and URL attributes', () => {
    const stack = new Stack();

    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    expect(stack.resolve(endpoint.acmeEndpointArn)).toEqual({ 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] });
    expect(stack.resolve(endpoint.acmeEndpointUrl)).toEqual({ 'Fn::GetAtt': ['EndpointEEF1FD8F', 'EndpointUrl'] });
    expect(stack.resolve(endpoint.acmeEndpointRef.acmeEndpointArn)).toEqual({ 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] });
  });

  test('can be tagged with Tags.of', () => {
    const stack = new Stack();

    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    Tags.of(endpoint).add('owner', 'platform');

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeEndpoint', {
      Tags: [{ Key: 'owner', Value: 'platform' }],
    });
  });

  describe('import', () => {
    test('fromAcmeEndpointArn', () => {
      const stack = new Stack();

      const endpoint = AcmeEndpoint.fromAcmeEndpointArn(stack, 'Endpoint', ENDPOINT_ARN);

      expect(endpoint.acmeEndpointArn).toEqual(ENDPOINT_ARN);
      expect(endpoint.acmeEndpointRef.acmeEndpointArn).toEqual(ENDPOINT_ARN);
      expect(endpoint.env.region).toEqual('us-east-1');
      expect(endpoint.env.account).toEqual('123456789012');
    });

    test('fails to access acmeEndpointUrl when imported by ARN', () => {
      const stack = new Stack();

      const endpoint = AcmeEndpoint.fromAcmeEndpointArn(stack, 'Endpoint', ENDPOINT_ARN);

      expect(() => endpoint.acmeEndpointUrl).toThrow(/the endpoint URL is not available on an ACME endpoint imported by ARN/);
    });

    test('fromAcmeEndpointAttributes', () => {
      const stack = new Stack();
      const url = 'https://acm-acme-enroll.us-east-1.api.aws/11111111-2222-3333-4444-555555555555/directory';

      const endpoint = AcmeEndpoint.fromAcmeEndpointAttributes(stack, 'Endpoint', {
        acmeEndpointArn: ENDPOINT_ARN,
        acmeEndpointUrl: url,
      });

      expect(endpoint.acmeEndpointArn).toEqual(ENDPOINT_ARN);
      expect(endpoint.acmeEndpointUrl).toEqual(url);
    });

    test('imported endpoint can create domain validations and bindings', () => {
      const stack = new Stack();

      const endpoint = AcmeEndpoint.fromAcmeEndpointArn(stack, 'Endpoint', ENDPOINT_ARN);
      endpoint.addDomainValidation('Example', { domainName: 'example.com' });
      endpoint.addExternalAccountBinding('Binding');

      const template = Template.fromStack(stack);
      template.hasResourceProperties('AWS::CertificateManager::AcmeDomainValidation', {
        AcmeEndpointArn: ENDPOINT_ARN,
      });
      template.hasResourceProperties('AWS::CertificateManager::AcmeExternalAccountBinding', {
        AcmeEndpointArn: ENDPOINT_ARN,
      });
    });
  });

  describe('metrics', () => {
    test('certificateIssuanceSuccess', () => {
      const stack = new Stack();
      const endpoint = new AcmeEndpoint(stack, 'Endpoint');

      const metric = endpoint.metrics.certificateIssuanceSuccess();

      expect(metric.namespace).toEqual('AWS/CertificateManager');
      expect(metric.metricName).toEqual('CertificateIssuanceSuccess');
      expect(metric.statistic).toEqual('Sum');
      expect(metric.period.toMinutes()).toEqual(5);
      expect(stack.resolve(metric.dimensions)).toEqual({
        AcmeEndpointArn: { 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] },
      });
    });

    test('certificateIssuanceFailed with overrides', () => {
      const stack = new Stack();
      const endpoint = AcmeEndpoint.fromAcmeEndpointArn(stack, 'Endpoint', ENDPOINT_ARN);

      const metric = endpoint.metrics.certificateIssuanceFailed({ period: Duration.hours(1) });

      expect(metric.metricName).toEqual('CertificateIssuanceFailed');
      expect(metric.period.toHours()).toEqual(1);
      expect(metric.dimensions).toEqual({ AcmeEndpointArn: ENDPOINT_ARN });
    });

    test('fails when dimensionsMap is set', () => {
      const stack = new Stack();
      const endpoint = AcmeEndpoint.fromAcmeEndpointArn(stack, 'Endpoint', ENDPOINT_ARN);

      expect(() => endpoint.metrics.metric('CertificateIssuanceSuccess', {
        dimensionsMap: { AcmeEndpointArn: 'other' },
      })).toThrow('dimensionsMap cannot be set for ACME endpoint metrics, which always use the AcmeEndpointArn dimension, got {"AcmeEndpointArn":"other"}');
    });
  });
});

describe('AcmeDomainValidation', () => {
  test('minimal domain validation', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.addDomainValidation('Example', { domainName: 'example.com' });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeDomainValidation', {
      AcmeEndpointArn: { 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] },
      DomainName: 'example.com',
      PrevalidationOptions: {
        DnsPrevalidation: {
          HostedZoneId: Match.absent(),
          DomainScope: Match.absent(),
        },
      },
    });
  });

  test('renders hosted zone, domain scope and tags', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const zone = route53.HostedZone.fromHostedZoneId(stack, 'Zone', 'Z0123456789ABCDEFGHIJ');

    new AcmeDomainValidation(stack, 'Example', {
      endpoint,
      domainName: 'example.com',
      prevalidation: AcmeDomainPrevalidation.dns({
        hostedZone: zone,
        allowExactDomain: true,
        allowSubdomains: true,
        allowWildcards: false,
      }),
      tags: { env: 'test' },
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeDomainValidation', {
      DomainName: 'example.com',
      PrevalidationOptions: {
        DnsPrevalidation: {
          HostedZoneId: 'Z0123456789ABCDEFGHIJ',
          DomainScope: { ExactDomain: 'ENABLED', Subdomains: 'ENABLED', Wildcards: 'DISABLED' },
        },
      },
      Tags: [{ Key: 'env', Value: 'test' }],
    });
  });

  test('warns when no hosted zone is specified', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.addDomainValidation('Example', { domainName: 'example.com' });

    Annotations.fromStack(stack).hasWarning('/Default/Endpoint/Example', Match.stringLikeRegexp('no hostedZone is specified, so the DNS validation record must be created manually.*\\[ack: @aws-cdk/aws-certificatemanager:acmeDomainValidationWithoutHostedZone\\]'));
  });

  test('does not warn when a hosted zone is specified', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.addDomainValidation('Example', {
      domainName: 'example.com',
      prevalidation: AcmeDomainPrevalidation.dns({
        hostedZone: route53.HostedZone.fromHostedZoneId(stack, 'Zone', 'Z0123456789ABCDEFGHIJ'),
      }),
    });

    Annotations.fromStack(stack).hasNoWarning('*', Match.anyValue());
  });

  test('only renders the domain scope settings that are set', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.addDomainValidation('Example', {
      domainName: 'example.com',
      prevalidation: AcmeDomainPrevalidation.dns({ allowWildcards: false }),
    });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeDomainValidation', {
      PrevalidationOptions: {
        DnsPrevalidation: {
          DomainScope: Match.objectEquals({ Wildcards: 'DISABLED' }),
        },
      },
    });
  });

  test.each([
    [{ allowExactDomain: false }],
    [{ allowExactDomain: false, allowSubdomains: false }],
    [{ allowExactDomain: false, allowWildcards: false }],
    [{ allowExactDomain: false, allowSubdomains: false, allowWildcards: false }],
  ])('fails when no domain scope is enabled with %j', (scope) => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    expect(() => endpoint.addDomainValidation('Example', {
      domainName: 'example.com',
      prevalidation: AcmeDomainPrevalidation.dns(scope),
    })).toThrow(/at least one of allowExactDomain, allowSubdomains and allowWildcards must be enabled/);
  });

  test.each([
    [{ allowExactDomain: false, allowSubdomains: true }],
    [{ allowExactDomain: false, allowWildcards: true }],
    [{ allowSubdomains: false, allowWildcards: false }],
  ])('accepts a domain scope with an enabled option from %j', (scope) => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.addDomainValidation('Example', {
      domainName: 'example.com',
      prevalidation: AcmeDomainPrevalidation.dns(scope),
    });

    Template.fromStack(stack).resourceCountIs('AWS::CertificateManager::AcmeDomainValidation', 1);
  });

  test('warns when DNS prevalidation has no hosted zone', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.addDomainValidation('Example', {
      domainName: 'example.com',
      prevalidation: AcmeDomainPrevalidation.dns({ allowSubdomains: true }),
    });

    Annotations.fromStack(stack).hasWarning('/Default/Endpoint/Example', Match.stringLikeRegexp('\\[ack: @aws-cdk/aws-certificatemanager:acmeDomainValidationWithoutHostedZone\\]'));
  });

  test('renders the same template for no prevalidation and an empty DNS prevalidation', () => {
    const withDefault = new Stack();
    new AcmeEndpoint(withDefault, 'Endpoint').addDomainValidation('Example', { domainName: 'example.com' });
    const withDns = new Stack();
    new AcmeEndpoint(withDns, 'Endpoint').addDomainValidation('Example', {
      domainName: 'example.com',
      prevalidation: AcmeDomainPrevalidation.dns(),
    });

    expect(Template.fromStack(withDns).toJSON()).toEqual(Template.fromStack(withDefault).toJSON());
  });

  test('exposes the ARN attribute', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    const validation = endpoint.addDomainValidation('Example', { domainName: 'example.com' });

    expect(stack.resolve(validation.acmeDomainValidationArn)).toEqual({
      'Fn::GetAtt': [expect.stringMatching(/^EndpointExample/), 'Arn'],
    });
    expect(stack.resolve(validation.acmeDomainValidationRef.acmeDomainValidationArn))
      .toEqual(stack.resolve(validation.acmeDomainValidationArn));
  });

  test('fromAcmeDomainValidationArn', () => {
    const stack = new Stack();
    const arn = `${ENDPOINT_ARN}/acme-domain-validation/66666666-7777-8888-9999-000000000000`;

    const validation = AcmeDomainValidation.fromAcmeDomainValidationArn(stack, 'Validation', arn);

    expect(validation.acmeDomainValidationArn).toEqual(arn);
    expect(validation.acmeDomainValidationRef.acmeDomainValidationArn).toEqual(arn);
  });
});

describe('AcmeExternalAccountBinding', () => {
  test('creates a default role trusted by the ACME service', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.addExternalAccountBinding('Binding');

    const template = Template.fromStack(stack);
    const trustConditions = {
      StringLikeIfExists: { 'sts:SourceIdentity': 'acm-acme-*' },
      StringEquals: { 'aws:SourceAccount': { Ref: 'AWS::AccountId' } },
    };
    template.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [
          {
            Action: ['sts:AssumeRole', 'sts:TagSession'],
            Effect: 'Allow',
            Principal: { Service: 'acm-acme.amazonaws.com' },
            Condition: trustConditions,
          },
          {
            Action: 'sts:SetSourceIdentity',
            Effect: 'Allow',
            Principal: { Service: 'acm-acme.amazonaws.com' },
            Condition: trustConditions,
          },
        ],
      },
    });
    template.hasResourceProperties('AWS::CertificateManager::AcmeExternalAccountBinding', {
      AcmeEndpointArn: { 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] },
      RoleArn: { 'Fn::GetAtt': [Match.stringLikeRegexp('^EndpointBindingRole'), 'Arn'] },
      Expiration: Match.absent(),
    });
  });

  test('default role may issue, tag and revoke ACME certificates only', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.addExternalAccountBinding('Binding');

    const acmeOrigin = {
      StringEquals: {
        'acm:CertificateKeyPairOrigin': 'ACME',
        'aws:PrincipalTag/acme-endpoint-arn': { 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] },
      },
    };
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: 'acm:RequestCertificate',
            Effect: 'Allow',
            Resource: '*',
            Condition: acmeOrigin,
          },
          {
            Action: ['acm:AddTagsToCertificate', 'acm:RevokeCertificate'],
            Effect: 'Allow',
            Resource: {
              'Fn::Join': ['', [
                'arn:',
                { Ref: 'AWS::Partition' },
                ':acm:',
                { Ref: 'AWS::Region' },
                ':',
                { Ref: 'AWS::AccountId' },
                ':certificate/*',
              ]],
            },
            Condition: acmeOrigin,
          },
        ],
      },
    });
  });

  test('adds the ACME permissions to a provided imported role', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const role = iam.Role.fromRoleArn(stack, 'Role', 'arn:aws:iam::123456789012:role/AcmeIssuance');

    const binding = new AcmeExternalAccountBinding(stack, 'Binding', { endpoint, role });

    expect(binding.role).toBe(role);
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::CertificateManager::AcmeExternalAccountBinding', {
      RoleArn: 'arn:aws:iam::123456789012:role/AcmeIssuance',
    });
    template.resourceCountIs('AWS::IAM::Role', 0);
    template.hasResourceProperties('AWS::IAM::Policy', {
      Roles: ['AcmeIssuance'],
      PolicyDocument: {
        Statement: issueStatements({ 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] }),
      },
    });
  });

  test('binding is created after its default role and the role policy', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.addExternalAccountBinding('Binding');

    const template = Template.fromStack(stack);
    const roleId = Object.keys(template.findResources('AWS::IAM::Role'))[0];
    const policyId = Object.keys(template.findResources('AWS::IAM::Policy'))[0];
    const binding = Object.values(template.findResources('AWS::CertificateManager::AcmeExternalAccountBinding'))[0];
    expect(binding.DependsOn).toEqual(expect.arrayContaining([roleId, policyId]));
  });

  test('binding is created after a provided role and its policy in the same stack', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const role = new iam.Role(stack, 'Role', { assumedBy: new iam.ServicePrincipal('acm-acme.amazonaws.com') });
    role.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['acm:RequestCertificate'], resources: ['*'] }));

    endpoint.addExternalAccountBinding('Binding', { role });

    const template = Template.fromStack(stack);
    const roleId = Object.keys(template.findResources('AWS::IAM::Role'))[0];
    const policyId = Object.keys(template.findResources('AWS::IAM::Policy'))[0];
    const binding = Object.values(template.findResources('AWS::CertificateManager::AcmeExternalAccountBinding'))[0];
    expect(binding.DependsOn).toEqual(expect.arrayContaining([roleId, policyId]));
  });

  test('adds the ACME permissions to a provided role created in the stack', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const role = new iam.Role(stack, 'Role', { assumedBy: new iam.ServicePrincipal('acm-acme.amazonaws.com') });

    endpoint.addExternalAccountBinding('Binding', { role });

    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::IAM::Role', 1);
    template.hasResourceProperties('AWS::IAM::Policy', {
      Roles: [{ Ref: 'Role1ABCC5F0' }],
      PolicyDocument: {
        Statement: issueStatements({ 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] }),
      },
    });
  });

  test('default role of a binding on an imported endpoint is scoped to that endpoint', () => {
    const stack = new Stack();
    const endpoint = AcmeEndpoint.fromAcmeEndpointArn(stack, 'Endpoint', ENDPOINT_ARN);

    endpoint.addExternalAccountBinding('Binding');

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'acm:RequestCertificate',
            Condition: {
              StringEquals: {
                'acm:CertificateKeyPairOrigin': 'ACME',
                'aws:PrincipalTag/acme-endpoint-arn': ENDPOINT_ARN,
              },
            },
          }),
        ]),
      },
    });
  });

  test.each([
    [Duration.days(30), 'DAYS', 30],
    [Duration.hours(48), 'DAYS', 2],
    [Duration.hours(36), 'HOURS', 36],
    [Duration.minutes(120), 'HOURS', 2],
    [Duration.minutes(90), 'MINUTES', 90],
    [Duration.seconds(60), 'MINUTES', 1],
  ])('renders expiration %s as %s', (expiration, type, value) => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.addExternalAccountBinding('Binding', { expiration });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeExternalAccountBinding', {
      Expiration: { Type: type, Value: value },
    });
  });

  test.each([Duration.seconds(30), Duration.seconds(90), Duration.millis(0)])('fails for expiration %s', (expiration) => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    expect(() => endpoint.addExternalAccountBinding('Binding', { expiration }))
      .toThrow(/expiration must be a whole number of minutes and at least 1 minute/);
  });

  test.each([
    ['DAYS', (amount: number) => Duration.days(amount)],
    ['HOURS', (amount: number) => Duration.hours(amount)],
    ['MINUTES', (amount: number) => Duration.minutes(amount)],
  ])('renders an unresolved expiration in %s', (type, duration) => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const amount = new CfnParameter(stack, 'Amount', { type: 'Number' });

    endpoint.addExternalAccountBinding('Binding', { expiration: duration(amount.valueAsNumber) });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeExternalAccountBinding', {
      Expiration: { Type: type, Value: { Ref: 'Amount' } },
    });
  });

  test('fails for an unresolved expiration in seconds', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const amount = new CfnParameter(stack, 'Amount', { type: 'Number' });

    expect(() => endpoint.addExternalAccountBinding('Binding', { expiration: Duration.seconds(amount.valueAsNumber) }))
      .toThrow(/Duration must be specified as 'Duration.minutes\(\)'/);
  });

  test('addToRolePolicy adds a statement to the default role', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    const binding = endpoint.addExternalAccountBinding('Binding');
    binding.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.DENY,
      actions: ['acm:RequestCertificate'],
      resources: ['*'],
    }));

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([{ Action: 'acm:RequestCertificate', Effect: 'Deny', Resource: '*' }]),
      },
      Roles: [{ Ref: Match.stringLikeRegexp('^EndpointBindingRole') }],
    });
  });

  test('addToRolePolicy adds a statement to a provided role', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const role = new iam.Role(stack, 'Role', { assumedBy: new iam.ServicePrincipal('acm-acme.amazonaws.com') });

    const binding = endpoint.addExternalAccountBinding('Binding', { role });
    binding.addToRolePolicy(new iam.PolicyStatement({ actions: ['acm:RequestCertificate'], resources: ['*'] }));

    expect(binding.grantPrincipal).toBe(role);
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([{ Action: 'acm:RequestCertificate', Effect: 'Allow', Resource: '*' }]),
      },
      Roles: [{ Ref: Match.stringLikeRegexp('^Role') }],
    });
  });

  test('renders tags', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.addExternalAccountBinding('Binding', { tags: { team: 'web' } });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeExternalAccountBinding', {
      Tags: [{ Key: 'team', Value: 'web' }],
    });
  });

  test('fromAcmeExternalAccountBindingArn', () => {
    const stack = new Stack();
    const arn = `${ENDPOINT_ARN}/acme-external-account-binding/66666666-7777-8888-9999-000000000000`;

    const binding = AcmeExternalAccountBinding.fromAcmeExternalAccountBindingArn(stack, 'Binding', arn);

    expect(binding.acmeExternalAccountBindingArn).toEqual(arn);
    expect(binding.acmeExternalAccountBindingRef.acmeExternalAccountBindingArn).toEqual(arn);
    expect(binding.role).toBeUndefined();
  });

  test('addToRolePolicy on an imported binding adds a warning', () => {
    const stack = new Stack();
    const binding = AcmeExternalAccountBinding.fromAcmeExternalAccountBindingArn(
      stack, 'Binding', `${ENDPOINT_ARN}/acme-external-account-binding/66666666-7777-8888-9999-000000000000`);

    binding.addToRolePolicy(new iam.PolicyStatement({ actions: ['acm:RequestCertificate'], resources: ['*'] }));

    Annotations.fromStack(stack).hasWarning('/Default/Binding', Match.stringLikeRegexp('Add statement to this resource\'s role'));
  });
});

describe('empty tags', () => {
  test('a domain validation omits Tags for an empty map', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.addDomainValidation('Example', { domainName: 'example.com', tags: {} });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeDomainValidation', {
      Tags: Match.absent(),
    });
  });

  test('an external account binding omits Tags for an empty map', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.addExternalAccountBinding('Binding', { tags: {} });

    Template.fromStack(stack).hasResourceProperties('AWS::CertificateManager::AcmeExternalAccountBinding', {
      Tags: Match.absent(),
    });
  });
});

describe('static type checks', () => {
  test('isAcmeEndpoint is true only for an AcmeEndpoint construct', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const imported = AcmeEndpoint.fromAcmeEndpointArn(stack, 'Imported', ENDPOINT_ARN);

    expect(AcmeEndpoint.isAcmeEndpoint(endpoint)).toBe(true);
    expect(AcmeEndpoint.isAcmeEndpoint(imported)).toBe(false);
    expect(AcmeEndpoint.isAcmeEndpoint(stack)).toBe(false);
    expect(AcmeEndpoint.isAcmeEndpoint(null)).toBe(false);
    expect(AcmeEndpoint.isAcmeEndpoint(undefined)).toBe(false);
  });

  test('isAcmeDomainValidation is true only for an AcmeDomainValidation construct', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const validation = endpoint.addDomainValidation('Example', { domainName: 'example.com' });
    const imported = AcmeDomainValidation.fromAcmeDomainValidationArn(stack, 'Imported',
      `${ENDPOINT_ARN}/acme-domain-validation/66666666-7777-8888-9999-000000000000`);

    expect(AcmeDomainValidation.isAcmeDomainValidation(validation)).toBe(true);
    expect(AcmeDomainValidation.isAcmeDomainValidation(imported)).toBe(false);
    expect(AcmeDomainValidation.isAcmeDomainValidation(endpoint)).toBe(false);
    expect(AcmeDomainValidation.isAcmeDomainValidation(null)).toBe(false);
  });

  test('isAcmeExternalAccountBinding is true only for an AcmeExternalAccountBinding construct', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const binding = endpoint.addExternalAccountBinding('Binding');
    const imported = AcmeExternalAccountBinding.fromAcmeExternalAccountBindingArn(stack, 'Imported',
      `${ENDPOINT_ARN}/acme-external-account-binding/66666666-7777-8888-9999-000000000000`);

    expect(AcmeExternalAccountBinding.isAcmeExternalAccountBinding(binding)).toBe(true);
    expect(AcmeExternalAccountBinding.isAcmeExternalAccountBinding(imported)).toBe(false);
    expect(AcmeExternalAccountBinding.isAcmeExternalAccountBinding(endpoint)).toBe(false);
    expect(AcmeExternalAccountBinding.isAcmeExternalAccountBinding(null)).toBe(false);
  });
});

describe('grants', () => {
  test('externalAccountBindingRole grants issue, tag and revoke to a role', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const role = new iam.Role(stack, 'Role', { assumedBy: new iam.ServicePrincipal('acm-acme.amazonaws.com') });

    endpoint.grants.externalAccountBindingRole(role);

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      Roles: [{ Ref: 'Role1ABCC5F0' }],
      PolicyDocument: {
        Statement: issueStatements({ 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] }),
      },
    });
  });

  test('externalAccountBindingRole grants to a user', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const user = new iam.User(stack, 'User');

    endpoint.grants.externalAccountBindingRole(user);

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      Users: [{ Ref: 'User00B015A1' }],
      PolicyDocument: {
        Statement: issueStatements({ 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] }),
      },
    });
  });

  test('externalAccountBindingRole uses the region and account of an imported endpoint', () => {
    const stack = new Stack(undefined, 'Stack', { env: { account: '111111111111', region: 'eu-west-1' } });
    const endpointArn = 'arn:aws:acm:ap-southeast-2:222222222222:acme-endpoint/11111111-2222-3333-4444-555555555555';
    const endpoint = AcmeEndpoint.fromAcmeEndpointArn(stack, 'Endpoint', endpointArn);
    const role = new iam.Role(stack, 'Role', { assumedBy: new iam.ServicePrincipal('acm-acme.amazonaws.com') });

    endpoint.grants.externalAccountBindingRole(role);

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([Match.objectLike({
          Action: ['acm:AddTagsToCertificate', 'acm:RevokeCertificate'],
          Resource: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':acm:ap-southeast-2:222222222222:certificate/*']] },
        })]),
      },
    });
  });

  test('externalAccountBindingRole grants to an imported role', () => {
    const stack = new Stack();
    const endpoint = AcmeEndpoint.fromAcmeEndpointArn(stack, 'Endpoint', ENDPOINT_ARN);
    const role = iam.Role.fromRoleArn(stack, 'Role', 'arn:aws:iam::123456789012:role/acme-issuance');

    endpoint.grants.externalAccountBindingRole(role);

    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      Roles: ['acme-issuance'],
      PolicyDocument: {
        Statement: issueStatements(ENDPOINT_ARN, { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':acm:us-east-1:123456789012:certificate/*']] }),
      },
    });
  });

  test('externalAccountBindingRole returns a grant that cannot be added to a service principal', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    const grant = endpoint.grants.externalAccountBindingRole(new iam.ServicePrincipal('acm-acme.amazonaws.com'));

    expect(grant.success).toBe(false);
  });

  test('a provided role gets the same permissions as the default role', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const role = new iam.Role(stack, 'Role', { assumedBy: new iam.ServicePrincipal('acm-acme.amazonaws.com') });

    endpoint.addExternalAccountBinding('Provided', { role });
    endpoint.addExternalAccountBinding('Generated');

    const policies = Template.fromStack(stack).findResources('AWS::IAM::Policy');
    const statements = Object.values(policies).map((policy: any) => policy.Properties.PolicyDocument.Statement);
    expect(statements).toHaveLength(2);
    expect(statements[0]).toEqual(statements[1]);
  });
});

describe('role in another stack', () => {
  test('adds no permissions and warns when the provided role is in another stack', () => {
    const app = new App();
    const roleStack = new Stack(app, 'RoleStack');
    const acmeStack = new Stack(app, 'AcmeStack');
    const role = new iam.Role(roleStack, 'Role', { assumedBy: new iam.ServicePrincipal('acm-acme.amazonaws.com') });
    const endpoint = new AcmeEndpoint(acmeStack, 'Endpoint');

    endpoint.addExternalAccountBinding('Binding', { role });

    expect(() => app.synth()).not.toThrow();
    Template.fromStack(roleStack).resourceCountIs('AWS::IAM::Policy', 0);
    Template.fromStack(acmeStack).resourceCountIs('AWS::IAM::Policy', 0);
    Annotations.fromStack(acmeStack).hasWarning('/AcmeStack/Endpoint/Binding', Match.stringLikeRegexp('the role is in another stack, so no permissions are added to it.*\\[ack: @aws-cdk/aws-certificatemanager:acmeExternalAccountBindingRoleInOtherStack\\]'));
  });

  test('adds the permissions in the binding stack to a role imported from another stack', () => {
    const app = new App();
    const roleStack = new Stack(app, 'RoleStack');
    const acmeStack = new Stack(app, 'AcmeStack');
    const sharedRole = new iam.Role(roleStack, 'Role', { assumedBy: new iam.ServicePrincipal('acm-acme.amazonaws.com') });
    const endpoint = new AcmeEndpoint(acmeStack, 'Endpoint');
    const role = iam.Role.fromRoleArn(acmeStack, 'SharedRole', sharedRole.roleArn);

    endpoint.addExternalAccountBinding('Binding', { role });

    expect(() => app.synth()).not.toThrow();
    Template.fromStack(roleStack).resourceCountIs('AWS::IAM::Policy', 0);
    Template.fromStack(acmeStack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: issueStatements({ 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] }),
      },
    });
    Annotations.fromStack(acmeStack).hasNoWarning('*', Match.stringLikeRegexp('acmeExternalAccountBindingRoleInOtherStack'));
  });
});

describe('events', () => {
  test('onEvent matches ACM events of the endpoint', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.events.onEvent('AllEvents');

    Template.fromStack(stack).hasResourceProperties('AWS::Events::Rule', {
      EventPattern: Match.objectEquals({
        source: ['aws.acm'],
        detail: { AcmeEndpointArn: [{ 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] }] },
      }),
      State: 'ENABLED',
    });
  });

  test.each([
    ['onCertificateAvailable', 'ACM Certificate Available'],
    ['onCertificateApproachingExpiration', 'ACM Certificate Approaching Expiration'],
    ['onCertificateExpired', 'ACM Certificate Expired'],
    ['onCertificateRevoked', 'ACM Certificate Revoked'],
  ] as const)('%s matches the %s detail type of the endpoint', (method, detailType) => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');

    endpoint.events[method]('Rule');

    Template.fromStack(stack).hasResourceProperties('AWS::Events::Rule', {
      EventPattern: Match.objectEquals({
        'source': ['aws.acm'],
        'detail-type': [detailType],
        'detail': { AcmeEndpointArn: [{ 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] }] },
      }),
    });
  });

  test('adds the target and merges a custom event pattern', () => {
    const stack = new Stack();
    const endpoint = new AcmeEndpoint(stack, 'Endpoint');
    const queue = new sqs.Queue(stack, 'Queue');

    endpoint.events.onCertificateApproachingExpiration('Rule', {
      target: new targets.SqsQueue(queue),
      eventPattern: { detail: { DaysToExpiry: [7] } },
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::Events::Rule', {
      EventPattern: {
        'source': ['aws.acm'],
        'detail-type': ['ACM Certificate Approaching Expiration'],
        'detail': {
          DaysToExpiry: [7],
          AcmeEndpointArn: [{ 'Fn::GetAtt': ['EndpointEEF1FD8F', 'AcmeEndpointArn'] }],
        },
      },
      Targets: [Match.objectLike({ Arn: { 'Fn::GetAtt': [Match.stringLikeRegexp('^Queue'), 'Arn'] } })],
    });
  });

  test('works on an imported endpoint', () => {
    const stack = new Stack();
    const endpoint = AcmeEndpoint.fromAcmeEndpointArn(stack, 'Endpoint', ENDPOINT_ARN);

    endpoint.events.onCertificateExpired('Rule');

    Template.fromStack(stack).hasResourceProperties('AWS::Events::Rule', {
      EventPattern: {
        detail: { AcmeEndpointArn: [ENDPOINT_ARN] },
      },
    });
  });
});
