
import { InvalidResourceId, InvalidResourceType, TooManyUpdates } from '@aws-sdk/client-ssm';
import { handler } from '../../lib/core/cross-region-ssm-reader-handler/index';
import { SSM_EXPORT_PATH_PREFIX } from '../../lib/core/types';

let mockDeleteParameters: jest.Mock ;
let mockAddTagsToResource: jest.Mock;
let mockGetParametersByPath: jest.Mock = jest.fn();
let mockRemoveTagsFromResource: jest.Mock;

jest.mock('@aws-sdk/client-ssm', () => {
  const actual = jest.requireActual('@aws-sdk/client-ssm');
  return {
    ...actual,
    SSM: jest.fn().mockImplementation(() => ({
      addTagsToResource: mockAddTagsToResource,
      removeTagsFromResource: mockRemoveTagsFromResource,
      getParametersByPath: mockGetParametersByPath,
    })),
  };
});

beforeEach(() => {
  jest.spyOn(console, 'info').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockDeleteParameters = jest.fn();
  mockGetParametersByPath = jest.fn();
  mockRemoveTagsFromResource = jest.fn().mockImplementation(() => { return {}; });
  mockAddTagsToResource = jest.fn().mockImplementation(() => {
    return {};
  });
});
afterEach(() => {
  jest.clearAllMocks();
});

afterAll(() => {
  jest.restoreAllMocks();
});

describe('cross-region-ssm-reader entrypoint', () => {
  test('Create event', async () => {
    // GIVEN
    const event = makeEvent({
      RequestType: 'Create',
      ResourceProperties: {
        ReaderProps: {
          region: 'us-east-1',
          prefix: 'MyStack',
          imports: {
            '/cdk/exports/MyStack/MyExport': 'abc',
          },
        },
        ServiceToken: '<ServiceToken>',
      },
    });

    // WHEN
    await handler(event);

    // THEN
    expect(mockAddTagsToResource).toHaveBeenCalledWith({
      ResourceId: `/${SSM_EXPORT_PATH_PREFIX}MyStack/MyExport`,
      ResourceType: 'Parameter',
      Tags: [{
        Key: 'aws-cdk:strong-ref:MyStack',
        Value: 'true',
      }],
    });
    expect(mockDeleteParameters).toHaveBeenCalledTimes(0);
  });

  test('Update event', async () => {
    // GIVEN
    const event = makeEvent({
      RequestType: 'Update',
      OldResourceProperties: {
        ReaderProps: {
          region: 'us-east-1',
          prefix: 'MyStack',
          imports: {
            '/cdk/exports/MyStack/ExistingExport': 'abc',
          },
        },
        ServiceToken: '<ServiceToken>',
      },
      ResourceProperties: {
        ReaderProps: {
          r: 'us-east-1',
          prefix: 'MyStack',
          imports: {
            '/cdk/exports/MyStack/ExistingExport': 'abc',
            '/cdk/exports/MyStack/MyExport': 'xyz',
          },
        },
        ServiceToken: '<ServiceToken>',
      },
    });

    // WHEN
    await handler(event);

    // THEN
    expect(mockAddTagsToResource).toHaveBeenCalledWith({
      ResourceId: `/${SSM_EXPORT_PATH_PREFIX}MyStack/MyExport`,
      ResourceType: 'Parameter',
      Tags: [{
        Key: 'aws-cdk:strong-ref:MyStack',
        Value: 'true',
      }],
    });
    expect(mockDeleteParameters).toHaveBeenCalledTimes(0);
    expect(mockRemoveTagsFromResource).toHaveBeenCalledTimes(0);
    expect(mockGetParametersByPath).toHaveBeenCalledTimes(0);
  });

  test('Update event with export removal', async () => {
    // GIVEN
    const event = makeEvent({
      RequestType: 'Update',
      OldResourceProperties: {
        ReaderProps: {
          region: 'us-east-1',
          prefix: 'MyStack',
          imports: {
            '/cdk/exports/MyStack/RemovedExport': 'abc',
          },
        },
        ServiceToken: '<ServiceToken>',
      },
      ResourceProperties: {
        ServiceToken: '<ServiceToken>',
        ReaderProps: {
          region: 'us-east-1',
          prefix: 'MyStack',
          imports: {
            '/cdk/exports/MyStack/MyExport': 'abc',
          },
        },
      },
    });

    // WHEN
    await handler(event);

    // THEN
    expect(mockAddTagsToResource).toHaveBeenCalledWith({
      ResourceId: `/${SSM_EXPORT_PATH_PREFIX}MyStack/MyExport`,
      ResourceType: 'Parameter',
      Tags: [{
        Key: 'aws-cdk:strong-ref:MyStack',
        Value: 'true',
      }],
    });
    expect(mockRemoveTagsFromResource).toHaveBeenCalledWith({
      ResourceId: '/cdk/exports/MyStack/RemovedExport',
      ResourceType: 'Parameter',
      TagKeys: ['aws-cdk:strong-ref:MyStack'],
    });
    expect(mockDeleteParameters).toHaveBeenCalledTimes(0);
  });

  test('Update event does not throw when a re-added import no longer exists', async () => {
    // GIVEN
    const event = makeEvent({
      RequestType: 'Update',
      OldResourceProperties: {
        ReaderProps: {
          region: 'us-east-1',
          prefix: 'MyStack',
          imports: {
            '/cdk/exports/MyStack/ExistingExport': 'abc',
            '/cdk/exports/MyStack/NewExport': 'def',
          },
        },
        ServiceToken: '<ServiceToken>',
      },
      ResourceProperties: {
        ServiceToken: '<ServiceToken>',
        ReaderProps: {
          region: 'us-east-1',
          prefix: 'MyStack',
          imports: {
            '/cdk/exports/MyStack/ExistingExport': 'abc',
            '/cdk/exports/MyStack/DeletedExport': 'ghi',
            '/cdk/exports/MyStack/OtherExport': 'jkl',
          },
        },
      },
    });
    mockAddTagsToResource.mockImplementation(({ ResourceId }) => {
      if (ResourceId === '/cdk/exports/MyStack/DeletedExport') {
        return Promise.reject(new InvalidResourceId({ message: 'UnknownError', $metadata: {} }));
      }
      return Promise.resolve({});
    });

    // WHEN
    const response = await handler(event);

    // THEN
    expect(response).toEqual({
      Data: {
        '/cdk/exports/MyStack/ExistingExport': 'abc',
        '/cdk/exports/MyStack/DeletedExport': 'ghi',
        '/cdk/exports/MyStack/OtherExport': 'jkl',
      },
    });
    expect(mockAddTagsToResource).toHaveBeenCalledTimes(2);
    expect(mockAddTagsToResource).toHaveBeenCalledWith(expect.objectContaining({
      ResourceId: '/cdk/exports/MyStack/DeletedExport',
    }));
    expect(mockAddTagsToResource).toHaveBeenCalledWith({
      ResourceId: '/cdk/exports/MyStack/OtherExport',
      ResourceType: 'Parameter',
      Tags: [{
        Key: 'aws-cdk:strong-ref:MyStack',
        Value: 'true',
      }],
    });
    expect(mockRemoveTagsFromResource).toHaveBeenCalledWith({
      ResourceId: '/cdk/exports/MyStack/NewExport',
      ResourceType: 'Parameter',
      TagKeys: ['aws-cdk:strong-ref:MyStack'],
    });
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith('SSM parameter /cdk/exports/MyStack/DeletedExport no longer exists, skipping tagging');
  });

  test('Create event does not throw when an import no longer exists', async () => {
    // GIVEN
    const event = makeEvent({
      RequestType: 'Create',
      ResourceProperties: {
        ReaderProps: {
          region: 'us-east-1',
          prefix: 'MyStack',
          imports: {
            '/cdk/exports/MyStack/DeletedExport': 'abc',
            '/cdk/exports/MyStack/MyExport': 'def',
          },
        },
        ServiceToken: '<ServiceToken>',
      },
    });
    mockAddTagsToResource.mockImplementation(({ ResourceId }) => {
      if (ResourceId === '/cdk/exports/MyStack/DeletedExport') {
        return Promise.reject(new InvalidResourceId({ message: 'UnknownError', $metadata: {} }));
      }
      return Promise.resolve({});
    });

    // WHEN
    const response = await handler(event);

    // THEN
    expect(response).toEqual({
      Data: {
        '/cdk/exports/MyStack/DeletedExport': 'abc',
        '/cdk/exports/MyStack/MyExport': 'def',
      },
    });
    expect(mockAddTagsToResource).toHaveBeenCalledTimes(2);
    expect(mockAddTagsToResource).toHaveBeenCalledWith({
      ResourceId: '/cdk/exports/MyStack/MyExport',
      ResourceType: 'Parameter',
      Tags: [{
        Key: 'aws-cdk:strong-ref:MyStack',
        Value: 'true',
      }],
    });
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith('SSM parameter /cdk/exports/MyStack/DeletedExport no longer exists, skipping tagging');
  });

  test.each([
    new InvalidResourceType({ message: 'Error Message', $metadata: {} }),
    new TooManyUpdates({ message: 'Error Message', $metadata: {} }),
  ])('fails when tagging an import fails with $name', async (error) => {
    // GIVEN
    const event = makeEvent({
      RequestType: 'Create',
      ResourceProperties: {
        ReaderProps: {
          region: 'us-east-1',
          prefix: 'MyStack',
          imports: {
            '/cdk/exports/MyStack/MyExport': 'abc',
          },
        },
        ServiceToken: '<ServiceToken>',
      },
    });
    mockAddTagsToResource.mockRejectedValue(error);

    // THEN
    await expect(handler(event)).rejects.toThrow(`Error importing /cdk/exports/MyStack/MyExport: ${error.name}: Error Message`);
  });

  test('Delete event', async () => {
    // GIVEN
    const event = makeEvent({
      RequestType: 'Delete',
      ResourceProperties: {
        ServiceToken: '<ServiceToken>',
        ReaderProps: {
          region: 'us-east-1',
          prefix: 'MyStack',
          imports: {
            '/cdk/exports/MyStack/RemovedExport': 'abc',
          },
        },
      },
    });

    // WHEN
    mockGetParametersByPath.mockImplementationOnce(() => {
      return Promise.resolve({
        Parameters: [{
          Name: '/cdk/exports/MyStack/OtherExport',
        }],
      });
    });
    await handler(event);

    // THEN
    expect(mockRemoveTagsFromResource).toHaveBeenCalledTimes(1);
    expect(mockRemoveTagsFromResource).toHaveBeenCalledWith({
      ResourceType: 'Parameter',
      ResourceId: '/cdk/exports/MyStack/RemovedExport',
      TagKeys: ['aws-cdk:strong-ref:MyStack'],
    });
  });

  test('Does not throw when parameters do not exit', async () => {
    // GIVEN
    const event = makeEvent({
      RequestType: 'Delete',
      ResourceProperties: {
        ServiceToken: '<ServiceToken>',
        ReaderProps: {
          region: 'us-east-1',
          prefix: 'MyStack',
          imports: {
            '/cdk/exports/MyStack/RemovedExport': 'abc',
          },
        },
      },
    });

    // WHEN
    mockGetParametersByPath.mockRejectedValue(new InvalidResourceId({ message: 'Error Message', $metadata: {} }));
    await handler(event);

    // THEN
    expect(mockRemoveTagsFromResource).toHaveBeenCalledTimes(1);
    expect(mockRemoveTagsFromResource).toHaveBeenCalledWith({
      ResourceType: 'Parameter',
      ResourceId: '/cdk/exports/MyStack/RemovedExport',
      TagKeys: ['aws-cdk:strong-ref:MyStack'],
    });
  });
});

function makeEvent(req: Partial<AWSLambda.CloudFormationCustomResourceEvent>): AWSLambda.CloudFormationCustomResourceEvent {
  return {
    LogicalResourceId: '<LogicalResourceId>',
    RequestId: '<RequestId>',
    ResourceType: '<ResourceType>',
    ResponseURL: '<ResponseURL>',
    ServiceToken: '<ServiceToken>',
    StackId: '<StackId>',
    ResourceProperties: {
      ServiceToken: '<ServiceToken>',
      ...req.ResourceProperties,
    },
    ...req,
  } as any;
}
