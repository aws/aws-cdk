import { Annotations, Template } from '../../assertions';
import { App, CfnResource, Stack, Token } from '../../core';
import { IAM_IMPORTED_GROUP_NAME_WITHOUT_PATH, IAM_IMPORTED_USER_AND_GROUP_STACK_SAFE_DEFAULT_POLICY_NAME } from '../../cx-api';
import type { IGroup } from '../lib';
import { Group, ManagedPolicy, PolicyStatement, User } from '../lib';

describe('IAM groups', () => {
  test('default group', () => {
    const app = new App();
    const stack = new Stack(app, 'MyStack');
    new Group(stack, 'MyGroup');

    Template.fromStack(stack).templateMatches({
      Resources: { MyGroupCBA54B1B: { Type: 'AWS::IAM::Group' } },
    });
  });

  test('users can be added to the group either via `user.addToGroup` or `group.addUser`', () => {
    const app = new App();
    const stack = new Stack(app, 'MyStack');
    const group = new Group(stack, 'MyGroup');
    const user1 = new User(stack, 'User1');
    const user2 = new User(stack, 'User2');
    user1.addToGroup(group);
    group.addUser(user2);

    Template.fromStack(stack).templateMatches({
      Resources:
      {
        MyGroupCBA54B1B: { Type: 'AWS::IAM::Group' },
        User1E278A736:
        {
          Type: 'AWS::IAM::User',
          Properties: { Groups: [{ Ref: 'MyGroupCBA54B1B' }] },
        },
        User21F1486D1:
        {
          Type: 'AWS::IAM::User',
          Properties: { Groups: [{ Ref: 'MyGroupCBA54B1B' }] },
        },
      },
    });
  });

  test('create with managed policy', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    new Group(stack, 'MyGroup', {
      managedPolicies: [ManagedPolicy.fromAwsManagedPolicyName('asdf')],
    });

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Group', {
      ManagedPolicyArns: [
        { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::aws:policy/asdf']] },
      ],
    });
  });

  test('groups imported by group name have valid arn', () => {
    // GIVEN
    const stack = new Stack();

    // WHEN
    const group1 = Group.fromGroupName(stack, 'imported-group1', 'MyGroupName1');
    const group2 = Group.fromGroupName(stack, 'imported-group2', 'division/MyGroupName2');

    // THEN
    expect(stack.resolve(group1.groupArn)).toStrictEqual({
      'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::', { Ref: 'AWS::AccountId' }, ':group/MyGroupName1']],
    });
    expect(stack.resolve(group2.groupArn)).toStrictEqual({
      'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':iam::', { Ref: 'AWS::AccountId' }, ':group/division/MyGroupName2']],
    });
  });
});

test('cross-env group ARNs include path', () => {
  const app = new App();
  const groupStack = new Stack(app, 'group-stack', { env: { account: '123456789012', region: 'us-east-1' } });
  const referencerStack = new Stack(app, 'referencer-stack', { env: { region: 'us-east-2' } });
  const group = new Group(groupStack, 'Group', {
    path: '/sample/path/',
    groupName: 'sample-name',
  });
  new CfnResource(referencerStack, 'Referencer', {
    type: 'Custom::GroupReferencer',
    properties: { GroupArn: group.groupArn },
  });

  Template.fromStack(referencerStack).hasResourceProperties('Custom::GroupReferencer', {
    GroupArn: {
      'Fn::Join': [
        '',
        [
          'arn:',
          {
            Ref: 'AWS::Partition',
          },
          ':iam::123456789012:group/sample/path/sample-name',
        ],
      ],
    },
  });
});

test('throw warning if attached managed policies exceed 10 in constructor', () => {
  // GIVEN
  const stack = new Stack();

  // WHEN
  new Group(stack, 'MyGroup', {
    groupName: 'MyGroup',
    managedPolicies: [
      ManagedPolicy.fromAwsManagedPolicyName('0'),
      ManagedPolicy.fromAwsManagedPolicyName('1'),
      ManagedPolicy.fromAwsManagedPolicyName('2'),
      ManagedPolicy.fromAwsManagedPolicyName('3'),
      ManagedPolicy.fromAwsManagedPolicyName('4'),
      ManagedPolicy.fromAwsManagedPolicyName('5'),
      ManagedPolicy.fromAwsManagedPolicyName('6'),
      ManagedPolicy.fromAwsManagedPolicyName('7'),
      ManagedPolicy.fromAwsManagedPolicyName('8'),
      ManagedPolicy.fromAwsManagedPolicyName('9'),
      ManagedPolicy.fromAwsManagedPolicyName('10'),
    ],
  });

  Annotations.fromStack(stack).hasWarning('*', 'You added 11 to IAM Group MyGroup. The maximum number of managed policies attached to an IAM group is 10. [ack: @aws-cdk/aws-iam:groupMaxPoliciesExceeded]');
});

test('throw warning if attached managed policies exceed 10 when calling `addManagedPolicy`', () => {
  // GIVEN
  const stack = new Stack();

  // WHEN
  const group = new Group(stack, 'MyGroup', {
    groupName: 'MyGroup',
  });

  for (let i = 0; i <= 11; i++) {
    group.addManagedPolicy(ManagedPolicy.fromAwsManagedPolicyName(i.toString()));
  }

  Annotations.fromStack(stack).hasWarning('/Default/MyGroup', 'You added 12 to IAM Group MyGroup. The maximum number of managed policies attached to an IAM group is 10. [ack: @aws-cdk/aws-iam:groupMaxPoliciesExceeded]');
});

describe('default policy of a group with @aws-cdk/aws-iam:importedUserAndGroupStackSafeDefaultPolicyName', () => {
  function stackSafeApp(): App {
    return new App({ context: { [IAM_IMPORTED_USER_AND_GROUP_STACK_SAFE_DEFAULT_POLICY_NAME]: true } });
  }

  function grant(group: IGroup): void {
    group.addToPrincipalPolicy(new PolicyStatement({ actions: ['s3:GetObject'], resources: ['*'] }));
  }

  test('of a group imported by ARN is named after the stack and keeps its logical ID', () => {
    // GIVEN
    const stack = new Stack(stackSafeApp(), 'GroupStack1');

    // WHEN
    grant(Group.fromGroupArn(stack, 'ImportedGroup', 'arn:aws:iam::123456789012:group/MyGroup'));

    // THEN
    const policies = Template.fromStack(stack).findResources('AWS::IAM::Policy', {
      Properties: {
        PolicyName: 'DefaultPolicyGroupStack1ImportedGroupF1A8C3E2',
        PolicyDocument: {
          Statement: [{ Action: 's3:GetObject', Effect: 'Allow', Resource: '*' }],
          Version: '2012-10-17',
        },
        Groups: ['MyGroup'],
      },
    });
    // The logical ID is the same as before the policy got a stack-specific name, so the policy is renamed in place
    expect(Object.keys(policies)).toEqual(['ImportedGroupDefaultPolicy5FF6A7A2']);
  });

  test('of a group imported by name is named after the stack', () => {
    // GIVEN
    const stack = new Stack(stackSafeApp(), 'GroupStack1');

    // WHEN
    grant(Group.fromGroupName(stack, 'ImportedGroup', 'MyGroup'));

    // THEN
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyName: 'DefaultPolicyGroupStack1ImportedGroupF1A8C3E2',
      Groups: ['MyGroup'],
    });
  });

  test('of an imported group has a different name in each stack that imports it', () => {
    // GIVEN
    const stack1 = new Stack(stackSafeApp(), 'GroupStack1');
    const stack2 = new Stack(stackSafeApp(), 'GroupStack2');

    // WHEN
    grant(Group.fromGroupArn(stack1, 'ImportedGroup', 'arn:aws:iam::123456789012:group/MyGroup'));
    grant(Group.fromGroupArn(stack2, 'ImportedGroup', 'arn:aws:iam::123456789012:group/MyGroup'));

    // THEN
    Template.fromStack(stack1).hasResourceProperties('AWS::IAM::Policy', { PolicyName: 'DefaultPolicyGroupStack1ImportedGroupF1A8C3E2' });
    Template.fromStack(stack2).hasResourceProperties('AWS::IAM::Policy', { PolicyName: 'DefaultPolicyGroupStack2ImportedGroup014A12EB' });
  });

  test('of an owned group is unchanged', () => {
    // GIVEN
    const stack = new Stack(stackSafeApp(), 'GroupStack1');

    // WHEN
    grant(new Group(stack, 'MyGroup'));

    // THEN
    const policies = Template.fromStack(stack).findResources('AWS::IAM::Policy', {
      Properties: { PolicyName: 'MyGroupDefaultPolicy72C41231' },
    });
    expect(Object.keys(policies)).toEqual(['MyGroupDefaultPolicy72C41231']);
  });

  test('of an imported group keeps the same name in every stack without the feature flag', () => {
    // GIVEN
    const stack1 = new Stack(new App(), 'GroupStack1');
    const stack2 = new Stack(new App(), 'GroupStack2');

    // WHEN
    grant(Group.fromGroupArn(stack1, 'ImportedGroup', 'arn:aws:iam::123456789012:group/MyGroup'));
    grant(Group.fromGroupArn(stack2, 'ImportedGroup', 'arn:aws:iam::123456789012:group/MyGroup'));

    // THEN
    for (const stack of [stack1, stack2]) {
      const policies = Template.fromStack(stack).findResources('AWS::IAM::Policy', {
        Properties: { PolicyName: 'ImportedGroupDefaultPolicy5FF6A7A2', Groups: ['MyGroup'] },
      });
      expect(Object.keys(policies)).toEqual(['ImportedGroupDefaultPolicy5FF6A7A2']);
    }
  });
});

describe('name of an imported group with @aws-cdk/aws-iam:importedGroupNameWithoutPath', () => {
  const FLAG_ON = { [IAM_IMPORTED_GROUP_NAME_WITHOUT_PATH]: true };
  const FLAG_UNSET = {};

  test.each([
    ['path/MyGroup', 'MyGroup', FLAG_ON],
    ['p/a/t/h/MyGroup', 'MyGroup', FLAG_ON],
    ['path/MyGroup', 'path/MyGroup', FLAG_UNSET],
    ['p/a/t/h/MyGroup', 'p/a/t/h/MyGroup', FLAG_UNSET],
  ])('imported by group ARN with path (%s) is %s with context %j', (resourceName, groupName, context) => {
    // GIVEN
    const stack = new Stack(new App({ context }));
    const groupArn = `arn:aws:iam::123456789012:group/${resourceName}`;

    // WHEN
    const group = Group.fromGroupArn(stack, 'import', groupArn);

    // THEN
    expect(stack.resolve(group.groupName)).toStrictEqual(groupName);
    expect(stack.resolve(group.groupArn)).toStrictEqual(groupArn);
  });

  test.each([
    ['MyGroup', FLAG_ON],
    ['path/MyGroup', FLAG_UNSET],
  ])('imported by group name with path is %s with context %j', (groupName, context) => {
    // GIVEN
    const stack = new Stack(new App({ context }));

    // WHEN
    const group = Group.fromGroupName(stack, 'import', 'path/MyGroup');

    // THEN
    expect(stack.resolve(group.groupName)).toStrictEqual(groupName);
  });

  test.each(['group', 'group/', 'group/path/'])('imported by group ARN without a name (%s) throws only with the feature flag', (resource) => {
    // GIVEN
    const groupArn = `arn:aws:iam::123456789012:${resource}`;
    const stackWithFlag = new Stack(new App({ context: FLAG_ON }));
    const stackWithoutFlag = new Stack(new App({ context: FLAG_UNSET }));

    // THEN
    expect(() => Group.fromGroupArn(stackWithFlag, 'import', groupArn)).toThrow(
      `group ARN must end with group/<name> or group/<path>/<name>, got "${groupArn}"`,
    );
    expect(() => Group.fromGroupArn(stackWithoutFlag, 'import', groupArn)).not.toThrow();
  });

  test.each([
    [FLAG_ON],
    [FLAG_UNSET],
  ])('imported by tokenized group ARN is the first path component with context %j', (context) => {
    // GIVEN
    const stack = new Stack(new App({ context }));

    // WHEN
    const group = Group.fromGroupArn(stack, 'import', Token.asString({ Ref: 'ARN' }));

    // THEN
    expect(stack.resolve(group.groupName)).toStrictEqual({
      'Fn::Select': [1, { 'Fn::Split': ['/', { 'Fn::Select': [5, { 'Fn::Split': [':', { Ref: 'ARN' }] }] }] }],
    });
  });

  test.each([
    ['MyGroup', FLAG_ON],
    ['path/MyGroup', FLAG_UNSET],
  ])('is %s in policies and users that refer to the group with context %j', (groupName, context) => {
    // GIVEN
    const stack = new Stack(new App({ context }));
    const group = Group.fromGroupArn(stack, 'ImportedGroup', 'arn:aws:iam::123456789012:group/path/MyGroup');

    // WHEN
    group.addToPrincipalPolicy(new PolicyStatement({ actions: ['s3:GetObject'], resources: ['*'] }));
    new ManagedPolicy(stack, 'ManagedPolicy', {
      groups: [group],
      statements: [new PolicyStatement({ actions: ['s3:GetObject'], resources: ['*'] })],
    });
    new User(stack, 'NewUser', { groups: [group] });
    User.fromUserName(stack, 'ImportedUser', 'john').addToGroup(group);

    // THEN
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::IAM::Policy', { Groups: [groupName] });
    template.hasResourceProperties('AWS::IAM::ManagedPolicy', { Groups: [groupName] });
    template.hasResourceProperties('AWS::IAM::User', { Groups: [groupName] });
    template.hasResourceProperties('AWS::IAM::UserToGroupAddition', { GroupName: groupName });
  });
});
