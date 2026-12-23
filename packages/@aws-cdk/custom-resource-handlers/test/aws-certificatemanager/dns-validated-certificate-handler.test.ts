import {
  ACMClient, AddTagsToCertificateCommand, DeleteCertificateCommand, DescribeCertificateCommand,
  RequestCertificateCommand, waitUntilCertificateValidated,
} from '@aws-sdk/client-acm';
import { ChangeResourceRecordSetsCommand, Route53Client, waitUntilResourceRecordSetsChanged } from '@aws-sdk/client-route-53';
import { mockClient } from 'aws-sdk-client-mock';
import 'aws-sdk-client-mock-jest';
import nock from 'nock';

const handler = jest.requireActual('../../lib/aws-certificatemanager/dns-validated-certificate-handler');
const acm = mockClient(ACMClient);
const route53 = mockClient(Route53Client);
const sleep = jest.fn<Promise<void>, [number]>().mockResolvedValue(undefined);

jest.mock('@aws-sdk/client-acm', () => ({
  ...jest.requireActual('@aws-sdk/client-acm'),
  waitUntilCertificateValidated: jest.fn(),
}));
jest.mock('@aws-sdk/client-route-53', () => ({
  ...jest.requireActual('@aws-sdk/client-route-53'),
  waitUntilResourceRecordSetsChanged: jest.fn(),
}));

const arn = 'arn:aws:acm:us-east-1:111111111111:certificate/new';
const oldArn = 'arn:aws:acm:us-east-1:111111111111:certificate/old';
const props = { DomainName: 'example.com', HostedZoneId: 'Z123', Region: 'us-east-1' };
const createEvent = { RequestType: 'Create', ResourceProperties: props };
const updateEvent = { RequestType: 'Update', PhysicalResourceId: oldArn, OldResourceProperties: props };
const deleteEvent = { RequestType: 'Delete', PhysicalResourceId: arn, ResourceProperties: props };
const record = { Name: '_a.example.com.', Type: 'CNAME', Value: '_a.acm-validations.aws.' } as const;
const validation = { DomainName: props.DomainName, ResourceRecord: record };
const recordSet = { Name: record.Name, Type: 'CNAME', TTL: 60, ResourceRecords: [{ Value: record.Value }] };

async function invoke(event: Record<string, unknown>) {
  let response: AWSLambda.CloudFormationCustomResourceResponse | undefined;
  const receiver = nock('https://localhost').put('/response', (body: AWSLambda.CloudFormationCustomResourceResponse) => {
    response = body;
    return true;
  }).reply(200);

  await handler.certificateRequestHandler({
    StackId: 'stack',
    LogicalResourceId: 'Certificate',
    RequestId: 'request',
    ResponseURL: 'https://localhost/response',
    ...event,
  }, { logStreamName: 'log-stream' });
  receiver.done();
  return response;
}

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation();
});

beforeEach(() => {
  acm.reset();
  route53.reset();
  jest.clearAllMocks();
  handler.withSleep(sleep);
  acm.on(RequestCertificateCommand).resolves({ CertificateArn: arn });
  acm.on(DescribeCertificateCommand).resolves({ Certificate: { DomainValidationOptions: [validation] } });
  acm.on(AddTagsToCertificateCommand).resolves({});
  acm.on(DeleteCertificateCommand).resolves({});
  route53.on(ChangeResourceRecordSetsCommand).resolves({
    ChangeInfo: { Id: 'change-id', Status: 'PENDING', SubmittedAt: new Date(0) },
  });
});

afterEach(() => {
  nock.cleanAll();
  handler.resetSleep();
  handler.resetRandom();
  handler.resetMaxAttempts();
});

afterAll(() => {
  acm.restore();
  route53.restore();
  jest.restoreAllMocks();
});

test.each([undefined, 'Bogus'])('fails for unsupported request type %s', async requestType => {
  expect(await invoke({ RequestType: requestType })).toMatchObject({
    Status: 'FAILED', Reason: 'Unsupported request type ' + requestType, PhysicalResourceId: 'log-stream',
  });
});

test('creates a certificate without tags and reports its ARN to CloudFormation', async () => {
  handler.withMaxAttempts(1);
  expect(await invoke(createEvent)).toMatchObject({
    Status: 'SUCCESS',
    PhysicalResourceId: arn,
    Data: { Arn: arn },
    StackId: 'stack',
    LogicalResourceId: 'Certificate',
    RequestId: 'request',
  });
  expect(acm).toHaveReceivedCommandWith(RequestCertificateCommand, {
    DomainName: props.DomainName,
    ValidationMethod: 'DNS',
    Options: { CertificateTransparencyLoggingPreference: undefined },
  });
  expect(acm).toHaveReceivedCommandTimes(DescribeCertificateCommand, 1);
  expect(acm).toHaveReceivedCommandWith(DescribeCertificateCommand, { CertificateArn: arn });
  expect(acm).not.toHaveReceivedCommand(AddTagsToCertificateCommand);
  expect(route53).toHaveReceivedCommandWith(ChangeResourceRecordSetsCommand, {
    HostedZoneId: props.HostedZoneId, ChangeBatch: { Changes: [{ Action: 'UPSERT', ResourceRecordSet: recordSet }] },
  });
  expect(waitUntilResourceRecordSetsChanged).toHaveBeenCalledWith(expect.anything(), { Id: 'change-id' });
  expect(waitUntilCertificateValidated).toHaveBeenCalledWith(expect.anything(), { CertificateArn: arn });
});

test('waits for every alternative name and upserts each distinct validation record once', async () => {
  const altName = 'api.example.com';
  const altRecord = { Name: '_b.example.com.', Type: 'CNAME', Value: '_b.acm-validations.aws.' } as const;
  const alternative = { DomainName: altName, ResourceRecord: altRecord };
  const wildcard = { DomainName: '*.example.com', ResourceRecord: record };
  acm.on(DescribeCertificateCommand)
    .resolvesOnce({ Certificate: {} })
    .resolvesOnce({ Certificate: { DomainValidationOptions: [validation, { DomainName: altName }] } })
    .resolves({ Certificate: { DomainValidationOptions: [alternative, wildcard, validation] } });

  const resourceProps = {
    ...props,
    SubjectAlternativeNames: [altName, wildcard.DomainName],
    CertificateTransparencyLoggingPreference: 'DISABLED',
    Tags: { Team: 'cdk' },
  };
  expect(await invoke({ ...createEvent, ResourceProperties: resourceProps })).toMatchObject({ Status: 'SUCCESS' });
  expect(acm).toHaveReceivedCommandWith(RequestCertificateCommand, {
    SubjectAlternativeNames: resourceProps.SubjectAlternativeNames,
    Options: { CertificateTransparencyLoggingPreference: 'DISABLED' },
  });
  expect(acm).toHaveReceivedCommandWith(AddTagsToCertificateCommand, {
    CertificateArn: arn, Tags: [{ Key: 'Team', Value: 'cdk' }],
  });
  expect(acm).toHaveReceivedCommandTimes(DescribeCertificateCommand, 3);
  expect(route53).toHaveReceivedCommandTimes(ChangeResourceRecordSetsCommand, 1);
  expect(route53).toHaveReceivedCommandWith(ChangeResourceRecordSetsCommand, {
    HostedZoneId: props.HostedZoneId,
    ChangeBatch: {
      Changes: [
        { Action: 'UPSERT', ResourceRecordSet: recordSet },
        { Action: 'UPSERT', ResourceRecordSet: { ...recordSet, Name: altRecord.Name, ResourceRecords: [{ Value: altRecord.Value }] } },
      ],
    },
  });
});

test.each([0, 1])('fails after bounded retries when validation records never arrive (jitter %s)', async jitter => {
  handler.withRandom(() => jitter);
  acm.on(DescribeCertificateCommand).resolves({ Certificate: {} });
  expect(await invoke(createEvent)).toMatchObject({
    Status: 'FAILED', Reason: 'Response from describeCertificate did not contain DomainValidationOptions after 10 attempts.',
  });
  expect(acm).toHaveReceivedCommandTimes(DescribeCertificateCommand, 10);
  expect(sleep).toHaveBeenCalledTimes(10);
  const totalDelay = sleep.mock.calls.reduce((total, [delay]) => total + delay, 0);
  expect(totalDelay).toBeGreaterThan(60_000);
  expect(totalDelay).toBeLessThan(360_000);
  expect(route53).not.toHaveReceivedCommand(ChangeResourceRecordSetsCommand);
});

test('replaces the certificate when the domain changes', async () => {
  const result = await invoke({ ...updateEvent, ResourceProperties: { ...props, DomainName: 'new.example.com' } });
  expect(result).toMatchObject({ Status: 'SUCCESS', PhysicalResourceId: arn, Data: { Arn: arn } });
  expect(acm).toHaveReceivedCommandWith(RequestCertificateCommand, { DomainName: 'new.example.com' });
});

test('applies updated tags to the existing certificate', async () => {
  const result = await invoke({
    ...updateEvent,
    OldResourceProperties: { ...props, Tags: { Team: 'old' } },
    ResourceProperties: { ...props, Tags: { Team: 'updated' } },
  });
  expect(result).toMatchObject({ Status: 'SUCCESS', PhysicalResourceId: oldArn, Data: { Arn: oldArn } });
  expect(acm).toHaveReceivedCommandWith(AddTagsToCertificateCommand, {
    CertificateArn: oldArn, Tags: [{ Key: 'Team', Value: 'updated' }],
  });
  expect(acm).not.toHaveReceivedCommand(RequestCertificateCommand);
});

test('keeps the certificate when only its removal policy changes', async () => {
  const result = await invoke({ ...updateEvent, ResourceProperties: { ...props, RemovalPolicy: 'retain' } });
  expect(result).toMatchObject({ Status: 'SUCCESS', PhysicalResourceId: oldArn, Data: { Arn: oldArn } });
  expect(acm).not.toHaveReceivedCommand(RequestCertificateCommand);
});

test.each([undefined, 'false'])('deletes the certificate and leaves DNS records intact for CleanupRecords=%s', async cleanup => {
  handler.withMaxAttempts(1);
  const result = await invoke({ ...deleteEvent, ResourceProperties: { ...props, CleanupRecords: cleanup } });
  expect(result).toMatchObject({ Status: 'SUCCESS', PhysicalResourceId: arn });
  expect(acm).toHaveReceivedCommandTimes(DescribeCertificateCommand, 1);
  expect(acm).toHaveReceivedCommandWith(DeleteCertificateCommand, { CertificateArn: arn });
  expect(route53).not.toHaveReceivedCommand(ChangeResourceRecordSetsCommand);
});

test('waits for the certificate to leave use and deletes its validation records when requested', async () => {
  acm.on(DescribeCertificateCommand)
    .resolvesOnce({ Certificate: { InUseBy: ['in-use'], DomainValidationOptions: [validation] } })
    .resolves({ Certificate: { InUseBy: [], DomainValidationOptions: [validation] } });
  const result = await invoke({ ...deleteEvent, ResourceProperties: { ...props, CleanupRecords: 'true' } });
  expect(result).toMatchObject({ Status: 'SUCCESS', PhysicalResourceId: arn });
  expect(sleep).toHaveBeenCalledTimes(1);
  expect(acm).toHaveReceivedCommandWith(DeleteCertificateCommand, { CertificateArn: arn });
  expect(route53).toHaveReceivedCommandWith(ChangeResourceRecordSetsCommand, {
    HostedZoneId: props.HostedZoneId, ChangeBatch: { Changes: [{ Action: 'DELETE', ResourceRecordSet: recordSet }] },
  });
});

test('fails when the certificate stays in use throughout the retry window', async () => {
  handler.withRandom(() => 1);
  acm.on(DescribeCertificateCommand).resolves({ Certificate: { InUseBy: ['in-use'] } });
  expect(await invoke(deleteEvent)).toMatchObject({
    Status: 'FAILED', Reason: 'Response from describeCertificate did not contain an empty InUseBy list after 10 attempts.',
  });
  expect(sleep).toHaveBeenCalledTimes(10);
  expect(sleep.mock.calls.reduce((total, [delay]) => total + delay, 0)).toBeLessThan(360_000);
  expect(acm).not.toHaveReceivedCommand(DeleteCertificateCommand);
});

test('fails without deleting the certificate if requested cleanup records never appear', async () => {
  handler.withMaxAttempts(1);
  acm.on(DescribeCertificateCommand).resolves({ Certificate: {} });
  const result = await invoke({ ...deleteEvent, ResourceProperties: { ...props, CleanupRecords: 'true' } });
  expect(result).toMatchObject({
    Status: 'FAILED', Reason: 'Response from describeCertificate did not contain DomainValidationOptions after 1 attempts.',
  });
  expect(acm).not.toHaveReceivedCommand(DeleteCertificateCommand);
  expect(route53).not.toHaveReceivedCommand(ChangeResourceRecordSetsCommand);
});

const deleteFailures = [
  { operation: 'DescribeCertificate', fail: (error: Error) => acm.on(DescribeCertificateCommand).rejects(error) },
  { operation: 'DeleteCertificate', fail: (error: Error) => acm.on(DeleteCertificateCommand).rejects(error) },
];

test.each(deleteFailures)('deletion is idempotent if $operation reports a missing certificate', async ({ fail }) => {
  fail(Object.assign(new Error('certificate already deleted'), { name: 'ResourceNotFoundException' }));
  expect(await invoke(deleteEvent)).toMatchObject({ Status: 'SUCCESS', PhysicalResourceId: arn });
});

test.each(deleteFailures)('fails if $operation returns another error', async ({ fail }) => {
  fail(new Error('ACM request failed'));
  expect(await invoke(deleteEvent)).toMatchObject({ Status: 'FAILED', PhysicalResourceId: arn, Reason: 'ACM request failed' });
});

test.each([
  { physicalId: arn, policy: 'retain' },
  { physicalId: 'log-stream', policy: 'destroy' },
])('skips deletion for physical ID $physicalId and policy $policy', async ({ physicalId, policy }) => {
  const result = await invoke({
    ...deleteEvent, PhysicalResourceId: physicalId, ResourceProperties: { ...props, RemovalPolicy: policy },
  });
  expect(result).toMatchObject({ Status: 'SUCCESS', PhysicalResourceId: physicalId });
  expect(acm).not.toHaveReceivedCommand(DescribeCertificateCommand);
  expect(acm).not.toHaveReceivedCommand(DeleteCertificateCommand);
});
