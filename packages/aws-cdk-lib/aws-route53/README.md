# Amazon Route53 Construct Library


To add a public hosted zone:

```ts
new route53.PublicHostedZone(this, 'HostedZone', {
  zoneName: 'fully.qualified.domain.com',
});
```

To add a private hosted zone, use `PrivateHostedZone`. Note that
`enableDnsHostnames` and `enableDnsSupport` must have been enabled for the
VPC you're configuring for private hosted zones.

```ts
declare const vpc: ec2.Vpc;

const zone = new route53.PrivateHostedZone(this, 'HostedZone', {
  zoneName: 'fully.qualified.domain.com',
  vpc,    // At least one VPC has to be added to a Private Hosted Zone.
});
```

Additional VPCs can be added with `zone.addVpc()`.

## Adding Records

To add a TXT record to your zone:

```ts
declare const myZone: route53.HostedZone;

new route53.TxtRecord(this, 'TXTRecord', {
  zone: myZone,
  recordName: '_foo',  // If the name ends with a ".", it will be used as-is;
                       // if it ends with a "." followed by the zone name, a trailing "." will be added automatically;
                       // otherwise, a ".", the zone name, and a trailing "." will be added automatically.
                       // Defaults to zone root if not specified.
  values: [            // Will be quoted for you, and " will be escaped automatically.
    'Bar!',
    'Baz?',
  ],
  ttl: Duration.minutes(90),       // Optional - default is 30 minutes
});
```

To add a NS record to your zone:

```ts
declare const myZone: route53.HostedZone;

new route53.NsRecord(this, 'NSRecord', {
  zone: myZone,
  recordName: 'foo',
  values: [
    'ns-1.awsdns.co.uk.',
    'ns-2.awsdns.com.',
  ],
  ttl: Duration.minutes(90),       // Optional - default is 30 minutes
});
```

To add a DS record to your zone:

```ts
declare const myZone: route53.HostedZone;

new route53.DsRecord(this, 'DSRecord', {
  zone: myZone,
  recordName: 'foo',
  values: [
    '12345 3 1 123456789abcdef67890123456789abcdef67890',
  ],
  ttl: Duration.minutes(90),       // Optional - default is 30 minutes
});
```

To add an A record to your zone:

```ts
declare const myZone: route53.HostedZone;

new route53.ARecord(this, 'ARecord', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('1.2.3.4', '5.6.7.8'),
});
```

To add an A record for an EC2 instance with an Elastic IP (EIP) to your zone:

```ts
declare const instance: ec2.Instance;

const elasticIp = new ec2.CfnEIP(this, 'EIP', {
  domain: 'vpc',
  instanceId: instance.instanceId,
});

declare const myZone: route53.HostedZone;
new route53.ARecord(this, 'ARecord', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses(elasticIp.ref),
});
```

To create an A record of type alias with target set to another record created outside CDK:

This function registers the given input i.e. DNS Name(string) of an existing record as an AliasTarget to the new ARecord. To register a target that is created as part of CDK use this instead.

Detailed information can be found in the [documentation](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_route53_targets-readme.html).

```ts
declare const myZone: route53.HostedZone;

const targetRecord = 'existing.record.cdk.local';
const record = route53.ARecord.fromARecordAttributes(this, 'A', {
  zone: myZone,
  recordName: 'test',
  targetDNS: targetRecord,
});
```

To add an AAAA record pointing to a CloudFront distribution:

```ts
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';

declare const myZone: route53.HostedZone;
declare const distribution: cloudfront.CloudFrontWebDistribution;
new route53.AaaaRecord(this, 'Alias', {
  zone: myZone,
  target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution)),
});
```

To add an HTTPS record:

``` ts
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';

declare const myZone: route53.HostedZone;
declare const distribution: cloudfront.CloudFrontWebDistribution;
// Alias to CloudFront target
new route53.HttpsRecord(this, 'HttpsRecord-CloudFrontAlias', {
  zone: myZone,
  target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution)),
});
// ServiceMode (priority >= 1)
new route53.HttpsRecord(this, 'HttpsRecord-ServiceMode', {
  zone: myZone,
  values: [route53.HttpsRecordValue.service({ alpn: [route53.Alpn.H3, route53.Alpn.H2] })],
});
// AliasMode (priority = 0)
new route53.HttpsRecord(this, 'HttpsRecord-AliasMode', {
  zone: myZone,
  values: [route53.HttpsRecordValue.alias('service.example.com')],
});
```

[Geolocation routing](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy-geo.html) can be enabled for continent, country or subdivision:

```ts
declare const myZone: route53.HostedZone;

// continent
new route53.ARecord(this, 'ARecordGeoLocationContinent', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('1.2.3.0', '5.6.7.0'),
  geoLocation: route53.GeoLocation.continent(route53.Continent.EUROPE),
});

// country
new route53.ARecord(this, 'ARecordGeoLocationCountry', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('1.2.3.1', '5.6.7.1'),
  geoLocation: route53.GeoLocation.country('DE'), // Germany
});

// subdivision
new route53.ARecord(this, 'ARecordGeoLocationSubDividion', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('1.2.3.2', '5.6.7.2'),
  geoLocation: route53.GeoLocation.subdivision('WA'), // Washington
});

// default (wildcard record if no specific record is found)
new route53.ARecord(this, 'ARecordGeoLocationDefault', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('1.2.3.3', '5.6.7.3'),
  geoLocation: route53.GeoLocation.default(),
});
```

To enable [weighted routing](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy-weighted.html), use the `weight` parameter:

```ts
declare const myZone: route53.HostedZone;

new route53.ARecord(this, 'ARecordWeighted1', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('1.2.3.4'),
  weight: 10,
});
```

To enable [latency based routing](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy-latency.html), use the `region` parameter:

```ts
declare const myZone: route53.HostedZone;

new route53.ARecord(this, 'ARecordLatency1', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('1.2.3.4'),
  region: 'us-east-1',
});
```

To enable [failover routing](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy-failover.html), use the `failover` parameter:

```ts
declare const myZone: route53.HostedZone;

const healthCheck = new route53.HealthCheck(this, 'HealthCheck', {
  type: route53.HealthCheckType.HTTP,
  fqdn: 'example.com',
  port: 80,
  resourcePath: '/health',
  failureThreshold: 3,
  requestInterval: Duration.seconds(30),
});

new route53.ARecord(this, 'ARecordFailoverPrimary', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('1.2.3.4'),
  failover: route53.Failover.PRIMARY,
  healthCheck,
  setIdentifier: 'failover-primary',
});

new route53.ARecord(this, 'ARecordFailoverSecondary', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('5.6.7.8'),
  failover: route53.Failover.SECONDARY,
  setIdentifier: 'failover-secondary',
});
```

To enable [multivalue answer routing](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy-multivalue.html), use the `multivalueAnswer` parameter:

```ts
declare const myZone: route53.HostedZone;

new route53.ARecord(this, 'ARecordMultiValue1', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('1.2.3.4'),
  multiValueAnswer: true,
});
```

To enable [IP-based routing](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy-ipbased.html), use the `cidrRoutingConfig` parameter:

```ts
declare const myZone: route53.HostedZone;

const cidrCollection = new route53.CfnCidrCollection(this, 'CidrCollection', {
  name: 'test-collection',
  locations: [{
    cidrList: ['192.168.1.0/24'],
    locationName: 'my_location',
  }]
});

new route53.ARecord(this, 'CidrRoutingConfig', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('1.2.3.4'),
  setIdentifier: 'test',
  cidrRoutingConfig: route53.CidrRoutingConfig.create({
    collectionId: cidrCollection.attrId,
    locationName: 'test_location'
  }),
});
```

To use the default CIDR record, call the `route53.CidrRoutingConfig.default`. This sets the `locationName` to `*`. The `collectionId` is still required.
```ts
declare const myZone: route53.HostedZone;

const cidrCollection = new route53.CfnCidrCollection(this, 'CidrCollection', {
  name: 'test-collection',
  locations: [{
    cidrList: ['192.168.1.0/24'],
    locationName: 'my_location',
  }]
});

new route53.ARecord(this, 'DefaultCidrRoutingConfig', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('5.6.7.8'),
  setIdentifier: 'default',
  cidrRoutingConfig: route53.CidrRoutingConfig.withDefaultLocationName(cidrCollection.attrId),
});
```

To specify a unique identifier to differentiate among multiple resource record sets that have the same combination of name and type, use the `setIdentifier` parameter:

```ts
declare const myZone: route53.HostedZone;

new route53.ARecord(this, 'ARecordWeighted1', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('1.2.3.4'),
  weight: 10,
  setIdentifier: 'weighted-record-id',
});
```
**Warning** It is not possible to specify `setIdentifier` for a simple routing policy.

Constructs are available for A, AAAA, CAA, CNAME, MX, NS, SRV and TXT records.

Use the `CaaAmazonRecord` construct to easily restrict certificate authorities
allowed to issue certificates for a domain to Amazon only.

### Health Checks

See the [Route 53 Health Checks documentation](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/aws-properties-route53-healthcheck-healthcheckconfig.html#cfn-route53-healthcheck-healthcheckconfig-type) for possible types of health checks.

Route 53 has the ability to monitor the health of your application and only return records for healthy endpoints.
This is done using a `HealthCheck` construct.

In the following example, the `ARecord` will be returned by Route 53 in response to DNS queries only if the HTTP requests to the `example.com/health` endpoint return a 2XX or 3XX status code.

In case, when the endpoint is not healthy, the `ARecord2` will be returned by Route 53 in response to DNS queries.

```ts
declare const myZone: route53.HostedZone;

const healthCheck = new route53.HealthCheck(this, 'HealthCheck', {
  type: route53.HealthCheckType.HTTP,
  fqdn: 'example.com',
  port: 80,
  resourcePath: '/health',
  failureThreshold: 3,
  requestInterval: Duration.seconds(30),
});

new route53.ARecord(this, 'ARecord', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('1.2.3.4'),
  healthCheck,
  weight: 100,
});
new route53.ARecord(this, 'ARecord2', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('5.6.7.8'),
  weight: 0,
});
```

#### Private endpoint health checks

A private endpoint health check monitors an endpoint that is reachable from your VPC
but not from the internet, such as an internal load balancer or an on-premises server
reached through the VPC. Route 53 sends the health check requests from a *health
check source*: a set of network interfaces that Route 53 creates in subnets of your
VPC.

Create a `HealthCheckSource` in the VPC, then pass it to a `HealthCheck`:

```ts
declare const vpc: ec2.Vpc;
declare const loadBalancer: elbv2.ApplicationLoadBalancer; // internal

const source = new route53.HealthCheckSource(this, 'Source', { vpc });

new route53.HealthCheck(this, 'HealthCheck', {
  type: route53.HealthCheckType.HTTP,
  fqdn: loadBalancer.loadBalancerDnsName,
  resourcePath: '/health',
  healthCheckSource: source,
});

// allow the health check requests to reach the endpoint
source.connections.allowTo(loadBalancer, ec2.Port.tcp(80));
```

Setting `healthCheckSource` makes the health check a private endpoint health check.
One health check source can serve up to 200 health checks of endpoints that are
reachable from its VPC.

By default, the source uses one subnet in each of up to three Availability Zones of
the VPC, and a new security group with no outbound rules. Use `connections` to allow
traffic to each endpoint you check.

##### Subnets

A health check source needs one subnet in each Availability Zone it uses: three in
most Regions, and two in Regions where Route 53 uses two Availability Zones for
private endpoint health checks, such as US West (N. California).

By default, the source uses the VPC's `PRIVATE_ISOLATED` subnets, one per
Availability Zone. If the VPC has none, it uses the `PRIVATE_WITH_EGRESS` subnets,
and if it has none of those, the `PUBLIC` subnets. If the VPC spans more than three
Availability Zones, the source uses the first three.

The source only needs to reach the endpoints it checks, so it does not need a route
to the internet. If your endpoints are reached through routes that exist only on
other subnets, such as a transit gateway attachment, choose those subnets with
`vpcSubnets`.

Use `vpcSubnets` to choose a different subnet group, specific Availability Zones, or
specific subnets:

```ts
declare const vpc: ec2.Vpc;
declare const subnetA: ec2.Subnet;
declare const subnetB: ec2.Subnet;
declare const subnetC: ec2.Subnet;

new route53.HealthCheckSource(this, 'IsolatedSource', {
  vpc,
  vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
});

new route53.HealthCheckSource(this, 'PinnedZonesSource', {
  vpc,
  vpcSubnets: { availabilityZones: ['us-east-1a', 'us-east-1b', 'us-east-1c'] },
});

new route53.HealthCheckSource(this, 'ExplicitSubnetsSource', {
  vpc,
  vpcSubnets: { subnets: [subnetA, subnetB, subnetC] },
});
```

A selection that names no subnet type or group, such as `PinnedZonesSource` above,
uses the same default subnet type as no selection: isolated subnets first.

The selection must cover at least two Availability Zones. A selection that covers
exactly two produces a warning, because most Regions require three. If you list
specific subnets, list two or three, each in a different Availability Zone.

A VPC defined in a stack that has no account and Region gets only two Availability
Zones. Set `env` on the stack so that the VPC, and the health check source, can use
three.

##### Subnets from an imported VPC

Route 53 needs the Availability Zone ID of each subnet of a health check source, such
as `use1-az1`, in addition to the subnet ID. For subnets defined in your app, including subnets defined in
another stack of the same app, the construct reads the ID from the subnet and you
don't need to do anything.

For a VPC that you look up or import, the construct cannot read the Availability Zone
ID, so synthesis fails if you leave the choice of subnets to the default or to
`vpcSubnets`. List the subnets with `subnetConfigurations` and give the ID of each one:

```ts
const vpc = ec2.Vpc.fromLookup(this, 'Vpc', { vpcName: 'shared' });

new route53.HealthCheckSource(this, 'Source', {
  vpc,
  subnetConfigurations: [
    {
      subnet: ec2.Subnet.fromSubnetId(this, 'SubnetA', 'subnet-0a1b2c3d4e5f60001'),
      availabilityZoneId: 'use1-az1',
    },
    {
      subnet: ec2.Subnet.fromSubnetId(this, 'SubnetB', 'subnet-0a1b2c3d4e5f60002'),
      availabilityZoneId: 'use1-az2',
    },
    {
      subnet: ec2.Subnet.fromSubnetId(this, 'SubnetC', 'subnet-0a1b2c3d4e5f60003'),
      availabilityZoneId: 'use1-az4',
    },
  ],
});
```

An Availability Zone ID can also be a value that is resolved at deployment, such as a
CloudFormation export or a Systems Manager parameter. This lets the stack that owns
the VPC publish the IDs, with nothing looked up when you synthesize:

```ts
const vpc = ec2.Vpc.fromVpcAttributes(this, 'Vpc', {
  vpcId: Fn.importValue('SharedVpcId'),
  availabilityZones: ['us-east-1a', 'us-east-1b', 'us-east-1c'],
  isolatedSubnetIds: [
    Fn.importValue('SharedSubnetIdA'),
    Fn.importValue('SharedSubnetIdB'),
    Fn.importValue('SharedSubnetIdC'),
  ],
});

new route53.HealthCheckSource(this, 'Source', {
  vpc,
  subnetConfigurations: [
    { subnet: vpc.isolatedSubnets[0], availabilityZoneId: Fn.importValue('SharedSubnetZoneIdA') },
    { subnet: vpc.isolatedSubnets[1], availabilityZoneId: Fn.importValue('SharedSubnetZoneIdB') },
    { subnet: vpc.isolatedSubnets[2], availabilityZoneId: Fn.importValue('SharedSubnetZoneIdC') },
  ],
});
```

List two or three subnets, each in a different Availability Zone. You can't use
`subnetConfigurations` together with `vpcSubnets`.

An Availability Zone ID identifies the same physical zone in every AWS account, while
a zone name such as `us-east-1a` can map to a different zone in each account. To find
the ID of a subnet's zone, look at the subnet in the Amazon VPC console or run
`aws ec2 describe-subnets`. For a subnet defined in your app, the construct always
uses the subnet's own Availability Zone ID and ignores, with a warning, an
`availabilityZoneId` that you give for it.

##### Security groups

By default, the construct creates one security group for the source, with no outbound
rules. The source can't reach anything until you allow it. Use `connections` to allow
traffic to each endpoint that you check:

```ts
declare const vpc: ec2.Vpc;
declare const instance: ec2.Instance;
declare const loadBalancer: elbv2.ApplicationLoadBalancer;
declare const endpoint: ec2.InterfaceVpcEndpoint;

const source = new route53.HealthCheckSource(this, 'Source', { vpc });

// endpoints that have a security group: adds the outbound rule on the source
// and the matching inbound rule on the endpoint
source.connections.allowTo(instance, ec2.Port.tcp(8080));
source.connections.allowTo(loadBalancer, ec2.Port.tcp(443));
source.connections.allowTo(endpoint, ec2.Port.tcp(443));

// endpoints without a security group to reference, such as on-premises servers
source.connections.allowTo(ec2.Peer.ipv4('10.20.0.0/24'), ec2.Port.tcp(443));
```

For a peer that is an IP address range or a prefix list, `allowTo` adds only the
outbound rule on the source. Make sure that the endpoint, and any network ACL or
firewall in front of it, allows traffic from the subnets of the source.

To use your own security groups, pass between 1 and 10 with `securityGroups`. The
construct applies them to every subnet of the source. For example, you can make the
source a member of the security group of the endpoints:

```ts
declare const vpc: ec2.Vpc;
declare const appSecurityGroup: ec2.SecurityGroup;

new route53.HealthCheckSource(this, 'Source', {
  vpc,
  securityGroups: [appSecurityGroup],
});

// members of a security group can reach each other only if the group allows it
appSecurityGroup.connections.allowInternally(ec2.Port.tcp(8080));
```

###### IPv6 endpoints

To check an endpoint by its IPv6 address, define the health check source in
dual-stack subnets. Route 53 gives the source an IPv6 address in each subnet that has
an IPv6 CIDR block when it creates the source, so the subnets must be dual-stack
before you deploy the source.

A rule that references a security group, such as
`source.connections.allowTo(loadBalancer, port)`, covers IPv4 and IPv6. A rule for an
address range covers one address family, so an IPv6 endpoint needs its own rule:

```ts
declare const source: route53.HealthCheckSource;

source.connections.allowTo(ec2.Peer.ipv6('2001:db8:1234:1a00::/64'), ec2.Port.tcp(443));
```

If you pass your own security groups, make sure that they have outbound rules for
IPv6. A CDK security group that allows all outbound traffic allows IPv4 only, unless
you also set `allowAllIpv6Outbound`.

##### Using a health check source

Pass the source to any health check of type `HTTP`, `HTTPS`, `HTTP_STR_MATCH`,
`HTTPS_STR_MATCH` or `TCP`:

```ts
declare const source: route53.HealthCheckSource;

new route53.HealthCheck(this, 'ApiHealthCheck', {
  type: route53.HealthCheckType.HTTPS,
  fqdn: 'api.internal.example.com',
  resourcePath: '/health',
  healthCheckSource: source,
});

new route53.HealthCheck(this, 'DatabaseHealthCheck', {
  type: route53.HealthCheckType.TCP,
  ipAddress: '10.0.1.25',
  port: 5432,
  healthCheckSource: source,
});
```

A private endpoint health check runs only from the AWS Region of its health check
source, and its status, CloudWatch metrics and alarms are in that Region. Route 53
doesn't measure latency for it, so you can't set `measureLatency` to `true` or list
any `regions` together with `healthCheckSource`.

A health check of type `CALCULATED`, `CLOUDWATCH_METRIC` or `RECOVERY_CONTROL` can't
have a health check source. Route 53 also doesn't accept a private endpoint health
check as a child of a calculated health check.

Route 53 currently requires a private endpoint health check, its health check source,
and the records that use the health check to be in the same AWS account. See
[Private endpoint health checks](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/health-checks-private-endpoints.html)
in the *Amazon Route 53 Developer Guide*.

Adding `healthCheckSource` to an existing health check, or removing it, replaces the
health check: CloudFormation deletes it and creates a new one with a new ID. Changing
`healthCheckSource` from one source to another source in the same AWS Region updates
the health check in place. You can't change it to a source in a different Region.

##### Updating a health check source

You can't change the VPC, subnets or security groups of a health check source.
Changing any of them replaces the source: CloudFormation creates a new source,
points the health checks at it, and then deletes the old one. During the update your
account needs room for one more source than it ends up with, so the update fails if
the account is already at its quota of health check sources (5 by default). Tags and
the rules of a security group can change without replacing the source.

That order needs the source and its health checks in one stack. When the health
checks are in other stacks, CloudFormation refuses to replace a source whose ID those
stacks import. Add the new source next to the old one, deploy, point the health
checks at it, deploy, and then remove the old source.

##### Permissions and quotas

The role that CloudFormation uses to deploy the stack, which by default is the
CloudFormation execution role that `cdk bootstrap` creates, needs the
`iam:CreateServiceLinkedRole` permission to create or delete a health check source,
even when the service-linked role already exists. See
[Using service-linked roles for private endpoint health checks](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/using-service-linked-roles-private-endpoint-health-checks.html)
in the *Amazon Route 53 Developer Guide*.

Each account can have a limited number of health check sources, and each source
supports a limited number of health checks. Share one source among the health checks
in a VPC. See
[Quotas](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/DNSLimitations.html)
in the *Amazon Route 53 Developer Guide*.

##### Tags

Use `tags` to tag the health check source. `Tags.of(source).add()` also works.

```ts
declare const vpc: ec2.Vpc;

new route53.HealthCheckSource(this, 'Source', {
  vpc,
  tags: { team: 'network' },
});
```

##### Template validation

The template validation that new CDK apps turn on with the
`@aws-cdk/core:validateAgainstDefaultRules` feature flag might not know the
`AWS::Route53::HealthCheckSource` resource type, or the `EndpointType` and
`HealthCheckSourceId` properties of a health check, yet. Synthesis then fails with
`Unknown resource type 'AWS::Route53::HealthCheckSource'` and
`Additional properties are not allowed`. The template is valid. Acknowledge the two
rules on the constructs they are reported for:

```ts
declare const source: route53.HealthCheckSource;
declare const healthCheck: route53.HealthCheck;

Validations.of(source).acknowledge({
  id: 'CloudFormation-Validate::F3006',
  reason: 'AWS::Route53::HealthCheckSource is a valid resource type',
});
Validations.of(healthCheck).acknowledge({
  id: 'CloudFormation-Validate::F3002',
  reason: 'EndpointType and HealthCheckSourceId are valid health check properties',
});
```

##### Referencing an existing health check source

To use a health check source that is defined outside your app, reference it by its
ID or by its ARN:

```ts
const byId = route53.HealthCheckSource.fromHealthCheckSourceId(
  this, 'SourceById', 'a1b2c3d4-5678-90ab-cdef-EXAMPLE22222');

const byArn = route53.HealthCheckSource.fromHealthCheckSourceArn(
  this, 'SourceByArn',
  'arn:aws:route53:::healthchecksource/a1b2c3d4-5678-90ab-cdef-EXAMPLE22222');

new route53.HealthCheck(this, 'HealthCheck', {
  type: route53.HealthCheckType.HTTP,
  fqdn: 'internal.example.com',
  healthCheckSource: byId,
});
```

A referenced source has `healthCheckSourceId` and `healthCheckSourceArn`. It has no
`healthCheckSourceStatus`, and no `connections`, because the construct doesn't know
its security groups. Manage the security group rules where the source is defined.

### Replacing existing record sets (dangerous!)

Use the `deleteExisting` prop to delete an existing record set before deploying the new one.
This is useful if you want to minimize downtime and avoid "manual" actions while deploying a
stack with a record set that already exists. This is typically the case for record sets that
are not already "owned" by CloudFormation or "owned" by another stack or construct that is
going to be deleted (migration).

> **N.B.:** this feature is dangerous, use with caution! It can only be used safely when
> `deleteExisting` is set to `true` as soon as the resource is added to the stack. Changing
> an existing Record Set's `deleteExisting` property from `false -> true` after deployment
> will delete the record!

```ts
declare const myZone: route53.HostedZone;

new route53.ARecord(this, 'ARecord', {
  zone: myZone,
  target: route53.RecordTarget.fromIpAddresses('1.2.3.4', '5.6.7.8'),
  deleteExisting: true,
});
```

### Cross Account Zone Delegation

If you want to have your root domain hosted zone in one account and your subdomain hosted
zone in a different one, you can use `CrossAccountZoneDelegationRecord` to set up delegation
between them.

In the account containing the parent hosted zone:

```ts
const parentZone = new route53.PublicHostedZone(this, 'HostedZone', {
  zoneName: 'someexample.com',
});
const crossAccountRole = new iam.Role(this, 'CrossAccountRole', {
  // The role name must be predictable
  roleName: 'MyDelegationRole',
  // The other account
  assumedBy: new iam.AccountPrincipal('12345678901'),
});
parentZone.grantDelegation(crossAccountRole);
```

To restrict the records that can be created with the delegation IAM role, use the optional `delegatedZoneNames` property in the delegation options,
which enforces the `route53:ChangeResourceRecordSetsNormalizedRecordNames` condition key for record names that match those hosted zone names.
The `delegatedZoneNames` list may only consist of hosted zones names that are subzones of the parent hosted zone.

If the delegated zone name contains an unresolved token,
it must resolve to a zone name that satisfies the requirements according to the documentation:
https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/specifying-conditions-route53.html#route53_rrset_conditionkeys_normalization

> All letters must be lowercase.
> The DNS name must be without the trailing dot.
> Characters other than a–z, 0–9, - (hyphen), _ (underscore), and . (period, as a delimiter between labels) must use escape codes in the format \three-digit octal code. For example, \052 is the octal code for character *.

This feature allows you to better follow the minimum permissions privilege principle:

```ts
const parentZone = new route53.PublicHostedZone(this, 'HostedZone', {
  zoneName: 'someexample.com',
});

declare const betaCrossAccountRole: iam.Role;
parentZone.grantDelegation(betaCrossAccountRole, {
    delegatedZoneNames: ['beta.someexample.com'],
});

declare const prodCrossAccountRole: iam.Role;
parentZone.grantDelegation(prodCrossAccountRole, {
    delegatedZoneNames: ['prod.someexample.com'],
});
```

In the account containing the child zone to be delegated:

```ts
const subZone = new route53.PublicHostedZone(this, 'SubZone', {
  zoneName: 'sub.someexample.com',
});

// import the delegation role by constructing the roleArn
const delegationRoleArn = Stack.of(this).formatArn({
  region: '', // IAM is global in each partition
  service: 'iam',
  account: 'parent-account-id',
  resource: 'role',
  resourceName: 'MyDelegationRole',
});
const delegationRole = iam.Role.fromRoleArn(this, 'DelegationRole', delegationRoleArn);

// create the record
new route53.CrossAccountZoneDelegationRecord(this, 'delegate', {
  delegatedZone: subZone,
  parentHostedZoneName: 'someexample.com', // or you can use parentHostedZoneId
  delegationRole,
});
```

Delegating the hosted zone requires assuming a role in the parent hosted zone's account.
In order for the assumed credentials to be valid, the resource must assume the role using
an STS endpoint in a region where both the subdomain's account and the parent's account
are opted-in. By default, this region is determined automatically, but if you need to
change the region used for the AssumeRole call, specify `assumeRoleRegion`:

```ts
const subZone = new route53.PublicHostedZone(this, 'SubZone', {
  zoneName: 'sub.someexample.com',
});

// import the delegation role by constructing the roleArn
const delegationRoleArn = Stack.of(this).formatArn({
  region: '', // IAM is global in each partition
  service: 'iam',
  account: 'parent-account-id',
  resource: 'role',
  resourceName: 'MyDelegationRole',
});
const delegationRole = iam.Role.fromRoleArn(this, 'DelegationRole', delegationRoleArn);

new route53.CrossAccountZoneDelegationRecord(this, 'delegate', {
  delegatedZone: subZone,
  parentHostedZoneName: 'someexample.com', // or you can use parentHostedZoneId
  delegationRole,
  assumeRoleRegion: "us-east-1",
});
```

### Add Trailing Dot to Domain Names

In order to continue managing existing domain names with trailing dots using CDK, you can set `addTrailingDot: false` to prevent the Construct from adding a dot at the end of the domain name.

```ts
new route53.PublicHostedZone(this, 'HostedZone', {
  zoneName: 'fully.qualified.domain.com.',
  addTrailingDot: false,
});
```

## Enabling DNSSEC

DNSSEC can be enabled for Hosted Zones. For detailed information, see
[Configuring DNSSEC signing in Amazon Route 53](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-configuring-dnssec.html).

Enabling DNSSEC requires an asymmetric KMS Customer-Managed Key using the `ECC_NIST_P256` key spec.
Additionally, that KMS key must be in `us-east-1`.

```ts
const kmsKey = new kms.Key(this, 'KmsCMK', {
  keySpec: kms.KeySpec.ECC_NIST_P256,
  keyUsage: kms.KeyUsage.SIGN_VERIFY,
});
const hostedZone = new route53.HostedZone(this, 'HostedZone', {
  zoneName: 'example.com',
});
// Enable DNSSEC signing for the zone
hostedZone.enableDnssec({ kmsKey });
```

The necessary permissions for Route 53 to use the key will automatically be added when using
this configuration. If it is necessary to create a key signing key manually, that can be done
using the `KeySigningKey` construct:

```ts
declare const hostedZone: route53.HostedZone;
declare const kmsKey: kms.Key;
new route53.KeySigningKey(this, 'KeySigningKey', {
  hostedZone,
  kmsKey,
  keySigningKeyName: 'ksk',
  status: route53.KeySigningKeyStatus.ACTIVE,
});
```

When directly constructing the `KeySigningKey` resource, enabling DNSSEC signing for the hosted
zone will be need to be done explicitly (either using the `CfnDNSSEC` construct or via another
means).

## Accelerated Recovery

Route 53 accelerated recovery for managing public DNS records is designed to achieve a 60-minute Recovery Time Objective (RTO) in the event of service unavailability in the US East (N. Virginia) Region.
When enabled on a Route 53 public hosted zone, you will be able to resume making changes to DNS records in the public hosted zone within approximately 60 minutes after AWS detects that operations in the US East (N. Virginia) Region are impaired.

This feature is only available for public hosted zones.

```ts
new route53.PublicHostedZone(this, 'HostedZone', {
  zoneName: 'example.com',
  acceleratedRecoveryEnabled: true,
});
```

For more information, see [Enabling accelerated recovery for managing public DNS records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/accelerated-recovery.html).

## Imports

If you don't know the ID of the Hosted Zone to import, you can use the
`HostedZone.fromLookup`:

```ts
route53.HostedZone.fromLookup(this, 'MyZone', {
  domainName: 'example.com',
});
```

`HostedZone.fromLookup` requires an environment to be configured. Check
out the [documentation](https://docs.aws.amazon.com/cdk/latest/guide/environments.html) for more documentation and examples. CDK
automatically looks into your `~/.aws/config` file for the `[default]` profile.
If you want to specify a different account run `cdk deploy --profile [profile]`.

```text
new MyDevStack(app, 'dev', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
```

If you know the ID and Name of a Hosted Zone, you can import it directly:

```ts
const zone = route53.HostedZone.fromHostedZoneAttributes(this, 'MyZone', {
  zoneName: 'example.com',
  hostedZoneId: 'ZOJJZC49E0EPZ',
});
```

Alternatively, use the `HostedZone.fromHostedZoneId` to import hosted zones if
you know the ID and the retrieval for the `zoneName` is undesirable. 
Note that any records created with a hosted zone obtained this way must have their name be fully qualified

```ts
const zone = route53.HostedZone.fromHostedZoneId(this, 'MyZone', 'ZOJJZC49E0EPZ');
```

You can import a Public Hosted Zone as well with the similar `PublicHostedZone.fromPublicHostedZoneId` and `PublicHostedZone.fromPublicHostedZoneAttributes` methods:

```ts
const zoneFromAttributes = route53.PublicHostedZone.fromPublicHostedZoneAttributes(this, 'MyZone', {
  zoneName: 'example.com',
  hostedZoneId: 'ZOJJZC49E0EPZ',
});

// Does not know zoneName
const zoneFromId = route53.PublicHostedZone.fromPublicHostedZoneId(this, 'MyZone', 'ZOJJZC49E0EPZ');
```

You can import a Private Hosted Zone with `PrivateHostedZone.fromPrivateHostedZoneId` and `PrivateHostedZone.fromPrivateHostedZoneAttributes` methods:

```ts
const privateZoneFromAttributes = route53.PrivateHostedZone.fromPrivateHostedZoneAttributes(this, 'MyPrivateZone', {
  zoneName: 'example.local',
  hostedZoneId: 'ZOJJZC49E0EPZ',
});

// Does not know zoneName  
const privateZoneFromId = route53.PrivateHostedZone.fromPrivateHostedZoneId(this, 'MyPrivateZone', 'ZOJJZC49E0EPZ');
```

You can use `CrossAccountZoneDelegationRecord` on imported Hosted Zones with the `grantDelegation` method:

```ts
const crossAccountRole = new iam.Role(this, 'CrossAccountRole', {
  // The role name must be predictable
  roleName: 'MyDelegationRole',
  // The other account
  assumedBy: new iam.AccountPrincipal('12345678901'),
});

const zoneFromId = route53.HostedZone.fromHostedZoneId(this, 'MyZone', 'zone-id');
zoneFromId.grantDelegation(crossAccountRole);

const publicZoneFromId = route53.PublicHostedZone.fromPublicHostedZoneId(this, 'MyPublicZone', 'public-zone-id');
publicZoneFromId.grantDelegation(crossAccountRole);

const privateZoneFromId = route53.PrivateHostedZone.fromPrivateHostedZoneId(this, 'MyPrivateZone', 'private-zone-id');
privateZoneFromId.grantDelegation(crossAccountRole);
```

## VPC Endpoint Service Private DNS

When you create a VPC endpoint service, AWS generates endpoint-specific DNS hostnames that consumers use to communicate with the service.
For example, vpce-1234-abcdev-us-east-1.vpce-svc-123345.us-east-1.vpce.amazonaws.com.
By default, your consumers access the service with that DNS name.
This can cause problems with HTTPS traffic because the DNS will not match the backend certificate:

```console
curl: (60) SSL: no alternative certificate subject name matches target host name 'vpce-abcdefghijklmnopq-rstuvwx.vpce-svc-abcdefghijklmnopq.us-east-1.vpce.amazonaws.com'
```

Effectively, the endpoint appears untrustworthy. To mitigate this, clients have to create an alias for this DNS name in Route53.

Private DNS for an endpoint service lets you configure a private DNS name so consumers can
access the service using an existing DNS name without creating this Route53 DNS alias
This DNS name can also be guaranteed to match up with the backend certificate.

Before consumers can use the private DNS name, you must verify that you have control of the domain/subdomain.

Assuming your account has ownership of the particular domain/subdomain,
this construct sets up the private DNS configuration on the endpoint service,
creates all the necessary Route53 entries, and verifies domain ownership.

```ts
import { NetworkLoadBalancer } from 'aws-cdk-lib/aws-elasticloadbalancingv2';

const vpc = new ec2.Vpc(this, 'VPC');
const nlb = new NetworkLoadBalancer(this, 'NLB', {
  vpc,
});
const vpces = new ec2.VpcEndpointService(this, 'VPCES', {
  vpcEndpointServiceLoadBalancers: [nlb],
});
// You must use a public hosted zone so domain ownership can be verified
const zone = new route53.PublicHostedZone(this, 'PHZ', {
  zoneName: 'aws-cdk.dev',
});
new route53.VpcEndpointServiceDomainName(this, 'EndpointDomain', {
  endpointService: vpces,
  domainName: 'my-stuff.aws-cdk.dev',
  publicHostedZone: zone,
});
```
