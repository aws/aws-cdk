/* eslint-disable @typescript-eslint/no-require-imports */

type Event = {
  /**
   * AWS Region name to call the service
   */
  region: string;

  /**
   * AWS service name (must be in AWS SDK for JS v3 style)
   */
  service: string;

  /**
   * AWS API endpoint
   */
  endpoint: string;

  /**
   * API Action name (must be in camelCase or PascalCase)
   */
  action: string;

  /**
   * request parameters to call the API (must be in AWS SDK for JS v3 style)
   */
  parameters?: any;

  /**
   * ARN of the IAM role to assume when making the AWS API call
   */
  assumeRoleArn?: string;
};

// reference: code from CDK AwsCustomResource
function findV3ClientConstructor(pkg: object) {
  const filtered = Object.entries(pkg).filter(([name]) => {
    // Services expose a base __Client class that we don't want ever
    return name.endsWith('Client') && name !== '__Client';
  }) as [string,
    {
      new (config: any): {
        send: (command: any) => Promise<any>;
        config: any;
      };
    }][];
  if (filtered.length == 0) {
    throw new Error('There is no *Client class in the package.');
  }
  if (filtered.length > 1) {
    throw new Error(`There are more than one *Client classes in the package: ${filtered.map(r=>r[0]).join(',')}`);
  }
  return filtered[0][1];
}

function camelToPascal(str: string) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function findCommandClass(pkg: object, action: string) {
  const commandName = `${camelToPascal(action)}Command`;
  const Command = Object.entries(pkg).find(([name]) => name.toLowerCase() === commandName.toLowerCase())?.[1] as {
    new (input: any): any;
  };
  if (!Command) {
    throw new Error(`Unable to find command named: ${commandName} for action: ${action} in service package`);
  }
  return Command;
}

/**
 * Rejects a call to a service or action other than the one the task defines.
 */
function assertAllowedCall(event: Event) {
  const allowedService = process.env.ALLOWED_SERVICE;
  const allowedAction = process.env.ALLOWED_ACTION;
  if (allowedService !== undefined && event.service !== allowedService) {
    throw new Error(`Service ${JSON.stringify(event.service)} is not allowed, this function only calls ${JSON.stringify(allowedService)}`);
  }
  if (allowedAction !== undefined && event.action !== allowedAction) {
    throw new Error(`Action ${JSON.stringify(event.action)} is not allowed, this function only calls ${JSON.stringify(allowedAction)}`);
  }
}

export const handler = async (event: Event) => {
  // Log the event to understand the incoming request structure
  console.log('Event: ', event);

  assertAllowedCall(event);

  try {
    let credentials;
    if (event.assumeRoleArn) {
      const { STSClient, AssumeRoleCommand } = require('@aws-sdk/client-sts');
      const stsClient = new STSClient({});
      const assumeRoleCommand = new AssumeRoleCommand({
        RoleArn: event.assumeRoleArn,
        RoleSessionName: `cross-region-aws-sdk-${Date.now()}`,
      });
      const res = await stsClient.send(assumeRoleCommand);
      if (!res.Credentials?.AccessKeyId || !res.Credentials?.SecretAccessKey || !res.Credentials?.SessionToken) {
        throw new Error('Failed to assume role: STS returned incomplete credentials');
      }
      credentials = res.Credentials;
    }

    // esbuild-disable unsupported-require-call -- not esbuildable but that's fine
    const pkg = require(`@aws-sdk/client-${event.service}`);
    const Client = findV3ClientConstructor(pkg);
    const Command = findCommandClass(pkg, event.action);

    const client = new Client({
      region: event.region,
      endpoint: event.endpoint,
      ...(credentials && {
        credentials: {
          accessKeyId: credentials.AccessKeyId,
          secretAccessKey: credentials.SecretAccessKey,
          sessionToken: credentials.SessionToken,
        },
      }),
    });
    const command = new Command(event.parameters ?? {});
    const res = await client.send(command);

    // Special handling for Lambda invoke responses
    if (res.Payload && (res.Payload instanceof Uint8Array || res.Payload instanceof Buffer)) {
      try {
        const payloadString = new TextDecoder().decode(res.Payload);
        res.Payload = JSON.parse(payloadString);
      } catch (error) {
        // If parsing fails, keep as decoded string
        res.Payload = new TextDecoder().decode(res.Payload);
      }
    }

    // Serialize the entire response to ensure all other binary data is handled
    const serializedRes = JSON.stringify(res);
    return JSON.parse(serializedRes);
  } catch (error) {
    console.error('Error: ', error);
    throw error;
  }
};
