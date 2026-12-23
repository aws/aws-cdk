import { handler } from '../../lib/aws-stepfunctions-tasks/cross-region-aws-sdk-handler';

// Mock AWS SDK
const mockSend = jest.fn();
jest.mock('@aws-sdk/client-lambda', () => ({
  LambdaClient: jest.fn().mockImplementation(() => ({
    send: mockSend,
  })),
  InvokeCommand: jest.fn().mockImplementation((params) => params),
}));

const mockDynamoDBClient = jest.fn().mockImplementation(() => ({
  send: mockSend,
}));
jest.mock('@aws-sdk/client-dynamodb', () => ({
  DynamoDBClient: mockDynamoDBClient,
  ListTablesCommand: jest.fn().mockImplementation((params) => params),
}));

const mockSTSSend = jest.fn();
jest.mock('@aws-sdk/client-sts', () => ({
  STSClient: jest.fn().mockImplementation(() => ({
    send: mockSTSSend,
  })),
  AssumeRoleCommand: jest.fn().mockImplementation((params) => params),
}));

describe('Cross-Region AWS SDK Handler - Lambda Payload Processing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Lambda Invoke with Binary Payload Handling', () => {
    test('should convert Uint8Array payload to JSON object', async () => {
      // GIVEN - Lambda response with Uint8Array payload
      const lambdaResponseJson = JSON.stringify({
        statusCode: 200,
        body: { status: 'success', message: 'Hello from Lambda' },
      });
      const uint8ArrayPayload = new TextEncoder().encode(lambdaResponseJson);

      mockSend.mockResolvedValue({
        $metadata: { httpStatusCode: 200 },
        ExecutedVersion: '$LATEST',
        Payload: uint8ArrayPayload,
        StatusCode: 200,
      });

      const event = {
        service: 'lambda',
        action: 'invoke',
        parameters: {
          FunctionName: 'test-function',
          Payload: JSON.stringify({ test: 'data' }),
        },
        region: 'us-west-2',
        endpoint: 'https://lambda.us-west-2.amazonaws.com',
      };

      // WHEN
      const result = await handler(event);

      // THEN - Should return proper JSON instead of byte array
      expect(result.Payload).toEqual({
        statusCode: 200,
        body: { status: 'success', message: 'Hello from Lambda' },
      });
      expect(result.Payload).not.toHaveProperty('0'); // Should not be byte array
    });

    test('should handle Buffer payload', async () => {
      // GIVEN - Lambda response with Buffer payload
      const lambdaResponseJson = JSON.stringify({ result: 'buffer test' });
      const bufferPayload = Buffer.from(lambdaResponseJson, 'utf8');

      mockSend.mockResolvedValue({
        $metadata: { httpStatusCode: 200 },
        Payload: bufferPayload,
        StatusCode: 200,
      });

      const event = {
        service: 'lambda',
        action: 'invoke',
        parameters: { FunctionName: 'test-function' },
        region: 'us-west-2',
        endpoint: 'https://lambda.us-west-2.amazonaws.com',
      };

      // WHEN
      const result = await handler(event);

      // THEN
      expect(result.Payload).toEqual({ result: 'buffer test' });
    });

    test('should handle malformed JSON payload gracefully', async () => {
      // GIVEN - Malformed JSON in payload
      const malformedJson = '{"incomplete": json';
      const malformedPayload = new TextEncoder().encode(malformedJson);

      mockSend.mockResolvedValue({
        $metadata: { httpStatusCode: 200 },
        Payload: malformedPayload,
        StatusCode: 200,
      });

      const event = {
        service: 'lambda',
        action: 'invoke',
        parameters: { FunctionName: 'test-function' },
        region: 'us-west-2',
        endpoint: 'https://lambda.us-west-2.amazonaws.com',
      };

      // WHEN
      const result = await handler(event);

      // THEN - Should fall back to decoded string
      expect(result.Payload).toBe(malformedJson);
    });

    test('should not modify non-binary payload', async () => {
      // GIVEN - Already parsed payload
      mockSend.mockResolvedValue({
        $metadata: { httpStatusCode: 200 },
        Payload: { alreadyParsed: true },
        StatusCode: 200,
      });

      const event = {
        service: 'lambda',
        action: 'invoke',
        parameters: { FunctionName: 'test-function' },
        region: 'us-west-2',
        endpoint: 'https://lambda.us-west-2.amazonaws.com',
      };

      // WHEN
      const result = await handler(event);

      // THEN
      expect(result.Payload).toEqual({ alreadyParsed: true });
    });
  });

  describe('Non-Lambda Services (Backward Compatibility)', () => {
    test('should handle DynamoDB responses without Payload field', async () => {
      // GIVEN - DynamoDB response
      mockSend.mockResolvedValue({
        $metadata: { httpStatusCode: 200 },
        TableNames: ['table1', 'table2'],
        LastEvaluatedTableName: 'table2',
      });

      const event = {
        service: 'dynamodb',
        action: 'listTables',
        parameters: {},
        region: 'us-west-2',
        endpoint: 'https://dynamodb.us-west-2.amazonaws.com',
      };

      // WHEN
      const result = await handler(event);

      // THEN
      expect(result.TableNames).toEqual(['table1', 'table2']);
      expect(result.LastEvaluatedTableName).toBe('table2');
    });
  });

  describe('Binary Payload Processing', () => {
    test('should properly decode Lambda binary payloads to JSON', async () => {
      // GIVEN - Lambda response with binary payload containing JSON
      const originalLambdaResponse = {
        statusCode: 200,
        body: { status: 'success' },
      };

      const uint8ArrayPayload = new TextEncoder().encode(JSON.stringify(originalLambdaResponse));

      mockSend.mockResolvedValue({
        $metadata: {
          httpStatusCode: 200,
          requestId: '8f4f0076-f64e-42c5-a7bb-1b607a0a265f',
        },
        ExecutedVersion: '$LATEST',
        Payload: uint8ArrayPayload,
        StatusCode: 200,
      });

      const event = {
        service: 'lambda',
        action: 'invoke',
        parameters: {
          FunctionName: 'test-function',
          Payload: JSON.stringify({ input: 'test' }),
        },
        region: 'us-west-2',
        endpoint: 'https://lambda.us-west-2.amazonaws.com',
      };

      // WHEN
      const result = await handler(event);

      // THEN - Should return proper JSON instead of byte arrays
      expect(result.Payload).toEqual(originalLambdaResponse);
      expect(result.Payload).not.toHaveProperty('0'); // Not byte array
      expect(result.Payload).not.toHaveProperty('1'); // Not byte array
      expect(result.Payload.statusCode).toBe(200);
      expect(result.Payload.body.status).toBe('success');
    });
  });

  describe('Assume Role Functionality', () => {
    test('should assume role when assumeRoleArn is provided', async () => {
      // GIVEN - Successful STS assume role response
      mockSTSSend.mockResolvedValue({
        Credentials: {
          AccessKeyId: 'ACCESS_KEY_ID',
          SecretAccessKey: 'SECRET_ACCESS_KEY',
          SessionToken: 'SESSION_TOKEN',
        },
      });

      mockSend.mockResolvedValue({
        $metadata: { httpStatusCode: 200 },
        TableNames: ['table1'],
      });

      const event = {
        service: 'dynamodb',
        action: 'listTables',
        parameters: {},
        region: 'us-west-2',
        endpoint: 'https://dynamodb.us-west-2.amazonaws.com',
        assumeRoleArn: 'arn:aws:iam::123456789012:role/example-role',
      };

      // WHEN
      const result = await handler(event);

      // THEN
      expect(mockSTSSend).toHaveBeenCalledTimes(1);
      expect(mockSTSSend).toHaveBeenCalledWith({
        RoleArn: 'arn:aws:iam::123456789012:role/example-role',
        RoleSessionName: expect.stringMatching(/^cross-region-aws-sdk-\d+$/),
      });
      expect(mockDynamoDBClient).toHaveBeenCalledWith({
        region: 'us-west-2',
        endpoint: 'https://dynamodb.us-west-2.amazonaws.com',
        credentials: {
          accessKeyId: 'ACCESS_KEY_ID',
          secretAccessKey: 'SECRET_ACCESS_KEY',
          sessionToken: 'SESSION_TOKEN',
        },
      });
      expect(result.TableNames).toEqual(['table1']);
    });

    test('should throw when STS returns incomplete credentials', async () => {
      // GIVEN - STS response missing SecretAccessKey
      mockSTSSend.mockResolvedValue({
        Credentials: {
          AccessKeyId: 'ACCESS_KEY_ID',
          SessionToken: 'SESSION_TOKEN',
        },
      });

      const event = {
        service: 'dynamodb',
        action: 'listTables',
        parameters: {},
        region: 'us-west-2',
        endpoint: 'https://dynamodb.us-west-2.amazonaws.com',
        assumeRoleArn: 'arn:aws:iam::123456789012:role/example-role',
      };

      // WHEN / THEN
      await expect(handler(event)).rejects.toThrow('Failed to assume role: STS returned incomplete credentials');
    });

    test('should throw when STS returns no credentials at all', async () => {
      // GIVEN - STS response without a Credentials field
      mockSTSSend.mockResolvedValue({});

      const event = {
        service: 'dynamodb',
        action: 'listTables',
        parameters: {},
        region: 'us-west-2',
        endpoint: 'https://dynamodb.us-west-2.amazonaws.com',
        assumeRoleArn: 'arn:aws:iam::123456789012:role/example-role',
      };

      // WHEN / THEN
      await expect(handler(event)).rejects.toThrow('Failed to assume role: STS returned incomplete credentials');
      expect(mockDynamoDBClient).not.toHaveBeenCalled();
    });

    test('should not assume role when assumeRoleArn is not provided', async () => {
      // GIVEN
      mockSend.mockResolvedValue({
        $metadata: { httpStatusCode: 200 },
        TableNames: ['table1'],
      });

      const event = {
        service: 'dynamodb',
        action: 'listTables',
        parameters: {},
        region: 'us-west-2',
        endpoint: 'https://dynamodb.us-west-2.amazonaws.com',
        // No assumeRoleArn
      };

      // WHEN
      const result = await handler(event);

      // THEN
      expect(mockSTSSend).not.toHaveBeenCalled();
      expect(mockDynamoDBClient).toHaveBeenCalledWith({
        region: 'us-west-2',
        endpoint: 'https://dynamodb.us-west-2.amazonaws.com',
      });
      expect(result.TableNames).toEqual(['table1']);
    });
  });
});

describe('Cross-Region AWS SDK Handler - allowed call', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv, ALLOWED_SERVICE: 'dynamodb', ALLOWED_ACTION: 'listTables' };
    mockSend.mockResolvedValue({ TableNames: [] });
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  test('calls the service and action the function allows', async () => {
    // WHEN
    const result = await handler({ service: 'dynamodb', action: 'listTables', region: 'us-east-1', endpoint: 'https://dynamodb.us-east-1.amazonaws.com' });

    // THEN
    expect(result).toEqual({ TableNames: [] });
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['service', { service: 'lambda', action: 'listTables' }, /Service "lambda" is not allowed, this function only calls "dynamodb"/],
    ['action', { service: 'dynamodb', action: 'deleteTable' }, /Action "deleteTable" is not allowed, this function only calls "listTables"/],
    ['action in another case', { service: 'dynamodb', action: 'ListTables' }, /Action "ListTables" is not allowed/],
  ])('fails for a different %s', async (_, call, error) => {
    // WHEN / THEN
    await expect(handler({ ...call, region: 'us-east-1', endpoint: 'https://dynamodb.us-east-1.amazonaws.com' })).rejects.toThrow(error);
    expect(mockSend).not.toHaveBeenCalled();
  });
});
