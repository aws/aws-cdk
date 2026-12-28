import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { Construct } from 'constructs';
import { Match, Template } from '../../assertions';
import * as cdk from '../../core';
import * as cloudwatch from '../lib';

const SPACE_ARN = 'arn:aws:cloudwatch:us-east-1:123456789012:space/abcd1234-5678-90ab-cdef-1234567890ab';
const SPACE_ID = 'abcd1234-5678-90ab-cdef-1234567890ab';
const DASHBOARD_ID = 'c3d4e5f6-7a8b-4c9d-8e0f-1a2b3c4d5e6f';
const DASHBOARD_ARN = `arn:aws:cloudwatch:us-east-1:123456789012:omni-dashboard/${DASHBOARD_ID}`;

describe('OmniDashboard', () => {
  let stack: cdk.Stack;
  let space: cloudwatch.Space;

  beforeEach(() => {
    stack = new cdk.Stack(undefined, 'Stack', { env: { account: '123456789012', region: 'us-east-1' } });
    const domain = new cloudwatch.Domain(stack, 'Domain', {
      domainName: 'observability',
      identityProviders: [cloudwatch.IdentityProvider.IAM],
    });
    space = new cloudwatch.Space(stack, 'Space', {
      domain: cloudwatch.DomainIdentifier.fromDomain(domain),
      spaceName: 'observability',
    });
  });

  function newDashboard(props: Partial<cloudwatch.OmniDashboardProps> = {}): cloudwatch.OmniDashboard {
    return new cloudwatch.OmniDashboard(stack, 'Dashboard', {
      space,
      omniDashboardName: 'service-health',
      body: cloudwatch.OmniDashboardBody.fromString('{"panels":[]}'),
      ...props,
    });
  }

  test('minimal configuration', () => {
    newDashboard();

    Template.fromStack(stack).hasResource('AWS::CloudWatch::OmniDashboard', {
      Properties: Match.objectEquals({
        SpaceId: { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] },
        Name: 'service-health',
        Body: '{"panels":[]}',
      }),
      DeletionPolicy: Match.absent(),
      UpdateReplacePolicy: Match.absent(),
    });
  });

  test('description and tags', () => {
    newDashboard({ description: 'Service health', tags: { Team: 'observability' } });

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::OmniDashboard', {
      Description: 'Service health',
      Tags: [{ Key: 'Team', Value: 'observability' }],
    });
  });

  test('Tags.of reaches the dashboard', () => {
    const dashboard = newDashboard();
    cdk.Tags.of(dashboard).add('Purpose', 'test');

    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::OmniDashboard', {
      Tags: [{ Key: 'Purpose', Value: 'test' }],
    });
  });

  test('attributes', () => {
    const dashboard = newDashboard();

    expect(stack.resolve(dashboard.omniDashboardArn)).toEqual({ 'Fn::GetAtt': ['Dashboard9E4231ED', 'Arn'] });
    expect(stack.resolve(dashboard.omniDashboardId)).toEqual({ 'Fn::GetAtt': ['Dashboard9E4231ED', 'DashboardId'] });
    expect(stack.resolve(dashboard.omniDashboardCreatedAt)).toEqual({ 'Fn::GetAtt': ['Dashboard9E4231ED', 'CreatedAt'] });
    expect(stack.resolve(dashboard.omniDashboardCreatedBy)).toEqual({ 'Fn::GetAtt': ['Dashboard9E4231ED', 'CreatedBy'] });
    expect(stack.resolve(dashboard.omniDashboardUpdatedAt)).toEqual({ 'Fn::GetAtt': ['Dashboard9E4231ED', 'UpdatedAt'] });
    expect(dashboard.space).toBe(space);
    expect(stack.resolve(dashboard.omniDashboardRef)).toEqual({
      spaceId: { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] },
      dashboardId: { 'Fn::GetAtt': ['Dashboard9E4231ED', 'DashboardId'] },
      omniDashboardArn: { 'Fn::GetAtt': ['Dashboard9E4231ED', 'Arn'] },
    });
  });

  describe('space', () => {
    test('referenced space by ARN', () => {
      newDashboard({ space: cloudwatch.Space.fromSpaceArn(stack, 'Imported', SPACE_ARN) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::OmniDashboard', { SpaceId: SPACE_ID });
    });

    test('CfnSpace', () => {
      const cfnSpace = new cloudwatch.CfnSpace(stack, 'CfnSpace', {
        domainId: 'd-abc456',
        name: 'l1-space',
        dataAccessRoleArn: 'arn:aws:iam::123456789012:role/DataAccess',
      });
      newDashboard({ space: cfnSpace });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::OmniDashboard', {
        SpaceId: { 'Fn::GetAtt': ['CfnSpace', 'SpaceId'] },
      });
    });

    test('tokenized space ARN', () => {
      const arn = new cdk.CfnParameter(stack, 'SpaceArn').valueAsString;
      newDashboard({ space: cloudwatch.Space.fromSpaceArn(stack, 'Imported', arn) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::OmniDashboard', {
        SpaceId: { 'Fn::Select': [1, { 'Fn::Split': ['/', { 'Fn::Select': [5, { 'Fn::Split': [':', { Ref: 'SpaceArn' }] }] }] }] },
      });
    });
  });

  describe('body', () => {
    test('fromString passes the string through unchanged', () => {
      const json = '{ "panels": [ { "type": "markdown" } ] }';
      newDashboard({ body: cloudwatch.OmniDashboardBody.fromString(json) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::OmniDashboard', { Body: json });
    });

    test('fails when the fromString body is not valid JSON', () => {
      newDashboard({ body: cloudwatch.OmniDashboardBody.fromString('not json') });

      expect(() => Template.fromStack(stack)).toThrow(/CloudFormation-Validate::E9024/);
    });

    test('fails when the fromString body has extra top-level keys', () => {
      newDashboard({
        body: cloudwatch.OmniDashboardBody.fromString('{ "panels": [ { "type": "markdown" } ], "other": 1 }'),
      });

      expect(() => Template.fromStack(stack)).toThrow(/CloudFormation-Validate::E9024/);
    });

    test('fromObject serializes the object', () => {
      newDashboard({
        body: cloudwatch.OmniDashboardBody.fromObject({
          panels: [{ type: 'markdown', title: 'Overview', config: { content: 'Hello' } }],
        }),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::OmniDashboard', {
        Body: '{"panels":[{"type":"markdown","title":"Overview","config":{"content":"Hello"}}]}',
      });
    });

    test('fromObject resolves tokens', () => {
      newDashboard({
        body: cloudwatch.OmniDashboardBody.fromObject({
          panels: [{ type: 'markdown', config: { content: `Space ${space.spaceId}` } }],
        }),
      });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::OmniDashboard', {
        Body: {
          'Fn::Join': ['', [
            '{"panels":[{"type":"markdown","config":{"content":"Space ',
            { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] },
            '"}}]}',
          ]],
        },
      });
    });

    test('fromString keeps tokens', () => {
      newDashboard({ body: cloudwatch.OmniDashboardBody.fromString(`{"panels":[],"space":"${space.spaceId}"}`) });

      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::OmniDashboard', {
        Body: {
          'Fn::Join': ['', ['{"panels":[],"space":"', { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] }, '"}']],
        },
      });
    });

    test('fromFile reads the file', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-dashboard-'));
      try {
        const file = path.join(dir, 'body.json');
        fs.writeFileSync(file, '{"panels":[{"type":"divider"}]}');

        newDashboard({ body: cloudwatch.OmniDashboardBody.fromFile(file) });

        Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::OmniDashboard', {
          Body: '{"panels":[{"type":"divider"}]}',
        });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    test('fails for a missing file', () => {
      expect(() => newDashboard({ body: cloudwatch.OmniDashboardBody.fromFile('/does/not/exist.json') }))
        .toThrow('dashboard body file "/does/not/exist.json" does not exist or is not a file; pass the path of a JSON file');
    });

    test('fails for a directory', () => {
      const dir = os.tmpdir();
      expect(() => newDashboard({ body: cloudwatch.OmniDashboardBody.fromFile(dir) }))
        .toThrow(`dashboard body file ${JSON.stringify(dir)} does not exist or is not a file`);
    });

    test('a custom body is bound to the dashboard', () => {
      class CustomBody extends cloudwatch.OmniDashboardBody {
        public scopePath?: string;
        public bind(scope: Construct): cloudwatch.OmniDashboardBodyConfig {
          this.scopePath = scope.node.path;
          return { json: '{"panels":[]}' };
        }
      }
      const body = new CustomBody();
      newDashboard({ body });

      expect(body.scopePath).toEqual('Stack/Dashboard');
    });
  });

  describe('Space.addOmniDashboard', () => {
    test('creates a dashboard in the space', () => {
      const dashboard = space.addOmniDashboard('Health', {
        omniDashboardName: 'health',
        body: cloudwatch.OmniDashboardBody.fromString('{"panels":[]}'),
        description: 'Health',
        tags: { Team: 'observability' },
      });

      expect(dashboard.space).toBe(space);
      expect(dashboard.node.scope).toBe(space);
      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::OmniDashboard', Match.objectEquals({
        SpaceId: { 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] },
        Name: 'health',
        Body: '{"panels":[]}',
        Description: 'Health',
        Tags: [{ Key: 'Team', Value: 'observability' }],
      }));
    });

    test('creates a dashboard in a referenced space', () => {
      const imported = cloudwatch.Space.fromSpaceArn(stack, 'Imported', SPACE_ARN);
      const dashboard = imported.addOmniDashboard('Health', {
        omniDashboardName: 'health',
        body: cloudwatch.OmniDashboardBody.fromString('{"panels":[]}'),
      });

      expect(dashboard.space).toBe(imported);
      expect(dashboard.node.scope).toBe(imported);
      Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::OmniDashboard', {
        SpaceId: SPACE_ID,
        Name: 'health',
      });
    });
  });

  describe('fromOmniDashboardArn', () => {
    test('parses the ID and environment', () => {
      const dashboard = cloudwatch.OmniDashboard.fromOmniDashboardArn(stack, 'Imported', DASHBOARD_ARN);

      expect(dashboard.omniDashboardArn).toEqual(DASHBOARD_ARN);
      expect(dashboard.omniDashboardId).toEqual(DASHBOARD_ID);
      expect(dashboard.space).toBeUndefined();
      expect(dashboard.env).toEqual({ account: '123456789012', region: 'us-east-1' });
    });

    test('tokenized ARN', () => {
      const arn = new cdk.CfnParameter(stack, 'DashboardArn').valueAsString;
      const dashboard = cloudwatch.OmniDashboard.fromOmniDashboardArn(stack, 'Imported', arn);

      expect(stack.resolve(dashboard.omniDashboardId)).toEqual({
        'Fn::Select': [1, { 'Fn::Split': ['/', { 'Fn::Select': [5, { 'Fn::Split': [':', { Ref: 'DashboardArn' }] }] }] }],
      });
    });

    test('fails to read the reference, whose space is not known', () => {
      const dashboard = cloudwatch.OmniDashboard.fromOmniDashboardArn(stack, 'Imported', DASHBOARD_ARN);

      expect(() => dashboard.omniDashboardRef).toThrow(
        `the space of dashboard ${JSON.stringify(DASHBOARD_ARN)} is not known; reference it with OmniDashboard.fromOmniDashboardAttributes() instead`);
    });

    test.each([
      'arn:aws:cloudwatch:us-east-1:123456789012:dashboard/MyDashboard',
      'arn:aws:logs:us-east-1:123456789012:omni-dashboard/abc',
      'arn:aws:cloudwatch:us-east-1:123456789012:omni-dashboard',
    ])('fails for an ARN that is not a dashboard ARN: %s', (arn) => {
      expect(() => cloudwatch.OmniDashboard.fromOmniDashboardArn(stack, 'Imported', arn)).toThrow(/expected a dashboard ARN/);
    });
  });

  describe('fromOmniDashboardAttributes', () => {
    test('builds the ARN and reference from the space', () => {
      const importedSpace = cloudwatch.Space.fromSpaceArn(stack, 'ImportedSpace',
        'arn:aws:cloudwatch:eu-west-1:234567890123:space/abcd1234-5678-90ab-cdef-1234567890ab');
      const dashboard = cloudwatch.OmniDashboard.fromOmniDashboardAttributes(stack, 'Imported', {
        space: importedSpace,
        omniDashboardId: DASHBOARD_ID,
      });

      expect(stack.resolve(dashboard.omniDashboardArn)).toEqual({
        'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, `:cloudwatch:eu-west-1:234567890123:omni-dashboard/${DASHBOARD_ID}`]],
      });
      expect(dashboard.omniDashboardId).toEqual(DASHBOARD_ID);
      expect(dashboard.space).toBe(importedSpace);
      expect(dashboard.env).toEqual({ account: '234567890123', region: 'eu-west-1' });
      expect(stack.resolve(dashboard.omniDashboardRef)).toEqual({
        spaceId: SPACE_ID,
        dashboardId: DASHBOARD_ID,
        omniDashboardArn: stack.resolve(dashboard.omniDashboardArn),
      });
    });

    test('space defined in the app', () => {
      const dashboard = cloudwatch.OmniDashboard.fromOmniDashboardAttributes(stack, 'Imported', {
        space,
        omniDashboardId: DASHBOARD_ID,
      });

      expect(stack.resolve(dashboard.omniDashboardRef.spaceId)).toEqual({ 'Fn::GetAtt': ['SpaceA1081218', 'SpaceId'] });
    });
  });

  test.each(['omniDashboardCreatedAt', 'omniDashboardCreatedBy', 'omniDashboardUpdatedAt'] as const)(
    'fails to read %s of a referenced dashboard', (attribute) => {
      const dashboard = cloudwatch.OmniDashboard.fromOmniDashboardArn(stack, 'Imported', DASHBOARD_ARN);

      expect(() => dashboard[attribute]).toThrow(`${attribute} is not known for a referenced dashboard`);
    });
});
