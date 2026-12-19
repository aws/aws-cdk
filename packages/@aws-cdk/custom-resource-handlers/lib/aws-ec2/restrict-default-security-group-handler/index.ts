/* eslint-disable-next-line import/no-extraneous-dependencies */
import * as sdk from '@aws-sdk/client-ec2';

const ec2 = new sdk.EC2({});

/**
 * The default security group ingress rule. This can be used to both revoke and authorize the rules
 */
function ingressRuleParams(groupId: string, account: string):
sdk.RevokeSecurityGroupIngressCommandInput
| sdk.AuthorizeSecurityGroupIngressCommandInput {
  return {
    GroupId: groupId,
    IpPermissions: [{
      UserIdGroupPairs: [{
        GroupId: groupId,
        UserId: account,
      }],
      IpProtocol: '-1',
    }],
  };
}

/**
 * The default security group egress rule. This can be used to both revoke and authorize the rules
 */
function egressRuleParams(groupId: string): sdk.RevokeSecurityGroupEgressCommandInput | sdk.AuthorizeSecurityGroupEgressCommandInput {
  return {
    GroupId: groupId,
    IpPermissions: [{
      IpRanges: [{
        CidrIp: '0.0.0.0/0',
      }],
      IpProtocol: '-1',
    }],
  };
}

/**
 * The default security group IPv6 egress rule. AWS adds this rule to the default security group
 * when an IPv6 CIDR block is associated with the VPC. This can be used to both revoke and authorize the rule
 */
function ipv6EgressRuleParams(groupId: string): sdk.RevokeSecurityGroupEgressCommandInput | sdk.AuthorizeSecurityGroupEgressCommandInput {
  return {
    GroupId: groupId,
    IpPermissions: [{
      Ipv6Ranges: [{
        CidrIpv6: '::/0',
      }],
      IpProtocol: '-1',
    }],
  };
}

/**
 * Whether the VPC of the default security group has IPv6 enabled.
 *
 * CloudFormation passes all custom resource properties as strings.
 */
function isIpv6(properties: { [key: string]: any } | undefined): boolean {
  return String(properties?.Ipv6) === 'true';
}

/**
 * Process a custom resource request to restrict the default security group
 * ingress & egress rules.
 *
 * When someone turns off the property then this custom resource will be deleted in which
 * case we should add back the rules that were removed.
 */
export async function handler(event: AWSLambda.CloudFormationCustomResourceEvent): Promise<void> {
  const securityGroupId = event.ResourceProperties.DefaultSecurityGroupId;
  const account = event.ResourceProperties.Account;
  const ipv6 = isIpv6(event.ResourceProperties);
  switch (event.RequestType) {
    case 'Create':
      return revokeRules(securityGroupId, account, ipv6);
    case 'Update':
      return onUpdate(event);
    case 'Delete':
      return authorizeRules(securityGroupId, account, ipv6);
  }
}
async function onUpdate(event: AWSLambda.CloudFormationCustomResourceUpdateEvent): Promise<void> {
  const oldSg = event.OldResourceProperties.DefaultSecurityGroupId;
  const newSg = event.ResourceProperties.DefaultSecurityGroupId;
  const oldIpv6 = isIpv6(event.OldResourceProperties);
  const newIpv6 = isIpv6(event.ResourceProperties);
  if (oldSg !== newSg) {
    await authorizeRules(oldSg, event.ResourceProperties.Account, oldIpv6);
    await revokeRules(newSg, event.ResourceProperties.Account, newIpv6);
  } else if (!oldIpv6 && newIpv6) {
    // IPv6 was enabled on the VPC (or this resource predates IPv6 support): revoke the IPv6 egress rule as well
    await revokeIpv6EgressRule(newSg);
  } else if (oldIpv6 && !newIpv6) {
    // Restore the IPv6 egress rule we revoked before
    await ec2.authorizeSecurityGroupEgress(ipv6EgressRuleParams(newSg));
  }
  return;
}

/**
 * Revoke both ingress and egress rules
 */
async function revokeRules(groupId: string, account: string, ipv6: boolean): Promise<void> {
  try {
    await ec2.revokeSecurityGroupEgress(egressRuleParams(groupId));
  } catch (e: any) {
    if (e.name !== 'InvalidPermission.NotFound') {
      throw (e);
    }
  }
  try {
    await ec2.revokeSecurityGroupIngress(ingressRuleParams(groupId, account));
  } catch (e: any) {
    if (e.name !== 'InvalidPermission.NotFound') {
      throw (e);
    }
  }
  if (ipv6) {
    await revokeIpv6EgressRule(groupId);
  }
  return;
}

/**
 * Revoke the IPv6 egress rule
 */
async function revokeIpv6EgressRule(groupId: string): Promise<void> {
  try {
    await ec2.revokeSecurityGroupEgress(ipv6EgressRuleParams(groupId));
  } catch (e: any) {
    if (e.name !== 'InvalidPermission.NotFound') {
      throw (e);
    }
  }
}

/**
 * Authorize both ingress and egress rules
 */
async function authorizeRules(groupId: string, account: string, ipv6: boolean): Promise<void> {
  await ec2.authorizeSecurityGroupIngress(ingressRuleParams(groupId, account));
  await ec2.authorizeSecurityGroupEgress(egressRuleParams(groupId));
  if (ipv6) {
    await ec2.authorizeSecurityGroupEgress(ipv6EgressRuleParams(groupId));
  }
  return;
}
