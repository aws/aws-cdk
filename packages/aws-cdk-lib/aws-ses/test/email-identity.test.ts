import { Template } from '../../assertions';
import type { Grant, IGrantable } from '../../aws-iam';
import { User } from '../../aws-iam';
import * as route53 from '../../aws-route53';
import { SecretValue, Stack } from '../../core';
import { ConfigurationSet, DkimIdentity, EmailIdentity, Identity, MailFromBehaviorOnMxFailure } from '../lib';

let stack: Stack;
beforeEach(() => {
  stack = new Stack();
});

test('default email identity for a domain', () => {
  new EmailIdentity(stack, 'Identity', {
    identity: Identity.domain('cdk.dev'),
  });

  Template.fromStack(stack).hasResourceProperties('AWS::SES::EmailIdentity', {
    EmailIdentity: 'cdk.dev',
  });
});

test('email identity from a hosted zone with easy dkim', () => {
  const hostedZone = new route53.PublicHostedZone(stack, 'HostedZone', {
    zoneName: 'cdk.dev',
  });

  new EmailIdentity(stack, 'Identity', {
    identity: Identity.publicHostedZone(hostedZone),
    configurationSet: new ConfigurationSet(stack, 'ConfigurationSet'),
  });

  Template.fromStack(stack).hasResourceProperties('AWS::SES::EmailIdentity', {
    EmailIdentity: 'cdk.dev',
    ConfigurationSetAttributes: {
      ConfigurationSetName: {
        Ref: 'ConfigurationSet3DD38186',
      },
    },
  });

  Template.fromStack(stack).resourceCountIs('AWS::Route53::RecordSet', 3);

  Template.fromStack(stack).hasResourceProperties('AWS::Route53::RecordSet', {
    Name: {
      'Fn::GetAtt': [
        'Identity2D60E2CC',
        'DkimDNSTokenName1',
      ],
    },
    Type: 'CNAME',
    HostedZoneId: {
      Ref: 'HostedZoneDB99F866',
    },
    ResourceRecords: [
      {
        'Fn::GetAtt': [
          'Identity2D60E2CC',
          'DkimDNSTokenValue1',
        ],
      },
    ],
  });

  Template.fromStack(stack).hasResourceProperties('AWS::Route53::RecordSet', {
    Name: {
      'Fn::GetAtt': [
        'Identity2D60E2CC',
        'DkimDNSTokenName2',
      ],
    },
    Type: 'CNAME',
    HostedZoneId: {
      Ref: 'HostedZoneDB99F866',
    },
    ResourceRecords: [
      {
        'Fn::GetAtt': [
          'Identity2D60E2CC',
          'DkimDNSTokenValue2',
        ],
      },
    ],
  });

  Template.fromStack(stack).hasResourceProperties('AWS::Route53::RecordSet', {
    Name: {
      'Fn::GetAtt': [
        'Identity2D60E2CC',
        'DkimDNSTokenName3',
      ],
    },
    Type: 'CNAME',
    HostedZoneId: {
      Ref: 'HostedZoneDB99F866',
    },
    ResourceRecords: [
      {
        'Fn::GetAtt': [
          'Identity2D60E2CC',
          'DkimDNSTokenValue3',
        ],
      },
    ],
  });
});

test('email identity from a hosted zone with BYO dkim', () => {
  const hostedZone = new route53.PublicHostedZone(stack, 'HostedZone', {
    zoneName: 'cdk.dev',
  });

  new EmailIdentity(stack, 'Identity', {
    identity: Identity.publicHostedZone(hostedZone),
    dkimIdentity: DkimIdentity.byoDkim({
      privateKey: SecretValue.secretsManager('my-secret'),
      selector: 'selector',
      publicKey: 'public-key',
    }),
  });

  Template.fromStack(stack).hasResourceProperties('AWS::SES::EmailIdentity', {
    EmailIdentity: 'cdk.dev',
    DkimSigningAttributes: {
      DomainSigningPrivateKey: '{{resolve:secretsmanager:my-secret:SecretString:::}}',
      DomainSigningSelector: 'selector',
    },
  });

  Template.fromStack(stack).resourceCountIs('AWS::Route53::RecordSet', 1);

  Template.fromStack(stack).hasResourceProperties('AWS::Route53::RecordSet', {
    Name: 'selector._domainkey.cdk.dev.',
    Type: 'TXT',
    HostedZoneId: {
      Ref: 'HostedZoneDB99F866',
    },
    ResourceRecords: [
      '"p=public-key"',
    ],
  });
});

test('with mail from and hosted zone', () => {
  const hostedZone = new route53.PublicHostedZone(stack, 'HostedZone', {
    zoneName: 'cdk.dev',
  });

  new EmailIdentity(stack, 'Identity', {
    identity: Identity.publicHostedZone(hostedZone),
    mailFromDomain: 'mail.cdk.dev',
    mailFromBehaviorOnMxFailure: MailFromBehaviorOnMxFailure.REJECT_MESSAGE,
  });

  Template.fromStack(stack).hasResourceProperties('AWS::SES::EmailIdentity', {
    MailFromAttributes: {
      BehaviorOnMxFailure: 'REJECT_MESSAGE',
      MailFromDomain: 'mail.cdk.dev',
    },
  });

  Template.fromStack(stack).hasResourceProperties('AWS::Route53::RecordSet', {
    Name: 'mail.cdk.dev.',
    Type: 'MX',
    HostedZoneId: {
      Ref: 'HostedZoneDB99F866',
    },
    ResourceRecords: [
      {
        'Fn::Join': [
          '',
          [
            '10 feedback-smtp.',
            {
              Ref: 'AWS::Region',
            },
            '.amazonses.com',
          ],
        ],
      },
    ],
  });

  Template.fromStack(stack).hasResourceProperties('AWS::Route53::RecordSet', {
    Name: 'mail.cdk.dev.',
    Type: 'TXT',
    HostedZoneId: {
      Ref: 'HostedZoneDB99F866',
    },
    ResourceRecords: [
      '"v=spf1 include:amazonses.com ~all"',
    ],
  });
});

describe('import', () => {
  test('import email identity by ARN works correctly', () => {
    const emailIdentity = EmailIdentity.fromEmailIdentityArn(stack, 'Identity', 'arn:aws:ses:us-west-2:123456789012:identity/cdk.dev');
    expect(emailIdentity.emailIdentityName).toEqual('cdk.dev');
    expect(emailIdentity.emailIdentityArn).toEqual('arn:aws:ses:us-west-2:123456789012:identity/cdk.dev');
  });

  test('import email identity by ARN fails with invalid ARN', () => {
    expect(
      () => EmailIdentity.fromEmailIdentityArn(stack, 'Identity', 'arn:aws:s3:us-west-2:123456789012:bucket/cdk.dev'),
    ).toThrow('Invalid email identity ARN: arn:aws:s3:us-west-2:123456789012:bucket/cdk.dev');
  });
});

describe('grants', () => {
  test('grant on a domain identity', () => {
    // GIVEN
    stack = new Stack(undefined, 'Stack', { env: { region: 'us-west-2', account: '123456789012' } });
    const user = new User(stack, 'User');
    const emailIdentity = new EmailIdentity(stack, 'Identity', {
      identity: Identity.domain('cdk.dev'),
    });

    // WHEN
    emailIdentity.grant(user, 'ses:action1', 'ses:action2');

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: ['ses:action1', 'ses:action2'],
            Effect: 'Allow',
            Resource: {
              'Fn::Join': [
                '',
                [
                  'arn:',
                  { Ref: 'AWS::Partition' },
                  ':ses:us-west-2:123456789012:identity/',
                  { Ref: 'Identity2D60E2CC' },
                ],
              ],
            },
          },
        ],
        Version: '2012-10-17',
      },
      PolicyName: 'UserDefaultPolicy1F97781E',
      Users: [
        {
          Ref: 'User00B015A1',
        },
      ],
    });
  });

  test('grant on an email identity from name', () => {
    // GIVEN
    stack = new Stack(undefined, 'Stack', { env: { region: 'us-west-2', account: '123456789012' } });
    const user = new User(stack, 'User');
    const emailIdentity = EmailIdentity.fromEmailIdentityName(
      stack,
      'Identity',
      'cdk.dev',
    );

    // WHEN
    emailIdentity.grant(user, 'ses:action1', 'ses:action2');

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: [
              'ses:action1',
              'ses:action2',
            ],
            Effect: 'Allow',
            Resource: {
              'Fn::Join': [
                '',
                [
                  'arn:',
                  { Ref: 'AWS::Partition' },
                  ':ses:us-west-2:123456789012:identity/cdk.dev',
                ],
              ],
            },
          },
        ],
        Version: '2012-10-17',
      },
      PolicyName: 'UserDefaultPolicy1F97781E',
      Users: [
        {
          Ref: 'User00B015A1',
        },
      ],
    });
  });

  test('grantSendEmail', () => {
    // GIVEN
    stack = new Stack(undefined, 'Stack', { env: { region: 'us-west-2', account: '123456789012' } });
    const user = new User(stack, 'User');
    const emailIdentity = EmailIdentity.fromEmailIdentityName(
      stack,
      'Identity',
      'cdk.dev',
    );

    // WHEN
    emailIdentity.grantSendEmail(user);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: [
              'ses:SendEmail',
              'ses:SendRawEmail',
            ],
            Effect: 'Allow',
            Resource: {
              'Fn::Join': [
                '',
                [
                  'arn:',
                  { Ref: 'AWS::Partition' },
                  ':ses:us-west-2:123456789012:identity/cdk.dev',
                ],
              ],
            },
          },
        ],
        Version: '2012-10-17',
      },
      PolicyName: 'UserDefaultPolicy1F97781E',
      Users: [
        {
          Ref: 'User00B015A1',
        },
      ],
    });
  });

  test('grantSendEmail on an email identity without a configuration set', () => {
    // GIVEN
    stack = new Stack(undefined, 'Stack', { env: { region: 'us-west-2', account: '123456789012' } });
    const user = new User(stack, 'User');
    const emailIdentity = new EmailIdentity(stack, 'Identity', {
      identity: Identity.domain('cdk.dev'),
    });

    // WHEN
    emailIdentity.grantSendEmail(user);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: ['ses:SendEmail', 'ses:SendRawEmail'],
            Effect: 'Allow',
            Resource: {
              'Fn::Join': [
                '',
                [
                  'arn:',
                  { Ref: 'AWS::Partition' },
                  ':ses:us-west-2:123456789012:identity/',
                  { Ref: 'Identity2D60E2CC' },
                ],
              ],
            },
          },
        ],
      },
    });
  });

  test('grantSendEmail without a configuration set goes through grant()', () => {
    // GIVEN
    stack = new Stack(undefined, 'Stack', { env: { region: 'us-west-2', account: '123456789012' } });
    const user = new User(stack, 'User');
    const calls: string[][] = [];
    class TrackingEmailIdentity extends EmailIdentity {
      public grant(grantee: IGrantable, ...actions: string[]): Grant {
        calls.push(actions);
        return super.grant(grantee, ...actions);
      }
    }
    const emailIdentity = new TrackingEmailIdentity(stack, 'Identity', {
      identity: Identity.domain('cdk.dev'),
    });

    // WHEN
    emailIdentity.grantSendEmail(user);

    // THEN
    expect(calls).toEqual([['ses:SendEmail', 'ses:SendRawEmail']]);
  });

  test('grantSendEmail with a configuration set goes through grant()', () => {
    // GIVEN
    stack = new Stack(undefined, 'Stack', { env: { region: 'us-west-2', account: '123456789012' } });
    const user = new User(stack, 'User');
    const calls: string[][] = [];
    class TrackingEmailIdentity extends EmailIdentity {
      public grant(grantee: IGrantable, ...actions: string[]): Grant {
        calls.push(actions);
        return super.grant(grantee, ...actions);
      }
    }
    const emailIdentity = new TrackingEmailIdentity(stack, 'Identity', {
      identity: Identity.domain('cdk.dev'),
      configurationSet: new ConfigurationSet(stack, 'ConfigurationSet'),
    });

    // WHEN
    emailIdentity.grantSendEmail(user);

    // THEN
    expect(calls).toEqual([['ses:SendEmail', 'ses:SendRawEmail']]);
  });

  test('grantSendEmail on an email identity with a configuration set also grants on the configuration set', () => {
    // GIVEN
    stack = new Stack(undefined, 'Stack', { env: { region: 'us-west-2', account: '123456789012' } });
    const user = new User(stack, 'User');
    const configurationSet = new ConfigurationSet(stack, 'ConfigurationSet');
    const emailIdentity = new EmailIdentity(stack, 'Identity', {
      identity: Identity.domain('cdk.dev'),
      configurationSet,
    });

    // WHEN
    emailIdentity.grantSendEmail(user);

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: ['ses:SendEmail', 'ses:SendRawEmail'],
            Effect: 'Allow',
            Resource: {
              'Fn::Join': [
                '',
                [
                  'arn:',
                  { Ref: 'AWS::Partition' },
                  ':ses:us-west-2:123456789012:identity/',
                  { Ref: 'Identity2D60E2CC' },
                ],
              ],
            },
          },
          {
            Action: ['ses:SendEmail', 'ses:SendRawEmail'],
            Effect: 'Allow',
            Resource: {
              'Fn::Join': [
                '',
                [
                  'arn:',
                  { Ref: 'AWS::Partition' },
                  ':ses:us-west-2:123456789012:configuration-set/',
                  { Ref: 'ConfigurationSet3DD38186' },
                ],
              ],
            },
          },
        ],
      },
    });
  });
});
