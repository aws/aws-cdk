import { EventEmitter } from 'events';
import * as tls from 'tls';
import * as sinon from 'sinon';
import { arrayDiff } from '../../lib/aws-iam/oidc-handler/diff';
import { external } from '../../lib/aws-iam/oidc-handler/external';
import * as handler from '../../lib/aws-iam/oidc-handler/index';

jest.mock('tls', () => ({
  ...jest.requireActual('tls'),
  connect: jest.fn(),
}));

const realDownloadThumbprint = external.downloadThumbprint;

describe('custom resource provider handler', () => {
  external.log = () => { return; }; // disable verbosity for tests
  const downloadThumbprint = external.downloadThumbprint = sinon.fake.resolves('FAKE-THUMBPRINT');
  const createOpenIDConnectProvider = external.createOpenIDConnectProvider = sinon.fake.resolves({ OpenIDConnectProviderArn: 'FAKE-ARN' } as any);
  const deleteOpenIDConnectProvider = external.deleteOpenIDConnectProvider = sinon.fake.resolves({ } as any);
  const updateOpenIDConnectProviderThumbprint = external.updateOpenIDConnectProviderThumbprint = sinon.fake.resolves({ } as any);
  const addClientIDToOpenIDConnectProvider = external.addClientIDToOpenIDConnectProvider = sinon.fake.resolves({ } as any);
  const removeClientIDFromOpenIDConnectProvider = external.removeClientIDFromOpenIDConnectProvider = sinon.fake.resolves({ } as any);

  beforeEach(() => sinon.reset());

  test('create with url will download thumbprint from host', async () => {
    // WHEN
    const response = await invokeHandler({
      RequestType: 'Create',
      ResourceProperties: {
        ServiceToken: 'Foo',
        Url: 'https://my-urlx',
        ThumbprintList: ['MyThumbprint'],
      },
    });

    // THEN
    sinon.assert.notCalled(downloadThumbprint);
    sinon.assert.calledWithExactly(createOpenIDConnectProvider, {
      ClientIDList: [],
      Url: 'https://my-urlx',
      ThumbprintList: ['MyThumbprint'],
    });

    expect(response).toStrictEqual({
      PhysicalResourceId: 'FAKE-ARN',
      Data: {
        Thumbprints: '["MyThumbprint"]',
      },
    });
  });

  test('create without thumbprint will download from host', async () => {
    // WHEN
    const response = await invokeHandler({
      RequestType: 'Create',
      ResourceProperties: {
        ServiceToken: 'Foo',
        Url: 'https://my-urlx',
      },
    });

    // THEN
    sinon.assert.calledWithExactly(downloadThumbprint, 'https://my-urlx', false);
    sinon.assert.calledWithExactly(createOpenIDConnectProvider, {
      ClientIDList: [],
      Url: 'https://my-urlx',
      ThumbprintList: ['FAKE-THUMBPRINT'],
    });

    expect(response).toStrictEqual({
      PhysicalResourceId: 'FAKE-ARN',
      Data: {
        Thumbprints: '["FAKE-THUMBPRINT"]',
      },
    });
  });

  test('delete', async () => {
    // WHEN
    await invokeHandler({
      RequestType: 'Delete',
      PhysicalResourceId: 'FAKE-ARN',
    });

    // THEN
    sinon.assert.notCalled(downloadThumbprint);
    sinon.assert.notCalled(createOpenIDConnectProvider);
    sinon.assert.calledWithExactly(deleteOpenIDConnectProvider, {
      OpenIDConnectProviderArn: 'FAKE-ARN',
    });
  });

  test('update url with explicit thumbprints (replace)', async () => {
    // WHEN
    const response = await invokeHandler({
      RequestType: 'Update',
      ResourceProperties: {
        ServiceToken: 'Foo',
        Url: 'https://new',
        ThumbprintList: ['THUMB1', 'THUMB2'],
      },
      OldResourceProperties: {
        ServiceToken: 'x',
        Url: 'https://old',
      },
    });

    // THEN
    expect(response).toStrictEqual({
      PhysicalResourceId: 'FAKE-ARN',
      Data: {
        Thumbprints: '["THUMB1","THUMB2"]',
      },
    });
    sinon.assert.notCalled(downloadThumbprint);
    sinon.assert.calledWithExactly(createOpenIDConnectProvider, {
      ClientIDList: [],
      Url: 'https://new',
      ThumbprintList: ['THUMB1', 'THUMB2'],
    });
  });

  test('update url with no thumbprint (replace)', async () => {
    // WHEN
    const response = await invokeHandler({
      RequestType: 'Update',
      ResourceProperties: {
        ServiceToken: 'Foo',
        Url: 'https://new',
      },
      OldResourceProperties: {
        ServiceToken: 'x',
        Url: 'https://old',
      },
    });

    // THEN
    expect(response).toStrictEqual({
      PhysicalResourceId: 'FAKE-ARN',
      Data: {
        Thumbprints: '["FAKE-THUMBPRINT"]',
      },
    });
    sinon.assert.calledOnceWithExactly(downloadThumbprint, 'https://new', false);
    sinon.assert.calledOnceWithExactly(createOpenIDConnectProvider, {
      ClientIDList: [],
      Url: 'https://new',
      ThumbprintList: ['FAKE-THUMBPRINT'],
    });
    sinon.assert.notCalled(deleteOpenIDConnectProvider);
  });

  test('update url with no thumbprint with reject unauthorized', async () => {
    // WHEN
    const response = await invokeHandler({
      RequestType: 'Update',
      ResourceProperties: {
        ServiceToken: 'Foo',
        Url: 'https://new',
        RejectUnauthorized: true,
      },
      OldResourceProperties: {
        ServiceToken: 'x',
        Url: 'https://old',
      },
    });

    // THEN
    expect(response).toStrictEqual({
      PhysicalResourceId: 'FAKE-ARN',
      Data: {
        Thumbprints: '["FAKE-THUMBPRINT"]',
      },
    });
    sinon.assert.calledOnceWithExactly(downloadThumbprint, 'https://new', true);
    sinon.assert.calledOnceWithExactly(createOpenIDConnectProvider, {
      ClientIDList: [],
      Url: 'https://new',
      ThumbprintList: ['FAKE-THUMBPRINT'],
    });
    sinon.assert.notCalled(deleteOpenIDConnectProvider);
  });

  test('update thumbprint list', async () => {
    // WHEN
    await invokeHandler({
      RequestType: 'Update',
      PhysicalResourceId: 'FAKE-PhysicalResourceId',
      ResourceProperties: {
        ServiceToken: 'Foo',
        Url: 'https://url',
        ThumbprintList: ['Foo', 'Bar'],
      },
      OldResourceProperties: {
        ServiceToken: 'x',
        Url: 'https://url',
        ThumbprintList: ['Foo'],
      },
    });

    // THEN
    sinon.assert.notCalled(downloadThumbprint);
    sinon.assert.notCalled(createOpenIDConnectProvider);
    sinon.assert.notCalled(deleteOpenIDConnectProvider);
    sinon.assert.calledOnceWithExactly(updateOpenIDConnectProviderThumbprint, {
      OpenIDConnectProviderArn: 'FAKE-PhysicalResourceId',
      ThumbprintList: ['Bar', 'Foo'],
    });
  });

  test('add/remove client ids', async () => {
    // WHEN
    await invokeHandler({
      RequestType: 'Update',
      PhysicalResourceId: 'FAKE-PhysicalResourceId',
      ResourceProperties: {
        ServiceToken: 'Foo',
        Url: 'https://url',
        ClientIDList: ['A', 'B', 'C'],
      },
      OldResourceProperties: {
        ServiceToken: 'x',
        Url: 'https://url',
        ClientIDList: ['A', 'D'],
      },
    });

    // THEN
    sinon.assert.notCalled(createOpenIDConnectProvider);
    sinon.assert.notCalled(deleteOpenIDConnectProvider);
    sinon.assert.calledTwice(addClientIDToOpenIDConnectProvider);
    sinon.assert.calledWithExactly(addClientIDToOpenIDConnectProvider, {
      OpenIDConnectProviderArn: 'FAKE-PhysicalResourceId', ClientID: 'B',
    });
    sinon.assert.calledWithExactly(addClientIDToOpenIDConnectProvider, {
      OpenIDConnectProviderArn: 'FAKE-PhysicalResourceId', ClientID: 'C',
    });
    sinon.assert.calledOnceWithExactly(removeClientIDFromOpenIDConnectProvider, {
      OpenIDConnectProviderArn: 'FAKE-PhysicalResourceId', ClientID: 'D',
    });
  });

  test('multiple in-place updates (no replace)', async () => {
    // WHEN
    await invokeHandler({
      RequestType: 'Update',
      PhysicalResourceId: 'FAKE-PhysicalResourceId',
      ResourceProperties: {
        ServiceToken: 'Foo',
        Url: 'https://url',
        ThumbprintList: ['NEW-LIST'],
        ClientIDList: ['A'],
      },
      OldResourceProperties: {
        ServiceToken: 'x',
        Url: 'https://url',
        ThumbprintList: ['OLD-LIST'],
        ClientIDList: [],
      },
    });

    // THEN
    sinon.assert.notCalled(downloadThumbprint);
    sinon.assert.notCalled(createOpenIDConnectProvider);
    sinon.assert.notCalled(deleteOpenIDConnectProvider);
    sinon.assert.notCalled(removeClientIDFromOpenIDConnectProvider);
    sinon.assert.calledOnceWithExactly(updateOpenIDConnectProviderThumbprint, {
      OpenIDConnectProviderArn: 'FAKE-PhysicalResourceId',
      ThumbprintList: ['NEW-LIST'],
    });
    sinon.assert.calledOnceWithExactly(addClientIDToOpenIDConnectProvider, {
      OpenIDConnectProviderArn: 'FAKE-PhysicalResourceId',
      ClientID: 'A',
    });
  });

  test('multiple updates that include a url update, which means replacement', async () => {
    // WHEN
    await invokeHandler({
      RequestType: 'Update',
      PhysicalResourceId: 'FAKE-PhysicalResourceId',
      ResourceProperties: {
        ServiceToken: 'Foo',
        Url: 'https://new-url',
        ClientIDList: ['A'],
      },
      OldResourceProperties: {
        ServiceToken: 'x',
        Url: 'https://old-url',
        ThumbprintList: ['OLD-LIST'],
        ClientIDList: [],
      },
    });

    // THEN
    sinon.assert.notCalled(deleteOpenIDConnectProvider);
    sinon.assert.notCalled(removeClientIDFromOpenIDConnectProvider);
    sinon.assert.notCalled(updateOpenIDConnectProviderThumbprint);
    sinon.assert.notCalled(addClientIDToOpenIDConnectProvider);
    sinon.assert.calledOnceWithExactly(downloadThumbprint, 'https://new-url', false); // since thumbprint list is empty
    sinon.assert.calledOnceWithExactly(createOpenIDConnectProvider, {
      ClientIDList: ['A'],
      ThumbprintList: ['FAKE-THUMBPRINT'],
      Url: 'https://new-url',
    });
  });
});

describe('arrayDiff', () => {
  test('calculates the difference between two arrays', () => {
    expect(arrayDiff(['a', 'b', 'c'], ['a', 'd'])).toStrictEqual({ adds: ['d'], deletes: ['b', 'c'] });
    expect(arrayDiff(['a', 'b', 'c'], [])).toStrictEqual({ adds: [], deletes: ['a', 'b', 'c'] });
    expect(arrayDiff(['a', 'b', 'c'], ['a', 'c', 'b'])).toStrictEqual({ adds: [], deletes: [] });
    expect(arrayDiff([], ['a', 'c', 'b'])).toStrictEqual({ adds: ['a', 'c', 'b'], deletes: [] });
    expect(arrayDiff(['x', 'y'], ['a', 'c', 'b'])).toStrictEqual({ adds: ['a', 'c', 'b'], deletes: ['x', 'y'] });
    expect(arrayDiff([], [])).toStrictEqual({ adds: [], deletes: [] });
    expect(arrayDiff(['a', 'a'], ['a', 'b', 'a', 'b', 'b'])).toStrictEqual({ adds: ['b'], deletes: [] });
  });
});

describe('downloadThumbprint', () => {
  const connectMock = tls.connect as jest.Mock;

  afterEach(() => {
    connectMock.mockReset();
  });

  function mockTlsConnect(fingerprint = 'AA:BB:CC') {
    const socket = new EventEmitter() as any;
    socket.getPeerX509Certificate = () => ({
      fingerprint,
      validTo: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toUTCString(),
      issuer: 'CN=Test',
      subject: 'CN=Test',
    });
    socket.end = jest.fn();

    connectMock.mockImplementation(() => {
      process.nextTick(() => socket.emit('secureConnect'));
      return socket;
    });

    return { connectSpy: connectMock, socket };
  }

  test('connects to default port 443 and extracts thumbprint', async () => {
    const { connectSpy } = mockTlsConnect('AA:BB:CC:DD');

    const thumbprint = await realDownloadThumbprint('https://oidc.example.com/id/123', false);

    expect(thumbprint).toEqual('AABBCCDD');
    expect(connectSpy).toHaveBeenCalledWith(443, 'oidc.example.com', {
      rejectUnauthorized: false,
      servername: 'oidc.example.com',
    });
  });

  test('connects using custom port and hostname without port suffix', async () => {
    const { connectSpy } = mockTlsConnect('11:22:33');

    const thumbprint = await realDownloadThumbprint('https://oidc.example.com:8443/id/123', true);

    expect(thumbprint).toEqual('112233');
    expect(connectSpy).toHaveBeenCalledWith(8443, 'oidc.example.com', {
      rejectUnauthorized: true,
      servername: 'oidc.example.com',
    });
  });

  test('rejects invalid issuer URLs', async () => {
    await expect(realDownloadThumbprint('not-a-valid-url', false))
      .rejects.toThrow('unable to determine host from issuer url not-a-valid-url');
  });

  test('rejects issuer URLs without a hostname', async () => {
    await expect(realDownloadThumbprint('file:///path/to/file', false))
      .rejects.toThrow('unable to determine host from issuer url file:///path/to/file');
  });
});

async function invokeHandler(event: Partial<AWSLambda.CloudFormationCustomResourceEvent>) {
  return handler.handler(event as any);
}
