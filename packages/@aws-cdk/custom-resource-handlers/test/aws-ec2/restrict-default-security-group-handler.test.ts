import 'aws-sdk-client-mock-jest';
import { AuthorizeSecurityGroupEgressCommand, AuthorizeSecurityGroupIngressCommand, EC2, RevokeSecurityGroupEgressCommand, RevokeSecurityGroupIngressCommand } from '@aws-sdk/client-ec2';
import { mockClient } from 'aws-sdk-client-mock';
import { handler } from '../../lib/aws-ec2/restrict-default-security-group-handler';

const mockEc2Client = mockClient(EC2);

beforeEach(() => {
  mockEc2Client.reset();
});

test('revokes rules on create event', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceCreateEvent> = {
    RequestType: 'Create',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
    },
  };

  // WHEN
  await invokeHandler(event);

  // THEN
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupEgressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupIngressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandWith(RevokeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [{
      IpRanges: [{
        CidrIp: '0.0.0.0/0',
      }],
      IpProtocol: '-1',
    }],
  });
  expect(mockEc2Client).toHaveReceivedCommandWith(RevokeSecurityGroupIngressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [{
      UserIdGroupPairs: [{
        UserId: '12345678912',
        GroupId: 'sg-abc123',
      }],
      IpProtocol: '-1',
    }],
  });
});

test('authorizes rules on delete event', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceDeleteEvent> = {
    RequestType: 'Delete',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
    },
  };

  // WHEN
  await invokeHandler(event);

  // THEN
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupEgressCommand, 0);
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupIngressCommand, 0);
  expect(mockEc2Client).toHaveReceivedCommandTimes(AuthorizeSecurityGroupEgressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandTimes(AuthorizeSecurityGroupIngressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandWith(AuthorizeSecurityGroupIngressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [{
      UserIdGroupPairs: [{
        UserId: '12345678912',
        GroupId: 'sg-abc123',
      }],
      IpProtocol: '-1',
    }],
  });
  expect(mockEc2Client).toHaveReceivedCommandWith(AuthorizeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [{
      IpRanges: [{
        CidrIp: '0.0.0.0/0',
      }],
      IpProtocol: '-1',
    }],
  });
});

test('update event with no change', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceUpdateEvent> = {
    RequestType: 'Update',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
    },
    OldResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
    },
  };

  // WHEN
  await invokeHandler(event);

  // THEN
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupEgressCommand, 0);
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupIngressCommand, 0);
  expect(mockEc2Client).toHaveReceivedCommandTimes(AuthorizeSecurityGroupEgressCommand, 0);
  expect(mockEc2Client).toHaveReceivedCommandTimes(AuthorizeSecurityGroupIngressCommand, 0);
});

test('update event with security group change', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceUpdateEvent> = {
    RequestType: 'Update',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
    },
    OldResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-xyz123',
      Account: '12345678912',
    },
  };

  // WHEN
  await invokeHandler(event);

  // THEN
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupEgressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupIngressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandTimes(AuthorizeSecurityGroupEgressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandTimes(AuthorizeSecurityGroupIngressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandWith(RevokeSecurityGroupIngressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [{
      UserIdGroupPairs: [{
        UserId: '12345678912',
        GroupId: 'sg-abc123',
      }],
      IpProtocol: '-1',
    }],
  });
  expect(mockEc2Client).toHaveReceivedCommandWith(RevokeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [{
      IpRanges: [{
        CidrIp: '0.0.0.0/0',
      }],
      IpProtocol: '-1',
    }],
  });
  expect(mockEc2Client).toHaveReceivedCommandWith(AuthorizeSecurityGroupEgressCommand, {
    GroupId: 'sg-xyz123',
    IpPermissions: [{
      IpRanges: [{
        CidrIp: '0.0.0.0/0',
      }],
      IpProtocol: '-1',
    }],
  });
  expect(mockEc2Client).toHaveReceivedCommandWith(AuthorizeSecurityGroupIngressCommand, {
    GroupId: 'sg-xyz123',
    IpPermissions: [{
      UserIdGroupPairs: [{
        UserId: '12345678912',
        GroupId: 'sg-xyz123',
      }],
      IpProtocol: '-1',
    }],
  });
});

test('invoking when rules are not found should not throw error', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceCreateEvent> = {
    RequestType: 'Create',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
    },
  };
  mockEc2Client.on(RevokeSecurityGroupEgressCommand).rejects({ name: 'InvalidPermission.NotFound' });
  mockEc2Client.on(RevokeSecurityGroupIngressCommand).rejects({ name: 'InvalidPermission.NotFound' });

  // THEN
  await expect(invokeHandler(event)).resolves.not.toThrow();
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupEgressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupIngressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandWith(RevokeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [{
      IpRanges: [{
        CidrIp: '0.0.0.0/0',
      }],
      IpProtocol: '-1',
    }],
  });
  expect(mockEc2Client).toHaveReceivedCommandWith(RevokeSecurityGroupIngressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [{
      UserIdGroupPairs: [{
        UserId: '12345678912',
        GroupId: 'sg-abc123',
      }],
      IpProtocol: '-1',
    }],
  });
});

test('other errors in RevokeSecurityGroupEgressCommand should be thrown', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceCreateEvent> = {
    RequestType: 'Create',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
    },
  };
  mockEc2Client.on(RevokeSecurityGroupEgressCommand).rejects({ name: 'Some.Other.Errors' });

  // THEN
  await expect(invokeHandler(event)).rejects.toThrow();
});

test('other errors in RevokeSecurityGroupIngressCommand should be thrown', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceCreateEvent> = {
    RequestType: 'Create',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
    },
  };
  mockEc2Client.on(RevokeSecurityGroupIngressCommand).rejects({ name: 'Some.Other.Errors' });

  // THEN
  await expect(invokeHandler(event)).rejects.toThrow();
});

const IPV4_EGRESS = {
  IpRanges: [{
    CidrIp: '0.0.0.0/0',
  }],
  IpProtocol: '-1',
};

const IPV6_EGRESS = {
  Ipv6Ranges: [{
    CidrIpv6: '::/0',
  }],
  IpProtocol: '-1',
};

test('revokes IPv6 egress rule on create event when Ipv6 is enabled', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceCreateEvent> = {
    RequestType: 'Create',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
      Ipv6: 'true',
    },
  };

  // WHEN
  await invokeHandler(event);

  // THEN
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupEgressCommand, 2);
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupIngressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandWith(RevokeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [IPV4_EGRESS],
  });
  expect(mockEc2Client).toHaveReceivedCommandWith(RevokeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [IPV6_EGRESS],
  });
});

test('does not revoke IPv6 egress rule on create event when Ipv6 is not enabled', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceCreateEvent> = {
    RequestType: 'Create',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
    },
  };

  // WHEN
  await invokeHandler(event);

  // THEN
  expect(mockEc2Client).not.toHaveReceivedCommandWith(RevokeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [IPV6_EGRESS],
  });
});

test('revokes IPv6 egress rule even if the IPv4 egress rule is not found', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceCreateEvent> = {
    RequestType: 'Create',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
      Ipv6: 'true',
    },
  };
  mockEc2Client.on(RevokeSecurityGroupEgressCommand).rejects({ name: 'InvalidPermission.NotFound' });

  // THEN
  await expect(invokeHandler(event)).resolves.not.toThrow();
  expect(mockEc2Client).toHaveReceivedCommandWith(RevokeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [IPV6_EGRESS],
  });
});

test('fails when revoking the IPv6 egress rule throws an unexpected error', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceCreateEvent> = {
    RequestType: 'Create',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
      Ipv6: 'true',
    },
  };
  mockEc2Client.on(RevokeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [IPV6_EGRESS],
  }).rejects({ name: 'Some.Other.Errors' });

  // THEN
  await expect(invokeHandler(event)).rejects.toThrow();
});

test('authorizes IPv6 egress rule on delete event when Ipv6 is enabled', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceDeleteEvent> = {
    RequestType: 'Delete',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
      Ipv6: 'true',
    },
  };

  // WHEN
  await invokeHandler(event);

  // THEN
  expect(mockEc2Client).toHaveReceivedCommandTimes(AuthorizeSecurityGroupEgressCommand, 2);
  expect(mockEc2Client).toHaveReceivedCommandTimes(AuthorizeSecurityGroupIngressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandWith(AuthorizeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [IPV4_EGRESS],
  });
  expect(mockEc2Client).toHaveReceivedCommandWith(AuthorizeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [IPV6_EGRESS],
  });
});

test('update event enabling Ipv6 revokes only the IPv6 egress rule', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceUpdateEvent> = {
    RequestType: 'Update',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
      Ipv6: 'true',
    },
    OldResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
    },
  };

  // WHEN
  await invokeHandler(event);

  // THEN
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupEgressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandWith(RevokeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [IPV6_EGRESS],
  });
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupIngressCommand, 0);
  expect(mockEc2Client).toHaveReceivedCommandTimes(AuthorizeSecurityGroupEgressCommand, 0);
  expect(mockEc2Client).toHaveReceivedCommandTimes(AuthorizeSecurityGroupIngressCommand, 0);
});

test('update event disabling Ipv6 restores only the IPv6 egress rule', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceUpdateEvent> = {
    RequestType: 'Update',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
    },
    OldResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
      Ipv6: 'true',
    },
  };

  // WHEN
  await invokeHandler(event);

  // THEN
  expect(mockEc2Client).toHaveReceivedCommandTimes(AuthorizeSecurityGroupEgressCommand, 1);
  expect(mockEc2Client).toHaveReceivedCommandWith(AuthorizeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [IPV6_EGRESS],
  });
  expect(mockEc2Client).toHaveReceivedCommandTimes(AuthorizeSecurityGroupIngressCommand, 0);
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupEgressCommand, 0);
  expect(mockEc2Client).toHaveReceivedCommandTimes(RevokeSecurityGroupIngressCommand, 0);
});

test('update event with security group change and Ipv6 restores and revokes the IPv6 egress rule', async () => {
  // GIVEN
  const event: Partial<AWSLambda.CloudFormationCustomResourceUpdateEvent> = {
    RequestType: 'Update',
    ResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-abc123',
      Account: '12345678912',
      Ipv6: 'true',
    },
    OldResourceProperties: {
      ServiceToken: 'Foo',
      DefaultSecurityGroupId: 'sg-xyz123',
      Account: '12345678912',
      Ipv6: 'true',
    },
  };

  // WHEN
  await invokeHandler(event);

  // THEN
  expect(mockEc2Client).toHaveReceivedCommandWith(AuthorizeSecurityGroupEgressCommand, {
    GroupId: 'sg-xyz123',
    IpPermissions: [IPV6_EGRESS],
  });
  expect(mockEc2Client).toHaveReceivedCommandWith(RevokeSecurityGroupEgressCommand, {
    GroupId: 'sg-abc123',
    IpPermissions: [IPV6_EGRESS],
  });
});

// helper function to get around TypeScript expecting a complete event object,
// even though our tests only need some of the fields
async function invokeHandler(event: Partial<AWSLambda.CloudFormationCustomResourceEvent>) {
  return handler(event as AWSLambda.CloudFormationCustomResourceEvent);
}
